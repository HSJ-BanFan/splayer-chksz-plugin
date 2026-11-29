import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createCircuitBreaker,
  createPersistence,
} from "../../src/core/circuit-breaker.js";
import { loadModulePlugin } from "../module-host.js";
import { pluginError } from "../../src/core/errors.js";

const flush = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
};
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

test("corrupt and mismatched persisted snapshots never open a healthy channel", async () => {
  const seed = createCircuitBreaker({ scope: "s", clock: () => 0 });
  seed.complete(seed.acquire("p"), "service");
  const valid = seed.snapshot("p");
  for (const snapshot of [
    null,
    { ...valid, scope: "other" },
    { ...valid, failures: 5 },
    { ...valid, failures: -1 },
    { ...valid, openUntil: NaN },
    { ...valid, openUntil: 7_200_001 },
  ]) {
    const b = createCircuitBreaker({
      scope: "s",
      clock: () => 0,
      persistence: createPersistence({ get: () => snapshot, set() {} }),
    });
    b.inspect("p");
    await flush();
    assert.equal(b.inspect("p").failures, 0);
    assert.ok(b.acquire("p"));
  }
});

test("a disposed generation's queued persistence never overwrites a new session", async () => {
  let release,
    now = 0;
  const gate = new Promise((r) => {
    release = r;
  });
  const writes = [];
  const persistence = createPersistence({
    get() {},
    async set(key, value) {
      writes.push({ key, value });
      if (writes.length === 1) await gate;
    },
  });
  const old = createCircuitBreaker({
    scope: "old",
    clock: () => now,
    persistence,
  });
  old.complete(old.acquire("p"), "service");
  await flush();
  now = 120_000;
  old.complete(old.acquire("p"), "service");
  await flush();
  old.dispose();
  const next = createCircuitBreaker({
    scope: "next",
    clock: () => now,
    persistence,
  });
  next.complete(next.acquire("p"), "service");
  await flush();
  release();
  await flush();
  assert.equal(
    writes.length,
    2,
    "stale queued write is skipped after the first in-flight write",
  );
  assert.deepEqual(writes.at(-1).value, next.snapshot("p"));
});

test("global request count terminates resolution before any later provider request", async () => {
  let later = 0;
  const h = loadModulePlugin({
    totalRequests: 1,
    response: { status: 200, body: {} },
    settings: { thirdPartyFallback: true },
    providers: [
      fake("budget", "primary", async (_task, ctx) => {
        await ctx.request("https://api.chksz.com/one");
        await ctx.request("https://api.chksz.com/two");
      }),
      fake("later", "thirdParty", () => {
        later++;
      }),
    ],
  });
  await assert.rejects(h.handlers.musicUrl(song), {
    code: "CHKSZ_RESOLUTION_TIMEOUT",
  });
  assert.equal(h.hostRequests.length, 1);
  assert.equal(later, 0);
});

test("metadata dispatch uses eligible capabilities and continues after a scoped service failure", async () => {
  let urlOnly = 0;
  const primary = fake(
    "primary",
    "primary",
    () => {
      urlOnly++;
    },
    { classifyError: () => "service" },
  );
  primary.capabilities.search = () => {
    throw pluginError("SEARCH_DOWN", "search down");
  };
  const free = fake("metadata", "thirdParty", () => {
    urlOnly++;
  });
  free.capabilities.search = () => ({ list: [{ id: "native", name: "Song" }] });
  free.capabilities.cover = () => ({
    url: "https://cdn.example.test/cover.jpg",
  });
  const h = loadModulePlugin({
    providers: [primary, free],
    settings: { thirdPartyFallback: true },
  });
  assert.equal(
    (await h.handlers.musicSearch({ source: "wy", keyword: "Song" })).list[0]
      .id,
    "native",
  );
  assert.equal(
    (await h.handlers.musicPic(song)).url,
    "https://cdn.example.test/cover.jpg",
  );
  assert.equal(urlOnly, 0);
  h.setSetting("disabledChannels", "metadata");
  assert.equal((await h.handlers.musicPic(song)).url, "");
});
