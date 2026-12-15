import assert from "node:assert/strict";
import { test } from "node:test";
import { loadPlugin } from "./plugin-host.js";
import { makeBodianResponse, bodianSearch, bodianTrack } from "./bodian-fixtures.js";

const song = { source: "wy", quality: "hq",
  musicInfo: { id: "186109", name: "晴天", singer: "周杰伦" } };
const free = makeBodianResponse();

for (const status of [401, 402, 403, 429])
  for (const business of [false, true]) {
    test(`ChKSz ${business ? "business" : "HTTP"} ${status} remains scoped while default free resolves`, async () => {
      const host = loadPlugin({ response: { status: business ? 200 : status,
        body: { code: status, msg: "restricted chksz_TEST_key" } }, bodianResponse: free });
      assert.match((await host.handlers.musicUrl(song)).url, /bodian/);
      assert.equal(host.requests.length, 1);
      assert.equal(host.bodianRequests.length, 3);
      await host.handlers.musicUrl({ ...song, musicInfo: { ...song.musicInfo, id: "186110" } });
      assert.equal(host.requests.length, 1, "account-wide cooldown prevents any ChKSz request");
      assert.equal(host.bodianRequests.length, 3, "search and URL cache avoid extra free requests");
      assert.ok(!JSON.stringify(host.logs).includes("chksz_TEST_key"));
    });
  }

for (const apiKey of ["", "invalid key"]) {
  test(`missing/invalid key skips only ChKSz and default free remains usable (${apiKey ? "invalid" : "missing"})`, async () => {
    const host = loadPlugin({ apiKey, bodianResponse: free });
    assert.match((await host.handlers.musicUrl(song)).url, /bodian/);
    assert.equal(host.requests.length, 0);
    assert.equal(host.bodianRequests.length, 3);
  });
}

test("no-key opt-out guides configuration and public wy artwork remains key-free", async () => {
  const host = loadPlugin({ apiKey: "", settings: { thirdPartyFallback: false }, bodianResponse: free,
    directSearchResponse: { status: 200, body: { code: 200, songs: [
      { id: 186109, album: { picUrl: "https://cdn.example.test/cover.jpg" } },
    ] } } });
  await assert.rejects(host.handlers.musicUrl(song), (error) => {
    assert.equal(error.code, "CHKSZ_CONFIG_MISSING");
    assert.match(error.message, /手动开启第三方/);
    assert.ok(error.attempts.every((a) => a.status === "skipped"));
    return true;
  });
  assert.equal((await host.handlers.musicPic(song)).url, "https://cdn.example.test/cover.jpg");
  assert.equal(host.requests.length, 0);
  assert.equal(host.bodianRequests.length, 0);
  host.setSetting("disabledChannels", "chksz,bodian");
  assert.equal((await host.handlers.musicPic(song)).url, "");
  assert.equal(host.directSearches.length, 1, "disabled public metadata cannot request again");
});

for (const appVersion of ["1.2.1", "1.1.0"])
  for (const reenable of [false, true]) {
    test(`opt-out ${reenable ? "and immediate re-opt-in" : "after default insertion"} fences pending search on host ${appVersion}`, async () => {
      let release, started;
      const ready = new Promise((resolve) => { started = resolve; });
      const host = loadPlugin({ apiKey: "", appVersion, bodianResponse: () => {
        started(); return new Promise((resolve) => { release = resolve; });
      } });
      const rejected = assert.rejects(host.handlers.musicUrl(song), { code: "CHKSZ_CONFIG_CHANGED" });
      await ready;
      host.setSetting("thirdPartyFallback", false);
      if (reenable) host.setSetting("thirdPartyFallback", true);
      release(bodianSearch([bodianTrack()]));
      await rejected;
      assert.equal(host.bodianRequests.length, 1, "old generation cannot unlock or fetch a URL");
      const reloaded = loadPlugin({ apiKey: "", appVersion,
        settings: { thirdPartyFallback: false }, bodianResponse: free });
      await assert.rejects(reloaded.handlers.musicUrl(song));
      assert.equal(reloaded.hostRequests.length, 0);
    });
  }
