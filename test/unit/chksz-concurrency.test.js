import assert from "node:assert/strict";
import { test } from "node:test";
import { loadModulePlugin } from "../module-host.js";

test("a recovering ChKSz account admits one capability across a quality ladder and resets only after its hit", async () => {
  let now = 0,
    release,
    started;
  const ready = new Promise((r) => {
    started = r;
  });
  const host = loadModulePlugin({
    clock: () => now,
    settings: { verifyDelivery: false },
    response: (url) => {
      if (url.searchParams.get("level") === "exhigh") {
        started();
        return new Promise((r) => {
          release = r;
        });
      }
      return {
        status: 200,
        body: { url: "https://cdn.example.test/recovered.mp3" },
      };
    },
  });
  const state = host.sessions.getSession();
  for (const id of ["chksz:account", "chksz:wy:playback"])
    state.breaker.complete(state.breaker.acquire(id), "service");
  now = 120_000;
  const provider = host.providers[0];
  const context = () => ({
    state,
    deadline: Date.now() + 10_000,
    globalBudget: { remaining: 64, deadline: Infinity },
  });
  const task = {
    source: "wy",
    id: "123",
    stage: "same",
    quality: "hq",
    track: { name: "Song" },
  };
  const first = provider.capabilities.resolveUrl(task, context());
  await ready;
  assert.equal(state.breaker.inspect("chksz:account").state, "half-open");
  await assert.rejects(
    provider.capabilities.resolveUrl({ ...task, id: "456" }, context()),
    { code: "CHKSZ_CHANNEL_COOLDOWN" },
  );
  assert.equal(host.requests.length, 1);
  release({
    status: 404,
    body: {
      msg: "Music URL not found, song may be unavailable at this quality level",
    },
  });
  assert.equal((await first).url, "https://cdn.example.test/recovered.mp3");
  assert.equal(
    host.requests.length,
    2,
    "one recovery capability may try its next quality",
  );
  for (const id of ["chksz:account", "chksz:wy:playback"])
    assert.equal(state.breaker.inspect(id).failures, 0);
});
