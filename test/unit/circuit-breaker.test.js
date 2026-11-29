import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createCircuitBreaker,
  createPersistence,
} from "../../src/core/circuit-breaker.js";

const flush = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
};
const deferred = () => {
  let resolve;
  const promise = new Promise((r) => {
    resolve = r;
  });
  return { promise, resolve };
};

test("service backoff progresses, bounded Retry-After wins, recovery resets", () => {
  let now = 1000;
  const b = createCircuitBreaker({ clock: () => now });
  for (const duration of [120_000, 600_000, 1_800_000, 7_200_000, 7_200_000]) {
    b.complete(b.acquire("free"), "service");
    assert.equal(b.inspect("free").openUntil - now, duration);
    assert.equal(b.acquire("free"), null);
    now += duration;
  }
  b.complete(b.acquire("free"), "success");
  assert.equal(b.inspect("free").failures, 0);
  b.complete(b.acquire("free"), "service", 999999);
  assert.equal(b.inspect("free").openUntil - now, 7_200_000);
});

test("only one half-open caller probes; candidate misses and racing successes do not reset failures", () => {
  let now = 0;
  const b = createCircuitBreaker({ clock: () => now });
  const first = b.acquire("p"),
    racing = b.acquire("p");
  b.complete(first, "service");
  b.complete(racing, "success");
  assert.equal(b.inspect("p").failures, 1);
  now = 120_000;
  const half = b.acquire("p");
  assert.equal(half.halfOpen, true);
  assert.equal(b.acquire("p"), null);
  b.complete(half, "candidate");
  assert.equal(b.inspect("p").failures, 1);
  const next = b.acquire("p");
  b.complete(next, "service");
  b.complete(next, "service");
  assert.equal(b.inspect("p").failures, 2);
});

test("absent, throwing and rejecting storage never blocks or rejects startup", async () => {
  for (const storage of [
    undefined,
    {},
    {
      get() {
        throw Error("bad");
      },
      set() {
        throw Error("bad");
      },
    },
    {
      get: () => Promise.reject(Error("bad")),
      set: () => Promise.reject(Error("bad")),
    },
  ]) {
    const b = createCircuitBreaker({ persistence: createPersistence(storage) });
    b.complete(b.acquire("p"), "service");
    await flush();
    assert.equal(b.inspect("p").failures, 1);
  }
});

test("persistence coalesces writes and restores matching sessions", async () => {
  const values = new Map(),
    writes = [];
  const persistence = createPersistence({
    get: (key) => values.get(key),
    set: (key, value) => {
      values.set(key, value);
      writes.push(value);
    },
  });
  const b = createCircuitBreaker({
    clock: () => 0,
    scope: "same",
    persistence,
  });
  b.complete(b.acquire("p"), "service");
  await flush();
  assert.equal(writes.length, 1);
  const restored = createCircuitBreaker({
    clock: () => 100,
    scope: "same",
    persistence,
  });
  restored.inspect("p");
  await flush();
  assert.equal(restored.acquire("p"), null);
  const other = createCircuitBreaker({
    clock: () => 100,
    scope: "new-key",
    persistence,
  });
  other.inspect("p");
  await flush();
  assert.ok(other.acquire("p"));
});

test("stale loads cannot overwrite active failures or load into disposed sessions", async () => {
  const load = deferred();
  const persistence = createPersistence({ get: () => load.promise, set() {} });
  const seed = createCircuitBreaker({ scope: "s", clock: () => 0 });
  seed.complete(seed.acquire("p"), "service");
  const b = createCircuitBreaker({ scope: "s", clock: () => 0, persistence });
  b.complete(b.acquire("p"), "service");
  const snapshot = { ...seed.snapshot("p"), failures: 4, openUntil: 7_200_000 };
  load.resolve(snapshot);
  await flush();
  assert.equal(b.inspect("p").failures, 1);
  const disposed = createCircuitBreaker({
    scope: "s",
    clock: () => 0,
    persistence,
  });
  disposed.inspect("p");
  disposed.dispose();
  await flush();
  assert.equal(disposed.inspect("p").failures, 0);
});

test("serialized writes finish in order across configuration sessions", async () => {
  const gate = deferred(),
    writes = [],
    values = new Map();
  const persistence = createPersistence({
    get: (k) => values.get(k),
    async set(k, v) {
      writes.push(v);
      if (writes.length === 1) await gate.promise;
      values.set(k, v);
    },
  });
  const old = createCircuitBreaker({
    scope: "old",
    clock: () => 0,
    persistence,
  });
  old.complete(old.acquire("p"), "service");
  await flush();
  old.dispose();
  const next = createCircuitBreaker({
    scope: "new",
    clock: () => 100,
    persistence,
  });
  next.complete(next.acquire("p"), "service");
  await flush();
  assert.equal(writes.length, 1);
  gate.resolve();
  await flush();
  assert.equal(writes.length, 2);
  assert.deepEqual(values.get("breaker:v1:p"), next.snapshot("p"));
});

test("a closed success cannot hide a concurrent service failure; late Retry-After can only extend", () => {
  const b = createCircuitBreaker({ clock: () => 0 });
  const success = b.acquire("p"),
    short = b.acquire("p"),
    long = b.acquire("p");
  b.complete(success, "success");
  b.complete(short, "service");
  assert.equal(b.inspect("p").failures, 1);
  b.complete(long, "service", 600);
  assert.equal(b.inspect("p").failures, 1);
  assert.equal(b.inspect("p").openUntil, 600_000);
});
