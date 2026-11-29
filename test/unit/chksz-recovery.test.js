import assert from "node:assert/strict";
import { test } from "node:test";
import { loadModulePlugin } from "../module-host.js";

test("a cross-platform candidate rejected by delivery matching cannot reset recovering service breakers", async () => {
  let now = 0;
  const host = loadModulePlugin({
    clock: () => now,
    settings: { verifyDelivery: false, directSearchFallback: false },
    response: (url) => {
      if (url.searchParams.has("msg"))
        return {
          status: 200,
          body: {
            list: [
              {
                mid: "12345678",
                name: "Song",
                singer: "Artist",
                interval: "03:00",
              },
            ],
          },
        };
      return {
        status: 200,
        body: {
          url: "https://cdn.example.test/candidate.mp3",
          name: "Song",
          singer: "Artist",
          interval: "09:00",
        },
      };
    },
  });
  const state = host.sessions.getSession();
  for (const id of ["chksz:account", "chksz:tx:search", "chksz:tx:playback"])
    state.breaker.complete(state.breaker.acquire(id), "service");
  now = 120_000;
  const result = await host.providers[0].capabilities.resolveUrl(
    {
      source: "wy",
      stage: "cross",
      quality: "lq",
      track: { name: "Song", singer: "Artist", interval: "03:00" },
    },
    {
      state,
      deadline: Date.now() + 10_000,
      globalBudget: { remaining: 64, deadline: Infinity },
    },
  );
  assert.equal(result, null);
  for (const id of ["chksz:account", "chksz:tx:search", "chksz:tx:playback"])
    assert.equal(state.breaker.inspect(id).failures, 1, id);
});
