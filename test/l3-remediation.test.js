import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { loadPlugin } from "./plugin-host.js";
import { loadModulePlugin } from "./module-host.js";
import { createCircuitBreaker } from "../src/core/circuit-breaker.js";
const START = 1_900_000_000_000;
const song = (id) => ({
  source: "wy",
  quality: "hq",
  musicInfo: { id, name: "Song", singer: "Artist" },
});
const good = {
  status: 200,
  body: {
    url: "https://cdn.example.test/song.mp3",
    name: "Song",
    singer: "Artist",
  },
};
const failure = (status) => ({ status, body: { msg: "unavailable" } });
const outcome = (promise) =>
  promise.then(
    (value) => ({ value }),
    (error) => ({ error }),
  );
const deferred = () => {
  let resolve;
  const promise = new Promise((r) => {
    resolve = r;
  });
  return { promise, resolve };
};
const settings = {
  verifyDelivery: false,
  directSearchFallback: false,
  crossPlatformFallback: false,
};
const jianbin = (url, options) =>
  options?.method === "POST"
    ? {
        status: 200,
        body: {
          code: 200,
          data: [
            {
              name: "Song",
              artist: "Artist",
              songid: "free",
              url: "api.php?get=url&type=wy&id=free&sign=TEST&t=1900000120",
            },
          ],
        },
      }
    : {
        status: 200,
        body: '<script>document.cookie="mk_visit=test;path=/";location.reload()<\/script>',
      };
function manualClock() {
  let now = START,
    id = 0;
  const pending = new Map();
  return {
    now: () => now,
    advance(ms) {
      now += ms;
    },
    timers: {
      setTimeout(callback, delay) {
        pending.set(++id, { callback, delay });
        return id;
      },
      clearTimeout(key) {
        pending.delete(key);
      },
    },
    fireRouterEarly() {
      const [key, timer] = [...pending].find(
        ([, value]) => value.delay === 18_000,
      );
      pending.delete(key);
      now += 17999;
      timer.callback();
    },
  };
}
for (const provider of ["jianbin", "chksz:account"]) {
  test(`L3-1 built reload honors async persisted ${provider} before BOTH songs`, async () => {
    let now = START;
    const values = new Map();
    const storage = {
      async get(key) {
        await Promise.resolve();
        return values.get(key);
      },
      async set(key, value) {
        values.set(key, value);
      },
    };
    const options = {
      now: () => now,
      storage,
      settings: { ...settings, thirdPartyFallback: provider === "jianbin" },
      apiKey: provider === "jianbin" ? "" : "chksz_test_key",
    };
    const first = loadPlugin({ ...options, response: failure(429) });
    await outcome(first.handlers.musicUrl(song("seed")));
    await setImmediate();
    assert.equal(values.get(`breaker:v1:${provider}`).failures, 1);
    now += 10_000;
    const restored = loadPlugin({
      ...options,
      response: good,
      jianbinResponse: jianbin,
    });
    const counts = [];
    for (const id of ["song1", "song2"]) {
      await outcome(restored.handlers.musicUrl(song(id)));
      await setImmediate();
      const count =
        provider === "jianbin"
          ? restored.jianbinRequests.length
          : restored.requests.length;
      counts.push(count);
    }
    assert.deepEqual(
      counts,
      [0, 0],
      "BOTH songs must honor the persisted 110s cooldown without test priming",
    );
  });
}
for (const fallback of ["jianbin", "tx", "kg"]) {
  test(`L3-2 built concurrent wy half-open allows ${fallback} fallback`, async () => {
    const clock = manualClock(),
      gate = deferred(),
      started = deferred();
    let mode = "seed",
      wyRequests = 0;
    const host = loadPlugin({
      ...clock,
      settings: {
        ...settings,
        thirdPartyFallback: fallback === "jianbin",
        crossPlatformFallback: true,
      },
      jianbinResponse: jianbin,
      response(url) {
        if (url.pathname === "/api/163_music") {
          wyRequests++;
          if (mode === "seed") return failure(503);
          started.resolve();
          return gate.promise;
        }
        const target = url.pathname === "/api/qq_music" ? "tx" : "kg";
        if (target !== fallback) return { status: 200, body: { list: [] } };
        if (url.searchParams.has("msg"))
          return {
            status: 200,
            body: {
              list: [
                { name: "Song", singer: "Artist", mid: "tx-id", id: "kg-id" },
              ],
            },
          };
        return {
          ...good,
          body: { ...good.body, url: `https://cdn.example.test/${target}.mp3` },
        };
      },
    });
    await outcome(host.handlers.musicUrl(song("seed")));
    clock.advance(120_000);
    mode = "probe";
    const first = outcome(host.handlers.musicUrl(song("held")));
    await started.promise;
    const second = await outcome(host.handlers.musicUrl(song("other")));
    gate.resolve(good);
    await first;
    assert.equal(
      wyRequests,
      2,
      "only the seed and one half-open wy permit may request",
    );
    assert.ok(
      second.value?.url,
      `concurrent fallback failed: ${second.error?.code}`,
    );
    assert.match(
      second.value.url,
      fallback === "jianbin"
        ? /www.jbsou.cn/
        : new RegExp(`/${fallback}\\.mp3$`),
    );
  });
}
test("L3-3 Node timers release ChKSz account and platform permits before immediate retry", async () => {
  const started = deferred(),
    gate = deferred();
  let mode = "held";
  const originalNow = Date.now();
  const seeded = loadModulePlugin({
    clock: () => originalNow - 120001,
    settings,
  });
  const snapshots = new Map();
  for (const id of ["chksz:account", "chksz:wy:playback"]) {
    const breaker2 = seeded.sessions.getSession().breaker;
    breaker2.complete(breaker2.acquire(id), "service");
    const saved = breaker2.snapshot(id);
    snapshots.set(`breaker:v1:${id}`, saved);
  }
  const actual = loadModulePlugin({
    totalBudget: 80,
    settings,
    storage: { get: (key) => snapshots.get(key), set() {} },
    response() {
      if (mode === "held") {
        started.resolve();
        return gate.promise;
      }
      return good;
    },
  });
  const breaker = actual.sessions.getSession().breaker;
  breaker.inspect("chksz:account");
  breaker.inspect("chksz:wy:playback");
  await setImmediate();
  const pending = outcome(actual.handlers.musicUrl(song("held")));
  await started.promise;
  const timedOut = await pending;
  mode = "retry";
  const retry = await outcome(actual.handlers.musicUrl(song("retry")));
  gate.resolve(good);
  await setImmediate();
  assert.equal(timedOut.error?.code, "CHKSZ_RESOLUTION_TIMEOUT");
  assert.ok(
    retry.value?.url,
    `immediate retry retained a permit: ${retry.error?.code}`,
  );
});
test("L3-4 built early timer + late success preserves 120s -> 600s backoff", async () => {
  const clock = manualClock(),
    gate = deferred(),
    started = deferred();
  let mode = "seed";
  const host = loadPlugin({
    ...clock,
    settings,
    response() {
      if (mode === "held") {
        started.resolve();
        return gate.promise;
      }
      return failure(429);
    },
  });
  await outcome(host.handlers.musicUrl(song("seed")));
  clock.advance(120_000);
  mode = "held";
  const pending = outcome(host.handlers.musicUrl(song("held")));
  await started.promise;
  clock.fireRouterEarly();
  assert.equal((await pending).error?.code, "CHKSZ_RESOLUTION_TIMEOUT");
  gate.resolve(good);
  await setImmediate();
  mode = "next429";
  await outcome(host.handlers.musicUrl(song("next")));
  const next = await outcome(host.handlers.musicUrl(song("cooldown")));
  assert.match(
    next.error?.message ?? "",
    /600 秒/,
    "late success must not reset failure progression to 120s",
  );
});
for (const storageMode of [
  "hanging",
  "throwing",
  "rejecting",
  "corrupt",
  "wrong-scope",
]) {
  test(`L3-1 built ${storageMode} storage keeps startup and resolution bounded`, async () => {
    const storage = {
      get() {
        if (storageMode === "hanging") return new Promise(() => {});
        if (storageMode === "throwing") throw Error("storage failed");
        if (storageMode === "rejecting")
          return Promise.reject(Error("storage failed"));
        if (storageMode === "corrupt")
          return { failures: NaN, openUntil: Infinity };
        return {
          scope: "different-config",
          failures: 4,
          openUntil: START + 7_200_000,
        };
      },
      set() {
        return Promise.reject(Error("storage write failed"));
      },
    };
    const begin = Date.now();
    const host = loadPlugin({
      storage,
      settings,
      now: () => START,
      response: good,
    });
    assert.equal(
      typeof host.handlers.musicUrl,
      "function",
      "registration never waits on storage",
    );
    assert.equal(
      (await host.handlers.musicUrl(song("first"))).url,
      good.body.url,
    );
    assert.equal(
      (await host.handlers.musicUrl(song("second"))).url,
      good.body.url,
    );
    assert.equal(host.requests.length, 2);
    assert.ok(
      Date.now() - begin < 2_000,
      "a stalled store must not consume the 18s resolution budget",
    );
    await setImmediate();
  });
}
test("L3-1 a storage snapshot after the 100ms limit cannot overwrite newer local backoff", async () => {
  let now = START;
  const values = new Map(),
    gate = deferred();
  const baseStorage = {
    get: (key) => values.get(key),
    set: (key, value) => {
      values.set(key, value);
    },
  };
  const seed = loadPlugin({
    now: () => now,
    settings,
    storage: baseStorage,
    response: failure(429),
  });
  await outcome(seed.handlers.musicUrl(song("seed")));
  await setImmediate();
  const stale = {
    ...values.get("breaker:v1:chksz:account"),
    failures: 4,
    openUntil: START + 7_200_000,
  };
  const restored = loadPlugin({
    now: () => now,
    settings,
    storage: { get: () => gate.promise, set() {} },
    response: failure(429),
  });
  await outcome(restored.handlers.musicUrl(song("local-failure")));
  gate.resolve(stale);
  await setImmediate();
  now += 120_000;
  await outcome(restored.handlers.musicUrl(song("new-failure")));
  const cooldown = await outcome(restored.handlers.musicUrl(song("check")));
  assert.match(cooldown.error?.message ?? "", /600 秒/);
  assert.equal(
    restored.requests.length,
    2,
    "late storage must neither suppress nor erase the local failure",
  );
});
test("L3-1 config-key invalidation while storage loads cannot poison the next session", async () => {
  const gate = deferred(),
    entered = deferred();
  const snapshots = new Map();
  const seed = loadPlugin({
    settings,
    now: () => START,
    storage: {
      get: (key) => snapshots.get(key),
      set: (key, value) => {
        snapshots.set(key, value);
      },
    },
    response: failure(429),
  });
  await outcome(seed.handlers.musicUrl(song("seed")));
  await setImmediate();
  const host = loadPlugin({
    settings,
    now: () => START,
    storage: {
      get(key) {
        entered.resolve();
        return gate.promise.then(() => snapshots.get(key));
      },
      set() {},
    },
    response: good,
  });
  const first = outcome(host.handlers.musicUrl(song("old")));
  await entered.promise;
  host.setSetting("apiKey", "chksz_new_test_key");
  gate.resolve();
  assert.equal((await first).error?.code, "CHKSZ_CONFIG_CHANGED");
  assert.equal(host.requests.length, 0);
  assert.equal((await host.handlers.musicUrl(song("new"))).url, good.body.url);
});
for (const lateStatus of [200, 429, 503]) {
  test(`L3-3/4 expired late ${lateStatus} cannot complete or release a newer half-open permit`, async () => {
    const clock = manualClock(),
      old = deferred(),
      newer = deferred(),
      started = deferred();
    let mode = "seed",
      calls = 0;
    const host = loadPlugin({
      ...clock,
      settings,
      response() {
        calls++;
        if (mode === "old") {
          started.resolve();
          return old.promise;
        }
        if (mode === "newer") return newer.promise;
        return failure(429);
      },
    });
    await outcome(host.handlers.musicUrl(song("seed")));
    clock.advance(120_000);
    mode = "old";
    const pending = outcome(host.handlers.musicUrl(song("old")));
    await started.promise;
    clock.fireRouterEarly();
    assert.equal((await pending).error?.code, "CHKSZ_RESOLUTION_TIMEOUT");
    mode = "newer";
    const next = outcome(host.handlers.musicUrl(song("newer")));
    await setImmediate();
    assert.equal(
      calls,
      3,
      "timeout must immediately admit a new half-open request",
    );
    old.resolve(lateStatus === 200 ? good : failure(lateStatus));
    await setImmediate();
    const blocked = await outcome(host.handlers.musicUrl(song("concurrent")));
    assert.equal(
      blocked.error?.code,
      "CHKSZ_RATE_LIMITED",
      "old cleanup must not release the newer permit",
    );
    assert.equal(calls, 3);
    newer.resolve(failure(429));
    await next;
    const cooldown = await outcome(host.handlers.musicUrl(song("cooldown")));
    assert.match(
      cooldown.error?.message ?? "",
      /600 秒/,
      "late success or service error cannot alter the next backoff",
    );
  });
}
test("L3-3 config invalidation releases a held capability's account and platform tickets immediately", async () => {
  let now = 0;
  const gate = deferred(),
    started = deferred();
  const host = loadModulePlugin({
    clock: () => now,
    settings,
    response() {
      started.resolve();
      return gate.promise;
    },
  });
  const state = host.sessions.getSession();
  for (const id of ["chksz:account", "chksz:wy:playback"])
    state.breaker.complete(state.breaker.acquire(id), "service");
  now = 120_000;
  const pending = outcome(host.handlers.musicUrl(song("held")));
  await started.promise;
  host.setSetting("apiKey", "chksz_new_test_key");
  for (const id of ["chksz:account", "chksz:wy:playback"])
    assert.equal(
      state.breaker.inspect(id).state,
      "open",
      "dispose must release before the held response returns",
    );
  gate.resolve(good);
  assert.equal((await pending).error?.code, "CHKSZ_CONFIG_CHANGED");
  assert.equal(
    host.sessions.getSession().breaker.inspect("chksz:account").failures,
    0,
  );
});
test("L3-3 host cancellation releases half-open ChKSz permits without resetting failures", async () => {
  let now = 0,
    cancelled = true;
  const host = loadModulePlugin({
    clock: () => now,
    settings,
    response() {
      if (cancelled)
        throw Object.assign(Error("cancelled"), { code: "PLUGIN_CANCELLED" });
      return failure(429);
    },
  });
  const state = host.sessions.getSession();
  for (const id of ["chksz:account", "chksz:wy:playback"])
    state.breaker.complete(state.breaker.acquire(id), "service");
  now = 120_000;
  assert.equal(
    (await outcome(host.handlers.musicUrl(song("cancel")))).error?.code,
    "PLUGIN_CANCELLED",
  );
  for (const id of ["chksz:account", "chksz:wy:playback"])
    assert.equal(state.breaker.inspect(id).state, "open");
  cancelled = false;
  await outcome(host.handlers.musicUrl(song("retry")));
  assert.equal(state.breaker.inspect("chksz:account").failures, 2);
});
for (const fallback of ["jianbin", "tx", "kg"]) {
  test(`L3-2 availability/acquire race still allows ${fallback} fallback`, async () => {
    let now = Date.now() - 120_000,
      arrivals = 0,
      wyRequests = 0;
    const barrier = deferred(),
      gate = deferred(),
      started = deferred();
    const host = loadModulePlugin({
      clock: () => now,
      settings: {
        ...settings,
        thirdPartyFallback: fallback === "jianbin",
        crossPlatformFallback: true,
      },
      jianbinResponse: jianbin,
      response(url) {
        if (url.pathname === "/api/163_music") {
          wyRequests++;
          started.resolve();
          return gate.promise;
        }
        const target = url.pathname === "/api/qq_music" ? "tx" : "kg";
        if (target !== fallback) return { status: 200, body: { list: [] } };
        if (url.searchParams.has("msg"))
          return {
            status: 200,
            body: {
              list: [
                { name: "Song", singer: "Artist", mid: "tx-id", id: "kg-id" },
              ],
            },
          };
        return {
          ...good,
          body: { ...good.body, url: `https://cdn.example.test/${target}.mp3` },
        };
      },
    });
    const state = host.sessions.getSession();
    state.breaker.complete(
      state.breaker.acquire("chksz:wy:playback"),
      "service",
    );
    now += 120_000;
    const provider = host.providers[0],
      originalAvailability = provider.checkAvailability;
    provider.checkAvailability = async (current, task) => {
      const result2 = await originalAvailability(current, task);
      if (task.stage === "same" && task.capability === "resolveUrl") {
        assert.equal(
          result2.ok,
          true,
          "both callers pass availability before either reserves",
        );
        if (++arrivals === 2) barrier.resolve();
        await barrier.promise;
      }
      return result2;
    };
    const first = outcome(host.handlers.musicUrl(song("held")));
    const second = outcome(host.handlers.musicUrl(song("other")));
    await started.promise;
    const result = await second;
    gate.resolve(good);
    await first;
    assert.equal(
      wyRequests,
      1,
      "the acquire race must still reserve at most one platform permit",
    );
    assert.ok(
      result.value?.url,
      `race incorrectly stopped fallback: ${result.error?.code}`,
    );
    assert.match(
      result.value.url,
      fallback === "jianbin"
        ? /www.jbsou.cn/
        : new RegExp(`/${fallback}\\.mp3$`),
    );
  });
}
for (const status of [429, 503]) {
  test(`L3-3 built router timer releases ${status === 429 ? "account" : "platform"} before the inner timer`, async () => {
    const clock = manualClock(),
      gate = deferred(),
      started = deferred();
    let mode = "seed";
    const host = loadPlugin({
      ...clock,
      settings,
      response() {
        if (mode === "held") {
          started.resolve();
          return gate.promise;
        }
        return mode === "seed" ? failure(status) : good;
      },
    });
    await outcome(host.handlers.musicUrl(song("seed")));
    clock.advance(120_000);
    mode = "held";
    const pending = outcome(host.handlers.musicUrl(song("held")));
    await started.promise;
    clock.fireRouterEarly();
    assert.equal((await pending).error?.code, "CHKSZ_RESOLUTION_TIMEOUT");
    mode = "retry";
    const retried = await outcome(host.handlers.musicUrl(song("retry")));
    gate.resolve(good);
    await setImmediate();
    assert.equal(
      retried.value?.url,
      good.body.url,
      `a stale permit blocked retry: ${retried.error?.code}`,
    );
  });
}
test("L3-3 total timeout releases a ChKSz-owned direct-search permit", async () => {
  let now = Date.now() - 120_000;
  const gate = deferred(),
    started = deferred();
  const host = loadModulePlugin({
    clock: () => now,
    totalBudget: 80,
    settings: {
      ...settings,
      crossPlatformFallback: true,
      directSearchFallback: true,
    },
    response: (url) =>
      url.pathname === "/api/163_music"
        ? {
            status: 404,
            body: {
              msg: "Music URL not found, song may be unavailable at this quality level",
            },
          }
        : { status: 200, body: { list: [] } },
    directSearchResponse() {
      started.resolve();
      return gate.promise;
    },
  });
  const state = host.sessions.getSession();
  state.breaker.complete(state.breaker.acquire("chksz:tx:direct"), "service");
  now += 120_000;
  const pending = outcome(host.handlers.musicUrl(song("search-held")));
  await started.promise;
  assert.equal(state.breaker.inspect("chksz:tx:direct").state, "half-open");
  assert.equal((await pending).error?.code, "CHKSZ_RESOLUTION_TIMEOUT");
  assert.equal(
    state.breaker.inspect("chksz:tx:direct").state,
    "open",
    "the outer timer owns direct-search cleanup too",
  );
  gate.resolve({ status: 200, body: {} });
  await setImmediate();
  assert.equal(state.breaker.inspect("chksz:tx:direct").failures, 1);
});
test("L3-4 double release/completion cannot mutate a newer half-open ticket", () => {
  let now = 0;
  const breaker = createCircuitBreaker({ clock: () => now });
  breaker.complete(breaker.acquire("chksz:account"), "service");
  now = 120_000;
  const old = breaker.acquire("chksz:account");
  breaker.complete(old, "candidate");
  const newer = breaker.acquire("chksz:account");
  for (const result of ["candidate", "success", "service"])
    breaker.complete(old, result, 7200);
  assert.equal(breaker.inspect("chksz:account").state, "half-open");
  assert.equal(breaker.inspect("chksz:account").failures, 1);
  breaker.complete(newer, "service");
  assert.equal(breaker.inspect("chksz:account").openUntil - now, 600_000);
});
