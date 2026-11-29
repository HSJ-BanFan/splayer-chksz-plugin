import assert from "node:assert/strict";
import { test } from "node:test";
import { loadPlugin } from "./plugin-host.js";

test("a valid cached playback survives account cooldown without spending another ChKSz request", async () => {
  const start = 1_900_000_000_000;
  const host = loadPlugin({
    now: () => start,
    response: (url) =>
      url.searchParams.has("keyword")
        ? {
            status: 200,
            body: { list: [{ id: "123", name: "Song", singer: "Artist" }] },
          }
        : url.searchParams.get("id") === "cached"
          ? {
              status: 200,
              body: {
                url: "https://cdn.example.test/cached.mp3",
                lyric: "cached lyric",
                cover: "https://cdn.example.test/cover.jpg",
                expire: start / 1000 + 300,
              },
            }
          : { status: 429, body: { msg: "quota" } },
  });
  const song = (id) => ({ source: "wy", quality: "hq", musicInfo: { id } });
  assert.equal(
    (await host.handlers.musicUrl(song("cached"))).url,
    "https://cdn.example.test/cached.mp3",
  );
  assert.equal(
    (await host.handlers.musicSearch({ source: "wy", keyword: "Song" })).list[0]
      .id,
    "123",
  );
  await assert.rejects(host.handlers.musicUrl(song("restricted")), {
    code: "CHKSZ_HTTP_429",
  });
  assert.equal(
    (await host.handlers.musicUrl(song("cached"))).url,
    "https://cdn.example.test/cached.mp3",
  );
  assert.equal(
    (await host.handlers.musicLyric(song("cached"))).lyric,
    "cached lyric",
  );
  assert.equal(
    (await host.handlers.musicPic(song("cached"))).url,
    "https://cdn.example.test/cover.jpg",
  );
  assert.equal(
    (await host.handlers.musicSearch({ source: "wy", keyword: "Song" })).list[0]
      .id,
    "123",
  );
  assert.equal(host.requests.length, 3);
});
