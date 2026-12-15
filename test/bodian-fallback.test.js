import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { loadPlugin } from "./plugin-host.js";
import { loadModulePlugin } from "./module-host.js";
import { bodianSearch, bodianTrack, bodianUnlock, bodianAudio, makeBodianResponse } from "./bodian-fixtures.js";
import { bodianAudioUrl } from "../src/providers/bodian/index.js";

const UNAVAILABLE = { status: 404, body: { msg: "Music URL not found, song may be unavailable at this quality level" } };
const song = (source = "wy", fields = {}, quality = "lossless") => ({ source, quality, musicInfo: {
  id: "186109", songmid: "qq-song", hash: "a".repeat(32), name: "晴天", singer: "周杰伦", interval: "04:29", ...fields,
} });
const paths = (host) => host.bodianRequests.map(({ url }) => new URL(url).pathname);
const watches = (host) => host.bodianRequests.filter(({ url }) => url.includes("/advert/watch?"));
const audios = (host) => host.bodianRequests.filter(({ url }) => url.includes("/audioUrl?"));
const deferred = () => { let resolve, reject; const promise = new Promise((r, j) => { resolve = r; reject = j; }); return { promise, resolve, reject }; };
const outcome = (pending) => pending.then((value) => ({ value }), (error) => ({ error }));
const freeHost = (options = {}) => loadPlugin({ apiKey: "", bodianResponse: makeBodianResponse(), ...options });
const manualClock = () => {
  let now = Date.now(), id = 0;
  const pending = new Map();
  return { now: () => now, timers: {
    setTimeout(callback, delay) { pending.set(++id, { callback, until: now + delay, delay }); return id; },
    clearTimeout(key) { pending.delete(key); },
  }, advance(ms) {
    now += ms;
    for (const [key, timer] of [...pending].sort((a, b) => a[1].until - b[1].until))
      if (timer.until <= now && pending.delete(key)) timer.callback();
  }, pending };
};

for (const source of ["wy", "tx", "kg"]) {
  test(`${source} resolves lossless through Bodian (${source === "wy" ? "after primary miss" : "before ChKSz"})`, async () => {
    const host = loadPlugin({ response: source === "wy" ? UNAVAILABLE : { status: 200, body: { url: "https://cdn.example.test/primary.flac" } },
      bodianResponse: makeBodianResponse({ audio: bodianAudio({ audioUrl: "http://cdn.example.test/less.flac" }) }) });
    const result = await host.handlers.musicUrl(song(source));
    assert.equal(result.url, "https://cdn.example.test/bodian.flac");
    assert.equal(result.quality, "lossless");
    assert.ok(!("expire" in result), "unknown expiry is never invented");
    assert.deepEqual(paths(host), ["/r.s", "/api/service/advert/watch", "/api/play/music/v2/audioUrl"]);
    assert.equal(new URL(audios(host)[0].url).searchParams.get("br"), "2000kflac");
    if (source === "wy") assert.ok(host.requests.length > 0);
    else assert.equal(host.requests.length, 0);
    assert.ok(host.requests.every(({ url }) => !new URL(url).searchParams.has("msg") && !new URL(url).searchParams.has("keyword")));
    assert.equal(host.deliveryProbes.length, 1);
    assert.equal(host.deliveryProbes[0].options.headers.Range, "bytes=0-3");
    assert.match(JSON.stringify(host.logs), /已由波点兜底解析.*lossless/);
  });
}

test("healthy NetEase primary result skips Bodian entirely", async () => {
  const host = loadPlugin({ response: { status: 200, body: { url: "https://cdn.example.test/primary.flac" } },
    bodianResponse: makeBodianResponse() });
  assert.match((await host.handlers.musicUrl(song())).url, /primary/);
  assert.equal(host.bodianRequests.length, 0);
});

for (const source of ["tx", "kg"]) {
  test(`${source} falls back to ChKSz same-platform when Bodian misses or is disabled`, async () => {
    const missed = loadPlugin({ response: { status: 200, body: { url: "https://cdn.example.test/primary.flac" } },
      bodianResponse: bodianSearch([]) });
    assert.match((await missed.handlers.musicUrl(song(source))).url, /primary/);
    assert.equal(missed.bodianRequests.length, 1);
    assert.equal(missed.requests.length, 1);

    const disabled = loadPlugin({ settings: { thirdPartyFallback: false },
      response: { status: 200, body: { url: "https://cdn.example.test/primary.flac" } },
      bodianResponse: makeBodianResponse() });
    assert.match((await disabled.handlers.musicUrl(song(source))).url, /primary/);
    assert.equal(disabled.bodianRequests.length, 0);
    assert.equal(disabled.requests.length, 1);
  });
}

test("QQ 503 cools ChKSz playback after a Bodian miss so the second miss makes zero ChKSz requests", async () => {
  const host = loadPlugin({ settings: { crossPlatformFallback: false },
    response: { status: 503, body: {} }, bodianResponse: bodianSearch([]) });
  await assert.rejects(host.handlers.musicUrl(song("tx")));
  const first = host.requests.length;
  await assert.rejects(host.handlers.musicUrl(song("tx", { songmid: "another-qq-song", name: "夜曲" })));
  assert.equal(first, 1);
  assert.equal(host.requests.length, first);
});

for (const failure of ["miss", "service"]) {
  test(`Bodian ${failure} still permits ChKSz cross-platform; a service cooldown skips future Bodian`, async () => {
    const host = loadPlugin({
      bodianResponse: failure === "miss" ? bodianSearch([]) : { status: 503, body: {} },
      response: (url) => {
        if (url.pathname === "/api/163_music") return UNAVAILABLE;
        if (url.searchParams.has("msg")) return { status: 200, body: { list: [
          { mid: "matched-qq", name: "晴天", singer: "周杰伦", interval: 269 },
        ] } };
        return { status: 200, body: { url: "https://cdn.example.test/cross.mp3", name: "晴天", singer: "周杰伦", interval: 269 } };
      },
    });
    assert.match((await host.handlers.musicUrl(song())).url, /cross/);
    const urls = host.hostRequests.map(({ url }) => new URL(url));
    const freeIndex = urls.findIndex((url) => url.host === "search.kuwo.cn");
    const crossIndex = urls.findIndex((url) => url.host === "api.chksz.com" && url.searchParams.has("msg"));
    assert.ok(freeIndex > 0 && crossIndex > freeIndex);
    await host.handlers.musicUrl(song("wy", { id: "186110" }));
    assert.equal(host.bodianRequests.length, 1, "empty search cache or service breaker avoids repeated free traffic");
  });
}

test("request URLs, query parameters, headers and unlock payload follow the verified HTTPS protocol", async () => {
  const host = freeHost();
  await host.handlers.musicUrl(song());
  const search = new URL(host.bodianRequests[0].url);
  assert.equal(search.protocol, "https:");
  assert.deepEqual(Object.fromEntries(search.searchParams), { correct: "1", vipver: "1", stype: "comprehensive",
    encoding: "utf8", rformat: "json", mobi: "1", show_copyright_off: "1", searchapi: "6", all: "晴天 周杰伦" });
  const watch = watches(host)[0], audio = audios(host)[0];
  assert.equal(watch.options.method, "POST");
  assert.equal(new URL(watch.url).searchParams.get("timestamp"), "1724306124436");
  assert.equal(new URL(watch.url).searchParams.get("sign"), "15a676d66285117ad714e8c8371691da");
  assert.deepEqual(JSON.parse(watch.options.body), { type: 5, subType: 5, musicId: 0, adToken: "" });
  assert.equal(watch.options.headers["content-type"], "application/json; charset=utf-8");
  assert.equal(watch.options.headers.qimei36, "1e9970cbcdc20a031dee9f37100017e1840e");
  for (const entry of [watch, audio]) {
    assert.equal(entry.options.headers["user-agent"], "Dart/2.19 (dart:io)");
    assert.equal(entry.options.headers.plat, "ar");
    assert.equal(entry.options.headers.channel, "aliopen");
    assert.equal(entry.options.headers.ver, "3.9.0");
    assert.match(entry.options.headers.devid, /^\d{11}$/);
  }
  assert.equal(audio.options.headers.devid, watch.options.headers.devid);
  assert.equal(audio.options.headers["X-Forwarded-For"], "1.0.1.114");
  const url = new URL(audio.url);
  assert.equal(audio.url, bodianAudioUrl("186109", "2000kflac", url.searchParams.get("timestamp")));
  assert.ok(host.bodianRequests[0].options.timeout <= 3500);
  assert.ok(watch.options.timeout <= 3000);
  assert.ok(audio.options.timeout <= 3500);
});

test("two different songs reuse the same unlocked device session", async () => {
  const host = freeHost({ bodianResponse: (url) => url.host === "search.kuwo.cn"
    ? bodianSearch([bodianTrack({ MUSICRID: url.searchParams.get("all").startsWith("夜曲") ? "MUSIC_2" : "MUSIC_1",
      SONGNAME: url.searchParams.get("all").split(" " )[0] })])
    : url.pathname.endsWith("/watch") ? bodianUnlock : bodianAudio() });
  await host.handlers.musicUrl(song());
  await host.handlers.musicUrl(song("tx", { name: "夜曲", songmid: "new" }));
  assert.equal(watches(host).length, 1);
  assert.equal(audios(host).length, 2);
  assert.equal(new Set(audios(host).map(({ options }) => options.headers.devid)).size, 1);
});

test("concurrent songs coalesce one unlock and charge only actual network requests", async () => {
  const gate = deferred(), started = deferred();
  const standard = makeBodianResponse();
  const host = loadModulePlugin({ apiKey: "", settings: { verifyDelivery: false },
    bodianResponse: (url) => {
      if (url.pathname.endsWith("/watch")) { started.resolve(); return gate.promise; }
      return standard(url);
    } });
  const first = host.handlers.musicUrl(song());
  const second = host.handlers.musicUrl(song("tx"));
  await started.promise;
  await setImmediate();
  assert.equal(watches(host).length, 1);
  gate.resolve(bodianUnlock);
  await Promise.all([first, second]);
  assert.equal(watches(host).length, 1);
  assert.equal(host.sessions.getSession().providers.bodian.unlockPending, null);
});

test("an unlock waiter retries with its own budget after the initiating host request is cancelled", async () => {
  const gate = deferred(), started = deferred();
  const standard = makeBodianResponse();
  let unlocks = 0;
  const host = loadModulePlugin({ apiKey: "", settings: { verifyDelivery: false },
    bodianResponse: (url) => {
      if (url.pathname.endsWith("/watch") && ++unlocks === 1) { started.resolve(); return gate.promise; }
      return standard(url);
    } });
  const first = outcome(host.handlers.musicUrl(song("wy", { id: "1" })));
  await started.promise;
  const second = outcome(host.handlers.musicUrl(song("wy", { id: "2" })));
  await setImmediate();
  gate.reject(Object.assign(Error("cancelled"), { code: "PLUGIN_CANCELLED" }));
  assert.equal((await first).error?.code, "PLUGIN_CANCELLED");
  assert.equal((await second).value?.quality, "lossless");
  assert.equal(watches(host).length, 2);
  assert.equal(host.sessions.getSession().breaker.inspect("bodian").failures, 0);
});

test("an unlock waiter retries with its own budget when an older initiator hits its stage deadline", async () => {
  const time = manualClock(), started = deferred(), standard = makeBodianResponse();
  let unlocks = 0;
  const host = freeHost({ ...time, settings: { verifyDelivery: false }, bodianResponse: (url) => {
    if (url.host === "search.kuwo.cn" && host.bodianRequests.length === 1) time.advance(2500);
    if (url.pathname.endsWith("/watch") && ++unlocks === 1) { started.resolve(); return new Promise(() => {}); }
    return standard(url);
  } });
  const first = outcome(host.handlers.musicUrl(song()));
  await started.promise;
  const second = outcome(host.handlers.musicUrl(song("tx")));
  await setImmediate();
  assert.equal(watches(host).length, 1);
  time.advance(2500);
  assert.equal((await first).error?.attempts.find((a) => a.providerId === "bodian").error.code, "BODIAN_BUDGET_EXHAUSTED");
  assert.equal((await second).value?.quality, "lossless");
  assert.equal(watches(host).length, 2);
});

for (const forever of [false, true]) {
  test(`20018 re-unlocks and retries once${forever ? " then opens the service breaker" : " successfully"}`, async () => {
    let audioCount = 0;
    const standard = makeBodianResponse();
    const host = loadModulePlugin({ apiKey: "", settings: { verifyDelivery: false }, bodianResponse: (url) =>
      url.pathname.endsWith("/audioUrl") && (++audioCount === 1 || forever)
        ? { status: 200, body: { code: 20018 } } : standard(url) });
    if (forever) {
      await assert.rejects(host.handlers.musicUrl(song()), (error) => {
        assert.ok(error.attempts.some((a) => a.error?.code === "BODIAN_UNLOCK_FAILED" && a.reason === "service")); return true;
      });
      assert.equal(host.sessions.getSession().breaker.inspect("bodian").failures, 1);
      await assert.rejects(host.handlers.musicUrl(song("tx")));
      assert.equal(host.bodianRequests.length, 5);
    } else assert.equal((await host.handlers.musicUrl(song())).quality, "lossless");
    assert.equal(watches(host).length, 2);
    assert.equal(audios(host).length, 2);
  });
}

test("a stale concurrent 20018 cannot discard a newer successful unlock", async () => {
  let now = Date.now(), audioCount = 0;
  const stale = deferred(), started = deferred();
  const standard = makeBodianResponse();
  const host = loadModulePlugin({ apiKey: "", clock: () => now, settings: { verifyDelivery: false }, bodianResponse: (url) => {
    if (url.pathname.endsWith("/audioUrl")) {
      if (++audioCount === 1) { started.resolve(); return stale.promise; }
      if (audioCount === 2) return { status: 200, body: { code: 20018 } };
    }
    return standard(url);
  } });
  const first = host.handlers.musicUrl(song());
  await started.promise;
  now++;
  await host.handlers.musicUrl(song("tx"));
  stale.resolve({ status: 200, body: { code: 20018 } });
  await first;
  assert.equal(watches(host).length, 2, "the late error must reuse the newer unlock");
});

for (const reason of ["missing URL", "bad delivery"]) {
  test(`lossless ${reason} downgrades to 320k MP3 with hq reporting`, async () => {
    const standard = makeBodianResponse();
    const host = freeHost({ bodianResponse: (url) => url.pathname.endsWith("/audioUrl")
      ? url.searchParams.get("br") === "2000kflac"
        ? bodianAudio({ audioHttpsUrl: reason === "missing URL" ? "" : "https://cdn.example.test/bad.flac" })
        : bodianAudio({ audioHttpsUrl: "https://cdn.example.test/good.mp3", format: "mp3", bitrate: 320 })
      : standard(url), probeResponse: (url) => url.pathname.endsWith("bad.flac")
        ? { status: 200, headers: { "Content-Type": "text/html" }, body: "error" }
        : { status: 206, body: new Uint8Array([73, 68, 51]) } });
    const result = await host.handlers.musicUrl(song());
    assert.equal(result.quality, "hq");
    assert.match(result.url, /good.mp3/);
    assert.deepEqual(audios(host).map(({ url }) => new URL(url).searchParams.get("br")), ["2000kflac", "320kmp3"]);
  });
}
for (const quality of ["hq", "sq", "lq", "hi-res"]) {
  test(`${quality} chooses the correct ladder and never reports hi-res`, async () => {
    const high = quality === "hi-res";
    const host = freeHost({ bodianResponse: makeBodianResponse({ audio: bodianAudio({
      format: high ? "flac" : "mp3", bitrate: high ? 2000 : 320 }) }) });
    assert.equal((await host.handlers.musicUrl(song("wy", {}, quality))).quality, high ? "lossless" : "hq");
    assert.equal(new URL(audios(host)[0].url).searchParams.get("br"), high ? "2000kflac" : "320kmp3");
  });
}
for (const [data, expected] of [[{ format: "FLAC", bitrate: 320 }, "lossless"],
  [{ format: "mp3", bitrate: "1000" }, "lossless"], [{ format: "mp3", bitrate: 320 }, "hq"],
  [{ format: undefined, bitrate: undefined }, "lossless"], [{ format: undefined, bitrate: 0 }, "hq"]]) {
  test(`served fields ${JSON.stringify(data)} report ${expected}`, async () => {
    const host = freeHost({ bodianResponse: makeBodianResponse({ audio: bodianAudio(data) }) });
    assert.equal((await host.handlers.musicUrl(song())).quality, expected);
  });
}
for (const [https, http] of [["http://cdn.example.test/wrong-scheme", "http://cdn.example.test/audio.mp3"],
  ["https://", "https://cdn.example.test/audio.mp3"]]) {
  test(`invalid audioHttpsUrl ${https} falls back to valid audioUrl`, async () => {
    const host = freeHost({ bodianResponse: makeBodianResponse({ audio: bodianAudio({ audioHttpsUrl: https, audioUrl: http }) }) });
    assert.equal((await host.handlers.musicUrl(song())).url, http);
  });
}

for (const fields of [{ SONGNAME: "雨天" }, { ARTIST: "张三" }, { SONGNAME: "晴天 (Live)" },
  { SONGNAME: "晴天 (Remix)" }, { DURATION: "290" }, { DURATION: undefined }, { MUSICRID: "MUSIC_invalid" }]) {
  test(`strict matcher rejects ${JSON.stringify(fields)} without unlocking or cooling the service`, async () => {
    const host = loadModulePlugin({ apiKey: "", bodianResponse: makeBodianResponse({ list: [bodianTrack(fields)] }) });
    await assert.rejects(host.handlers.musicUrl(song()));
    assert.equal(host.bodianRequests.length, 1);
    assert.equal(watches(host).length, 0);
    assert.equal(host.sessions.getSession().breaker.inspect("bodian").failures, 0);
  });
}
test("HTML entities decode in titles and artists; search accepts the first musicpage in any content slot", async () => {
  const host = freeHost({ bodianResponse: makeBodianResponse({ list: [bodianTrack({
    SONGNAME: "Rock&nbsp;&amp;&nbsp;Roll&apos;s &lt;Song&gt; &quot;One&quot; &#39;Two&#39;", ARTIST: "甲&amp;乙" })] }) });
  assert.equal((await host.handlers.musicUrl(song("wy", { name: `Rock & Roll's <Song> "One" 'Two'`, singer: "甲/乙" }))).quality, "lossless");
});
test("candidate ranking prefers exact titles over duration-supported relaxed titles and preserves ties", async () => {
  const host = freeHost({ bodianResponse: makeBodianResponse({ list: [
    bodianTrack({ MUSICRID: "MUSIC_1", SONGNAME: "晴天" }),
    bodianTrack({ MUSICRID: "MUSIC_2", SONGNAME: "晴天 (Remastered)" }),
    bodianTrack({ MUSICRID: "MUSIC_3", SONGNAME: "晴天 (Remastered)" }),
  ] }) });
  await host.handlers.musicUrl(song("wy", { name: "晴天 (Remastered)" }));
  assert.equal(new URL(audios(host)[0].url).searchParams.get("musicId"), "2");
});

for (const settings of [{ thirdPartyFallback: false }, { disabledChannels: "bodian" }]) {
  test(`${JSON.stringify(settings)} sends zero Bodian requests`, async () => {
    const host = freeHost({ settings });
    await assert.rejects(host.handlers.musicUrl(song()));
    assert.equal(host.bodianRequests.length, 0);
  });
}
test("missing title makes zero network requests and never opens the service breaker", async () => {
  const host = loadModulePlugin({ apiKey: "", bodianResponse: makeBodianResponse() });
  await assert.rejects(host.handlers.musicUrl(song("wy", { name: "" })));
  assert.equal(host.hostRequests.length, 0);
  assert.equal(host.sessions.getSession().breaker.inspect("bodian").failures, 0);
});

test("search and unknown-expiry URL caches last five minutes and return copies", async () => {
  const time = manualClock(), host = freeHost(time);
  const first = await host.handlers.musicUrl(song());
  first.url = "mutated";
  time.advance(299_999);
  assert.match((await host.handlers.musicUrl(song())).url, /bodian/);
  assert.equal(host.bodianRequests.length, 3);
  time.advance(1);
  await host.handlers.musicUrl(song());
  assert.equal(host.bodianRequests.length, 5, "expired search and URL refetch; unlock remains valid");
});
test("valid empty search caches for sixty seconds", async () => {
  const time = manualClock(), host = freeHost({ ...time, bodianResponse: bodianSearch([]) });
  await assert.rejects(host.handlers.musicUrl(song()));
  time.advance(59_999);
  await assert.rejects(host.handlers.musicUrl(song()));
  assert.equal(host.bodianRequests.length, 1);
  time.advance(1);
  await assert.rejects(host.handlers.musicUrl(song()));
  assert.equal(host.bodianRequests.length, 2);
});
test("smartCache false disables search/URL caching but keeps session unlock reuse", async () => {
  const host = freeHost({ settings: { smartCache: false } });
  await host.handlers.musicUrl(song());
  await host.handlers.musicUrl(song());
  assert.equal(host.bodianRequests.length, 5);
  assert.equal(watches(host).length, 1);
});
for (const seconds of [0, 60, 1800, 9999]) {
  test(`unlock expiry ${seconds}s applies defaults, bounds and a sixty-second safety margin`, async () => {
    const now = Date.now();
    const host = loadModulePlugin({ apiKey: "", clock: () => now,
      bodianResponse: makeBodianResponse({ unlock: { status: 200, body: { code: 200, data: { expireTime: seconds } } } }) });
    await host.handlers.musicUrl(song());
    assert.equal(host.sessions.getSession().providers.bodian.unlockUntil - now,
      Math.max(120, Math.min(1800, seconds || 1800)) * 1000 - 60_000);
  });
}

for (const economyMode of [false, true]) {
  test(`private request budget ${economyMode ? 4 : 6} caps candidate and quality attempts`, async () => {
    const host = loadModulePlugin({ apiKey: "", settings: { economyMode, verifyDelivery: false },
      bodianResponse: makeBodianResponse({ list: [1, 2, 3, 4].map((n) => bodianTrack({ MUSICRID: `MUSIC_${n}` })),
        audio: bodianAudio({ audioHttpsUrl: "" }) }) });
    await assert.rejects(host.handlers.musicUrl(song()), (error) => {
      const free = error.attempts.find((a) => a.providerId === "bodian");
      assert.equal(free.reason, "candidate");
      assert.equal(free.error.code, economyMode ? "BODIAN_NO_URL" : "BODIAN_BUDGET_EXHAUSTED"); return true;
    });
    assert.equal(host.bodianRequests.length, economyMode ? 4 : 6);
    assert.equal(host.sessions.getSession().breaker.inspect("bodian").failures, 0);
  });
}
test("global request budget counts search, unlock, audio and delivery before any extra request", async () => {
  const host = loadModulePlugin({ apiKey: "", totalRequests: 3, bodianResponse: makeBodianResponse() });
  await assert.rejects(host.handlers.musicUrl(song()), { code: "CHKSZ_RESOLUTION_TIMEOUT" });
  assert.equal(host.bodianRequests.length, 3);
  assert.equal(host.deliveryProbes.length, 0);
});
test("five-second stage limit bounds a host that ignores timeout without cooling the service", async () => {
  const time = manualClock(), started = deferred();
  const host = freeHost({ ...time, bodianResponse: () => { started.resolve(); return new Promise(() => {}); } });
  const result = outcome(host.handlers.musicUrl(song()));
  await started.promise;
  time.advance(5000);
  const { error } = await result;
  assert.equal(error.attempts.find((a) => a.providerId === "bodian").error.code, "BODIAN_BUDGET_EXHAUSTED");
  assert.equal(host.bodianRequests.length, 1);
  assert.equal(time.pending.size, 0);
});

test("audio timeout clamps to the remaining five-second stage after search and unlock", async () => {
  const time = manualClock(), started = deferred(), standard = makeBodianResponse();
  const host = freeHost({ ...time, bodianResponse: (url) => {
    if (url.host === "search.kuwo.cn") time.advance(2000);
    else if (url.pathname.endsWith("/watch")) time.advance(1000);
    else { started.resolve(); return new Promise(() => {}); }
    return standard(url);
  } });
  const result = outcome(host.handlers.musicUrl(song()));
  await started.promise;
  assert.equal(audios(host)[0].options.timeout, 2000);
  time.advance(2000);
  const { error } = await result;
  assert.equal(error.attempts.find((a) => a.providerId === "bodian").error.code, "BODIAN_BUDGET_EXHAUSTED");
  assert.equal(time.pending.size, 0);
});

test("the unlock window expires early and refreshes once for an uncached next song", async () => {
  const time = manualClock(), host = freeHost({ ...time, settings: { smartCache: false } });
  await host.handlers.musicUrl(song());
  time.advance(1_740_000);
  await host.handlers.musicUrl(song("tx"));
  assert.equal(watches(host).length, 2);
});

test("explicit media expiry is retained and bounds URL cache lifetime", async () => {
  const time = manualClock(), expire = time.now() + 40_000;
  const host = freeHost({ ...time, bodianResponse: makeBodianResponse({ audio: bodianAudio({ expire }) }) });
  assert.equal((await host.handlers.musicUrl(song())).expire, expire);
  time.advance(10_000);
  await host.handlers.musicUrl(song());
  assert.equal(audios(host).length, 2, "the thirty-second cache margin expires this short-lived URL");
});

for (const stage of ["/r.s", "/api/service/advert/watch", "/api/play/music/v2/audioUrl", "probe"]) {
  test(`host cancellation at ${stage} stops all later traffic and preserves breaker health`, async () => {
    const standard = makeBodianResponse();
    const cancelled = () => { throw Object.assign(Error("cancelled"), { code: "PLUGIN_CANCELLED" }); };
    const host = loadModulePlugin({ apiKey: "", bodianResponse: (url) => url.pathname === stage ? cancelled() : standard(url),
      probeResponse: stage === "probe" ? cancelled : undefined });
    await assert.rejects(host.handlers.musicUrl(song()), { code: "PLUGIN_CANCELLED" });
    assert.equal(host.bodianRequests.length, stage === "/r.s" ? 1 : stage.endsWith("watch") ? 2 : 3);
    assert.equal(host.sessions.getSession().breaker.inspect("bodian").failures, 0);
  });
}
for (const stage of ["/api/service/advert/watch", "/api/play/music/v2/audioUrl", "probe"]) {
  test(`configuration changes fence late ${stage} results and prevent old cache writes`, async () => {
    const gate = deferred(), started = deferred(), standard = makeBodianResponse();
    const held = () => { started.resolve(); return gate.promise; };
    const host = loadModulePlugin({ apiKey: "", bodianResponse: (url) => url.pathname === stage ? held() : standard(url),
      probeResponse: stage === "probe" ? held : undefined });
    const old = host.sessions.getSession();
    const rejected = assert.rejects(host.handlers.musicUrl(song()), { code: "CHKSZ_CONFIG_CHANGED" });
    await started.promise;
    host.setSetting("thirdPartyFallback", false);
    host.setSetting("thirdPartyFallback", true);
    gate.resolve(stage === "probe" ? { status: 206, body: new Uint8Array([1]) }
      : stage.endsWith("watch") ? bodianUnlock : bodianAudio());
    await rejected;
    assert.equal(host.sessions.getSession().providers.bodian.responses.size, 0);
    assert.equal(old.providers.bodian.unlockPending, null);
  });
}

test("HTTP 429 Retry-After opens only Bodian's bounded service cooldown", async () => {
  const now = Date.now(), host = loadModulePlugin({ apiKey: "", clock: () => now,
    bodianResponse: { status: 429, headers: { "Retry-After": "7200" }, body: {} } });
  await assert.rejects(host.handlers.musicUrl(song()));
  const breaker = host.sessions.getSession().breaker.inspect("bodian");
  assert.equal(breaker.openUntil - now, 7_200_000);
  await assert.rejects(host.handlers.musicUrl(song("tx")));
  assert.equal(host.bodianRequests.length, 1);
  assert.equal(host.sessions.getSession().breaker.inspect("chksz:account").failures, 0);
});
for (const response of [{ status: 503, body: {} }, { status: 403, body: {} },
  { status: 200, body: "invalid" }, { status: 200, body: {} }]) {
  test(`search service failure ${JSON.stringify(response)} opens the service breaker`, async () => {
    const host = loadModulePlugin({ apiKey: "", bodianResponse: response });
    await assert.rejects(host.handlers.musicUrl(song()));
    assert.equal(host.sessions.getSession().breaker.inspect("bodian").failures, 1);
  });
}
test("candidate HTTP 404 continues to another candidate without service cooldown", async () => {
  const standard = makeBodianResponse({ list: [bodianTrack({ MUSICRID: "MUSIC_1" }), bodianTrack({ MUSICRID: "MUSIC_2" })] });
  const host = loadModulePlugin({ apiKey: "", settings: { verifyDelivery: false }, bodianResponse: (url) =>
    url.searchParams.get("musicId") === "1" ? { status: 404, body: {} } : standard(url) });
  assert.equal((await host.handlers.musicUrl(song())).quality, "lossless");
  assert.equal(host.sessions.getSession().breaker.inspect("bodian").failures, 0);
});
test("network errors redact device, qimei, sign and token fields in warnings and attempts", async () => {
  const values = ["secret-device", "secret-qimei", "secret-sign", "secret-token"];
  const host = freeHost({ bodianResponse: () => { throw Error(
    `devid=${values[0]} qimei36: ${values[1]} https://bd-api.kuwo.cn/?sign=${values[2]}&token=${values[3]} {"devid":"${values[0]}"}`); } });
  await assert.rejects(host.handlers.musicUrl(song()), (error) => {
    const text = `${error.message} ${JSON.stringify(error.attempts)} ${JSON.stringify(host.logs)}`;
    for (const value of values) assert.ok(!text.includes(value), value);
    assert.match(text, /REDACTED/); return true;
  });
});
for (const [source, timeout] of [["tx", 8000], ["kg", 8000], ["wy", 12000]]) {
  test(`ChKSz ${source} request default is ${timeout}ms or remaining deadline`, async () => {
    const host = loadPlugin({ response: { status: 200, body: { url: "https://cdn.example.test/primary.mp3" } } });
    await host.handlers.musicUrl(song(source));
    assert.equal(host.requests[0].options.timeout, timeout);
  });
}
