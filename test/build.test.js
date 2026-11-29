import assert from "node:assert/strict";
import { test } from "node:test";
import { bundlePlugin } from "../scripts/build.mjs";
import { loadPlugin } from "./plugin-host.js";

test("in-memory bundling is deterministic and runs in the minimal host", async () => {
  const first = await bundlePlugin();
  const second = await bundlePlugin();
  assert.ok(first.equals(second));
  const host = loadPlugin({ sourceText: first.toString(), response: {
    status: 200, body: { url: "https://cdn.example.test/bundle.mp3" },
  } });
  const result = await host.handlers.musicUrl({ source: "wy", quality: "hq", musicInfo: { id: "123" } });
  assert.equal(result.url, "https://cdn.example.test/bundle.mp3");
  assert.match(first.toString(), /@version\s+0\.9\.0/);
  assert.doesNotMatch(first.toString(), /\brequire\(|\bprocess\.|\bBuffer\b/);
});
