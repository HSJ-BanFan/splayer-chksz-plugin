import assert from "node:assert/strict";
import { test } from "node:test";

import { loadPlugin } from "./plugin-host.js";
import { loadModulePlugin } from "./module-host.js";

const UNAVAILABLE = {
  status: 404,
  body: { msg: "Music URL not found, song may be unavailable at this quality level" },
};
const EMPTY_SEARCH = { status: 200, body: { code: 200, count: 0, list: [] } };
const LITE_EMPTY = {
  status: 200,
  body: { code: 0, request: { code: 0, data: { body: { item_song: [] } } } },
};
const TRACK = { id: "186109", name: "晴天", singer: "周杰伦", interval: "04:29" };
const song = (musicInfo = {}, { source = "wy", quality = "hq" } = {}) => ({
  source,
  quality,
  musicInfo: { source, ...TRACK, ...musicInfo },
});
const landing = (cookie) => ({
  status: 200,
  body: `<script>document.cookie="mk_visit=${cookie};path=/;max-age=43200;SameSite=Lax"</script>`,
});
const searchResult = (items) => ({ status: 200, body: { code: 200, data: items } });

const loadFallbackHost = (overrides = {}) =>
  loadModulePlugin({
    settings: { thirdPartyFallback: true, disabledChannels: "jianbin" },
    directSearchResponse: LITE_EMPTY,
    response: (url) => (url.pathname === "/api/163_music" ? UNAVAILABLE : EMPTY_SEARCH),
    ...overrides,
  });

const createFakeProvider = ({
  id = "fake",
  name = "测试源",
  enabled = () => true,
  behavior = () => null,
  classify = () => "service",
  noteFailure = () => {},
  sequence = [],
} = {}) => {
  const provider = {
    id,
    name,
    tier: "thirdParty",
    supportedSources: ["wy", "tx", "kg"],
    stages: ["same", "cross"],
    checkAvailability: (state, task) => ({ ok: enabled(state, task) }),
    createState: () => ({}),
    classifyError: classify,
    onServiceError: noteFailure,
    calls: [],
    capabilities: { async resolveUrl(task, ctx) {
      provider.calls.push({ task, ctx });
      sequence.push(`${id}:${task.stage}`);
      return behavior(task, ctx);
    } },
  };
  return provider;
};

const warned = (host, message) =>
  host.logs.some(({ level, args }) => level === "warn" && String(args[0]) === message);

// VM 里的对象来自另一个 realm，比较前先转成普通对象。
const plain = (value) => JSON.parse(JSON.stringify(value));

test("runs enabled providers in registration order for the same and cross stages", async () => {
  const host = loadFallbackHost();
  const sequence = [];
  const first = createFakeProvider({ id: "fake-1", sequence });
  const second = createFakeProvider({ id: "fake-2", sequence });
  host.providers.push(first, second);

  await assert.rejects(host.handlers.musicUrl(song()), { code: "CHKSZ_TRACK_UNAVAILABLE" });

  assert.deepEqual(sequence, [
    "fake-1:same",
    "fake-2:same",
    "fake-1:cross",
    "fake-2:cross",
  ]);
  assert.deepEqual(plain(first.calls[0].task), {
    stage: "same",
    quality: "hq", capability: "resolveUrl",
    source: "wy",
    id: "186109",
    track: { name: "晴天", singer: "周杰伦", interval: "04:29" },
  });
  assert.deepEqual(plain(first.calls[1].task), {
    stage: "cross",
    quality: "hq", capability: "resolveUrl",
    source: "wy",
    id: "",
    track: { name: "晴天", singer: "周杰伦", interval: "04:29" },
  });
  const context = first.calls[0].ctx;
  for (const key of ["state", "deadline", "globalBudget", "attempts", "private", "request"]) {
    assert.ok(key in context, `ctx 缺少 ${key}`);
  }
  assert.equal(context.deadline, context.globalBudget.deadline);
  assert.ok(context.globalBudget.remaining > 0);
  assert.equal(context.state.config.thirdPartyFallback, true);
  assert.ok(!("forbiddenRetried" in context));
  assert.equal(second.calls[0].ctx, context, "两个阶段共享同一个 ctx");
});

test("records a disabled provider as skipped without invoking its capability", async () => {
  const host = loadFallbackHost();
  const disabled = createFakeProvider({ id: "off", enabled: () => false });
  const active = createFakeProvider({ id: "on" });
  host.providers.push(disabled, active);

  await assert.rejects(host.handlers.musicUrl(song()), (error) => {
    assert.equal(error.code, "CHKSZ_TRACK_UNAVAILABLE");
    assert.deepEqual(error.attempts.filter((a) => a.providerId === "off").map((a) => a.status), ["skipped", "skipped"]);
    assert.deepEqual(error.attempts.filter((a) => a.providerId === "on").map((a) => a.status), ["miss", "miss"]);
    return true;
  });

  assert.equal(disabled.calls.length, 0);
  assert.deepEqual(active.calls.map(({ task }) => task.stage), ["same", "cross"]);
});

test("adopts the first provider result and stops the stage", async () => {
  const host = loadFallbackHost();
  const resolved = {
    url: "https://fake.example.test/qingtian.mp3",
    quality: "hq",
    expire: 1_900_060_000_000,
  };
  const winner = createFakeProvider({ id: "winner", behavior: () => resolved });
  const later = createFakeProvider({ id: "later" });
  host.providers.push(winner, later);

  const result = await host.handlers.musicUrl(song());

  assert.deepEqual(plain(result), resolved);
  assert.deepEqual(winner.calls.map(({ task }) => task.stage), ["same"]);
  assert.equal(later.calls.length, 0, "同一阶段命中后不再调用后续 provider 与跨平台兜底");
  assert.equal(host.requests.length, 2, "provider 命中后不再走跨平台搜索");
});

test("records a service failure on the provider and keeps going", async () => {
  const host = loadFallbackHost();
  const failures = [];
  const broken = createFakeProvider({
    id: "broken",
    behavior: () => {
      throw Object.assign(new Error("上游 500"), { code: "FAKE_SERVICE_DOWN" });
    },
    classify: () => "service",
    noteFailure: (state, error) => failures.push({ state, error }),
  });
  const later = createFakeProvider({ id: "later" });
  host.providers.push(broken, later);

  await assert.rejects(host.handlers.musicUrl(song()), { code: "CHKSZ_TRACK_UNAVAILABLE" });

  assert.deepEqual(failures.map(({ error }) => error.code), ["FAKE_SERVICE_DOWN"]);
  assert.ok(warned(host, "测试源免费源兜底失败：上游 500"));
  assert.deepEqual(later.calls.map(({ task }) => task.stage), ["same", "cross"]);
});

test("warns about a candidate failure without recording a cooldown", async () => {
  const host = loadFallbackHost();
  const failures = [];
  const broken = createFakeProvider({
    id: "broken",
    behavior: () => {
      throw Object.assign(new Error("地址打不开"), { code: "FAKE_CANDIDATE", candidateId: "c-9" });
    },
    classify: () => "candidate",
    noteFailure: (state, error) => failures.push({ state, error }),
  });
  const later = createFakeProvider({ id: "later" });
  host.providers.push(broken, later);

  await assert.rejects(host.handlers.musicUrl(song()), { code: "CHKSZ_TRACK_UNAVAILABLE" });

  assert.ok(warned(host, "测试源候选（c-9）不可用：地址打不开"));
  assert.equal(failures.length, 0);
  assert.deepEqual(later.calls.map(({ task }) => task.stage), ["same", "cross"]);
});

test("rethrows a terminal provider error unchanged", async () => {
  const host = loadFallbackHost();
  const terminal = Object.assign(new Error("SPlayer 已取消请求。"), { code: "PLUGIN_CANCELLED" });
  const provider = createFakeProvider({
    id: "terminal",
    behavior: () => {
      throw terminal;
    },
    classify: () => "terminal",
  });
  host.providers.push(provider);

  await assert.rejects(host.handlers.musicUrl(song()), (error) => error === terminal);
  assert.equal(provider.calls.length, 1);
});

test("fails loud when a provider returns an unknown classification", async () => {
  const host = loadFallbackHost();
  const broken = createFakeProvider({
    id: "banana",
    behavior: () => {
      throw new Error("boom");
    },
    classify: () => "banana",
  });
  host.providers.push(broken);

  await assert.rejects(
    host.handlers.musicUrl(song()),
    { code: "FALLBACK_CLASSIFY_INVALID" },
  );
});

test("continues into an enabled provider after the ChKSz request budget is exhausted", async () => {
  const host = loadFallbackHost({
    response: (url) => {
      if (url.pathname === "/api/163_music") return UNAVAILABLE;
      if (url.searchParams.has("msg")) {
        return { status: 200, body: { code: 200, list: [1, 2, 3].map((number) => ({
          name: "晴天", singer: "周杰伦", mid: `qq-${number}`, id: `kg-${number}`,
        })) } };
      }
      return { status: 200, body: {
        code: 200, name: "晴天", singer: "周杰伦", interval: "00:01",
        url: "https://cdn.example.test/wrong-duration.mp3",
      } };
    },
  });
  const resolved = { url: "https://fake.example.test/after-limit.mp3", quality: "hq" };
  const provider = createFakeProvider({
    behavior: (task) => task.stage === "cross" ? resolved : null,
  });
  host.providers.push(provider);

  const result = await host.handlers.musicUrl(song({}, { quality: "lq" }));

  assert.deepEqual(plain(result), resolved);
  assert.deepEqual(provider.calls.map(({ task }) => task.stage), ["same", "cross"]);
  assert.equal(host.requests.length, 9, "one primary request plus eight ChKSz fallback requests");
  assert.equal(host.jianbinRequests.length, 0, "the disabled built-in provider remains skipped");
});

test("keeps the built-in provider working next to an injected one", async () => {
  const t = 1_900_000_000;
  const playbackUrl = `https://www.jbsou.cn/api.php?get=url&type=wy&id=186109&sign=s1gn&t=${t}`;
  const host = loadModulePlugin({
    settings: { jianbinFallback: true },
    response: UNAVAILABLE,
    jianbinResponse: (url, options) =>
      options?.method === "POST"
        ? searchResult([{
          name: "晴天",
          artist: "周杰伦",
          songid: "186109",
          url: `api.php?get=url&type=wy&id=186109&sign=s1gn&t=${t}`,
        }])
        : landing("cookie-1"),
  });
  assert.deepEqual([...host.providers].map(({ id }) => id), ["chksz", "jianbin"]);

  const injected = createFakeProvider({ id: "injected" });
  host.providers.unshift(injected);
  const resolved = await host.handlers.musicUrl(song());

  assert.equal(resolved.url, playbackUrl);
  assert.deepEqual(injected.calls.map(({ task }) => task.stage), ["same"]);

  host.providers.shift();
  assert.deepEqual([...host.providers].map(({ id }) => id), ["chksz", "jianbin"]);
});
