import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { md5 } from "../../src/providers/bodian/md5.js";
import { bodianAudioUrl } from "../../src/providers/bodian/index.js";

const vectors = [
  ["", "d41d8cd98f00b204e9800998ecf8427e"],
  ["a", "0cc175b9c0f1b6a831c399e269772661"],
  ["abc", "900150983cd24fb0d6963f7d28e17f72"],
  ["message digest", "f96b697d7cb7938d525a2f31aaf161d0"],
  ["abcdefghijklmnopqrstuvwxyz", "c3fcd3d76192e4007dfb496cca67e13b"],
  ["ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789", "d174ab98d277d9f5a5611c2c9f419d9f"],
  ["1234567890".repeat(8), "57edf4a22be3c955ac49da2e2107b67a"],
];
for (const [input, expected] of vectors) test(`RFC 1321 MD5 vector length ${input.length}`, () => {
  assert.equal(md5(input), expected);
});

test("internal UTF-8 encoding and multiblock padding agree with Node's independent reference", () => {
  for (const input of ["周杰伦 & Lara 🌊", "é中😀", "\ud800x\udfff", "\ud800\ud800\udc00",
    "\u0000\u007f\u0080\u07ff\u0800\uffff", ...[55, 56, 63, 64, 65, 119, 120].map((n) => "a".repeat(n))]) {
    assert.equal(md5(input), createHash("md5").update(input, "utf8").digest("hex"));
  }
  assert.equal(md5("a".repeat(1_000_000)), "7707d6ae4e027c70eea2a935c2296f21");
});

test("MD5 runs in an ES-only VM without encoding, crypto or host helpers", () => {
  const source = readFileSync(new URL("../../src/providers/bodian/md5.js", import.meta.url), "utf8");
  assert.doesNotMatch(source, /node:crypto|TextEncoder|splayer|\bimport\b/);
  assert.equal(vm.runInNewContext(`${source.replace("export function", "function")}\nmd5("abc")`, {}), vectors[2][1]);
});

test("Bodian audio signatures remove punctuation, sort characters and include the exact prefix and pathname", () => {
  for (const br of ["2000kflac", "320kmp3"]) {
    const rid = "118983", timestamp = 1724306124436;
    const url = new URL(bodianAudioUrl(rid, br, timestamp));
    const query = `br=${br}&musicId=${rid}&timestamp=${timestamp}`;
    const sorted = [...query.replace(/[^a-zA-Z0-9]/g, "")].sort().join("");
    const expected = createHash("md5").update(`kuwotest${sorted}/api/play/music/v2/audioUrl`).digest("hex");
    assert.equal(url.origin, "https://bd-api.kuwo.cn");
    assert.equal(url.pathname, "/api/play/music/v2/audioUrl");
    assert.equal(url.search, `?${query}&sign=${expected}`);
  }
});
