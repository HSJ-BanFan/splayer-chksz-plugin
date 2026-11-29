import assert from "node:assert/strict";
import { test } from "node:test";
import { loadPlugin } from "./plugin-host.js";

const song = {
  source: "wy",
  quality: "hq",
  musicInfo: { id: "186109", name: "晴天", singer: "周杰伦" },
};
const landing = {
  status: 200,
  body: '<script>document.cookie="mk_visit=TEST_cookie;path=/;"</script>',
};
const hit = {
  status: 200,
  body: {
    code: 200,
    data: [
      {
        name: "晴天",
        artist: "周杰伦",
        songid: "186109",
        url: "api.php?get=url&type=wy&id=186109&sign=TEST_sign&t=1900000000",
      },
    ],
  },
};
const free = (_url, options) => (options.method === "POST" ? hit : landing);

for (const status of [401, 402, 403, 429])
  for (const business of [false, true]) {
    test(`ChKSz ${business ? "business" : "HTTP"} ${status} remains scoped while opted-in free resolves`, async () => {
      const host = loadPlugin({
        settings: { thirdPartyFallback: true },
        response: {
          status: business ? 200 : status,
          body: { code: status, msg: "restricted chksz_TEST_key" },
        },
        jianbinResponse: free,
      });
      assert.match(
        (await host.handlers.musicUrl(song)).url,
        /www\.jbsou\.cn\/api\.php/,
      );
      assert.equal(host.requests.length, 1);
      assert.equal(host.jianbinRequests.length, 2);
      host.jianbinRequests.length = 0;
      await host.handlers.musicUrl({
        ...song,
        musicInfo: { ...song.musicInfo, id: "186109", name: "another" },
      });
      assert.equal(
        host.requests.length,
        1,
        "account-wide cooldown must prevent any ChKSz request",
      );
      assert.ok(!JSON.stringify(host.logs).includes("chksz_TEST_key"));
    });
  }

for (const apiKey of ["", "invalid key"]) {
  test(`missing/invalid key skips only ChKSz and opt-in free remains usable (${apiKey ? "invalid" : "missing"})`, async () => {
    const host = loadPlugin({
      apiKey,
      settings: { thirdPartyFallback: true },
      jianbinResponse: free,
    });
    assert.match((await host.handlers.musicUrl(song)).url, /www\.jbsou\.cn/);
    assert.equal(host.requests.length, 0);
    assert.equal(host.jianbinRequests.length, 2);
  });
}

test("no-key opt-out guides configuration and public wy artwork remains key-free", async () => {
  const host = loadPlugin({
    apiKey: "",
    jianbinResponse: free,
    directSearchResponse: {
      status: 200,
      body: {
        code: 200,
        songs: [
          {
            id: 186109,
            album: { picUrl: "https://cdn.example.test/cover.jpg" },
          },
        ],
      },
    },
  });
  await assert.rejects(host.handlers.musicUrl(song), (error) => {
    assert.equal(error.code, "CHKSZ_CONFIG_MISSING");
    assert.match(error.message, /手动开启第三方/);
    assert.ok(error.attempts.every((a) => a.status === "skipped"));
    return true;
  });
  assert.equal(
    (await host.handlers.musicPic(song)).url,
    "https://cdn.example.test/cover.jpg",
  );
  assert.equal(host.requests.length, 0);
  assert.equal(host.jianbinRequests.length, 0);
  host.setSetting("disabledChannels", "chksz,jianbin");
  assert.equal((await host.handlers.musicPic(song)).url, "");
  assert.equal(
    host.directSearches.length,
    1,
    "disabled public metadata provider cannot request again",
  );
});

test("legacy opt-out after default insertion invalidates pending bootstrap before it can search", async () => {
  let release, started;
  const ready = new Promise((r) => {
    started = r;
  });
  const host = loadPlugin({
    apiKey: "",
    settings: { jianbinFallback: true },
    jianbinResponse: () => {
      started();
      return new Promise((r) => {
        release = r;
      });
    },
  });
  const pending = host.handlers.musicUrl(song);
  const rejected = assert.rejects(pending, { code: "CHKSZ_CONFIG_CHANGED" });
  await ready;
  host.setSetting("thirdPartyFallback", false);
  release(landing);
  await rejected;
  assert.equal(host.jianbinRequests.length, 1, "no POST after opt-out");
  await assert.rejects(host.handlers.musicUrl(song), {
    code: "CHKSZ_CONFIG_MISSING",
  });
  assert.equal(host.jianbinRequests.length, 1);
  const reloaded = loadPlugin({
    apiKey: "",
    settings: { jianbinFallback: true, thirdPartyFallback: false },
    jianbinResponse: free,
  });
  await assert.rejects(reloaded.handlers.musicUrl(song));
  assert.equal(reloaded.hostRequests.length, 0);
});

test("unverified host versions require manual re-opt-in for legacy settings", async () => {
  const host = loadPlugin({
    apiKey: "",
    appVersion: "1.1.0",
    settings: { jianbinFallback: true },
    jianbinResponse: free,
  });
  await assert.rejects(host.handlers.musicUrl(song));
  assert.equal(host.hostRequests.length, 0);
  assert.match(JSON.stringify(host.logs), /手动开启 thirdPartyFallback/);
  host.setSetting("thirdPartyFallback", true);
  assert.match((await host.handlers.musicUrl(song)).url, /jbsou\.cn/);
});

test("opt-out and immediate re-opt-in fences the old bootstrap generation", async () => {
  let release, started;
  const ready = new Promise((r) => {
    started = r;
  });
  const host = loadPlugin({
    apiKey: "",
    settings: { thirdPartyFallback: true },
    jianbinResponse: () => {
      started();
      return new Promise((r) => {
        release = r;
      });
    },
  });
  const rejected = assert.rejects(host.handlers.musicUrl(song), {
    code: "CHKSZ_CONFIG_CHANGED",
  });
  await ready;
  host.setSetting("thirdPartyFallback", false);
  host.setSetting("thirdPartyFallback", true);
  release(landing);
  await rejected;
  assert.equal(
    host.jianbinRequests.length,
    1,
    "old generation cannot issue a POST after consent changes",
  );
});
