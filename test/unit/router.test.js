import assert from "node:assert/strict";
import { test } from "node:test";
import { loadModulePlugin } from "../module-host.js";
import { pluginError } from "../../src/core/errors.js";

const song = {
  source: "wy",
  quality: "hq",
  musicInfo: { id: "123", name: "Song", singer: "Artist" },
};
const fake = (id, tier, behavior, extra = {}) => ({
  id,
  name: id,
  tier,
  supportedSources: ["wy"],
  stages: ["same", "cross"],
  createState: () => ({}),
  checkAvailability: () => ({ ok: true }),
  classifyError: () => "candidate",
  capabilities: { resolveUrl: behavior },
  ...extra,
});

test("default router timers accept WebView receivers and clear every action timer", async () => {
  const originalSetTimeout = globalThis.setTimeout;
  const originalClearTimeout = globalThis.clearTimeout;
  const pending = new Set();
  const scheduled = [];
  const cleared = [];
  globalThis.setTimeout = function (callback, delay) {
    if (this !== undefined && this !== globalThis)
      throw new TypeError("Illegal invocation");
    assert.equal(typeof callback, "function");
    assert.ok(delay > 0);
    const id = scheduled.length + 1;
    scheduled.push(id);
    pending.add(id);
    return id;
  };
  globalThis.clearTimeout = function (id) {
    if (this !== undefined && this !== globalThis)
      throw new TypeError("Illegal invocation");
    assert.ok(pending.delete(id));
    cleared.push(id);
  };
  try {
    const results = {
      musicUrl: { url: "https://cdn.example.test/song.mp3", quality: "hq" },
      musicLyric: { lyric: "[00:01.00]Song" },
      musicPic: { url: "https://cdn.example.test/cover.jpg" },
      musicSearch: { list: [{ id: "123", name: "Song" }] },
    };
    const h = loadModulePlugin({
      providers: [fake("p", "primary", () => results.musicUrl, {
        managesServiceBreakers: true,
        capabilities: {
          resolveUrl: () => results.musicUrl,
          lyric: () => results.musicLyric,
          cover: () => results.musicPic,
          search: () => results.musicSearch,
        },
      })],
    });
    for (const [action, expected] of Object.entries(results)) {
      const before = scheduled.length;
      const input = action === "musicSearch"
        ? { source: "wy", keyword: "Song" }
        : song;
      assert.deepEqual(await h.handlers[action](input), expected);
      assert.equal(scheduled.length, before + 1);
      assert.deepEqual(cleared, scheduled);
      assert.equal(pending.size, 0);
    }
  } finally {
    globalThis.setTimeout = originalSetTimeout;
    globalThis.clearTimeout = originalClearTimeout;
  }
});

test("order overrides cannot cross stage or privacy-tier boundaries", async () => {
  const calls = [];
  const providers = [
    fake("p", "primary", (t) => {
      calls.push(`p:${t.stage}`);
    }),
    fake("a", "thirdParty", (t) => {
      calls.push(`a:${t.stage}`);
    }),
    fake("b", "thirdParty", (t) => {
      calls.push(`b:${t.stage}`);
    }),
  ];
  const h = loadModulePlugin({
    providers,
    settings: { thirdPartyFallback: true, fallbackChannelOrder: "b,p,a" },
  });
  await assert.rejects(h.handlers.musicUrl(song), (error) => {
    assert.deepEqual(
      error.attempts.map((a) => [a.providerId, a.stage, a.tier, a.status]),
      [
        ["p", "same", "primary", "miss"],
        ["b", "same", "thirdParty", "miss"],
        ["a", "same", "thirdParty", "miss"],
        ["p", "cross", "primary", "miss"],
        ["b", "cross", "thirdParty", "miss"],
        ["a", "cross", "thirdParty", "miss"],
      ],
    );
    return true;
  });
  assert.deepEqual(calls, [
    "p:same",
    "b:same",
    "a:same",
    "p:cross",
    "b:cross",
    "a:cross",
  ]);
});

test("disabled and opted-out channels never initialize a capability or metadata request", async () => {
  let calls = 0;
  const provider = fake("custom", "thirdParty", () => {
    calls++;
  });
  provider.capabilities.search = () => {
    calls++;
    return { list: [] };
  };
  const h = loadModulePlugin({
    providers: [provider],
    settings: { thirdPartyFallback: true, disabledChannels: "custom" },
  });
  await assert.rejects(h.handlers.musicUrl(song));
  assert.deepEqual(
    await h.handlers.musicSearch({ source: "wy", keyword: "Song" }),
    { list: [] },
  );
  h.setSetting("disabledChannels", "");
  h.setSetting("thirdPartyFallback", false);
  await assert.rejects(h.handlers.musicUrl(song));
  await h.handlers.musicSearch({ source: "wy", keyword: "Song" });
  assert.equal(calls, 0);
});

test("provider budget exhaustion is isolated and diagnostics use provider-supplied redaction", async () => {
  const providers = [
    fake(
      "one",
      "primary",
      () => {
        throw pluginError("ONE_LIMIT", "private-secret failed");
      },
      { redactionRules: [{ pattern: /private-secret/g }] },
    ),
    fake("two", "thirdParty", (task) =>
      task.stage === "cross"
        ? { url: "https://cdn.example.test/hit.mp3", quality: "hq" }
        : null,
    ),
  ];
  const h = loadModulePlugin({
    providers,
    settings: { thirdPartyFallback: true },
  });
  assert.equal(
    (await h.handlers.musicUrl(song)).url,
    "https://cdn.example.test/hit.mp3",
  );
  h.setSetting("disabledChannels", "two");
  await assert.rejects(h.handlers.musicUrl(song), (error) => {
    assert.ok(!JSON.stringify(error.attempts).includes("private-secret"));
    assert.match(error.message, /\[REDACTED\]/);
    return true;
  });
});

test("global timeout terminates a provider that ignores its deadline", async () => {
  const callbacks = new Map();
  let timerId = 0;
  const timers = {
    setTimeout(callback) {
      assert.equal(this, timers);
      callbacks.set(++timerId, callback);
      return timerId;
    },
    clearTimeout(id) {
      assert.equal(this, timers);
      callbacks.delete(id);
    },
  };
  const h = loadModulePlugin({
    providers: [fake("slow", "primary", () => new Promise(() => {}))],
    totalBudget: 20,
    timers,
  });
  const resolution = h.handlers.musicUrl(song);
  const rejected = assert.rejects(resolution, {
    code: "CHKSZ_RESOLUTION_TIMEOUT",
  });
  for (let i = 0; i < 10; i++) await Promise.resolve();
  assert.equal(callbacks.size, 1);
  callbacks.values().next().value();
  await rejected;
  assert.equal(callbacks.size, 0);
});

for (const code of [
  "PLUGIN_CANCELLED",
  "CHKSZ_CONFIG_CHANGED",
  "CHKSZ_RESOLUTION_TIMEOUT",
]) {
  test(`terminal ${code} prevents every later provider`, async () => {
    let later = 0;
    const error = pluginError(code, "terminal");
    const h = loadModulePlugin({
      providers: [
        fake("first", "primary", () => {
          throw error;
        }),
        fake("later", "thirdParty", () => {
          later++;
        }),
      ],
      settings: { thirdPartyFallback: true },
    });
    await assert.rejects(
      h.handlers.musicUrl(song),
      (actual) => actual === error,
    );
    assert.equal(later, 0);
  });
}
