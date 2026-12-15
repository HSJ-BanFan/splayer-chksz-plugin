import { md5 } from "./md5.js";
import { pluginError, isTerminalError, isHostCancellationError,
  isHostRequestTimeoutError, isRequestTimeoutError } from "../../core/errors.js";
import { trackMatcher, parseDurationSeconds, CROSS_PLATFORM_MAX_CANDIDATES } from "../../core/matcher.js";
import { isRecord, textOrEmpty, parseLooseJson, getHeader, readCache,
  CACHE_LIMIT, CACHE_TTL, UNAVAILABLE_TTL, URL_EXPIRY_MARGIN,
  createRedactor, parseRetryAfterSeconds } from "../../core/utils.js";
import { requestWithTimeout, spendBudget } from "../../core/http.js";

export const bodianRedactionRules = [
  { pattern: /(["']?\b(?:devid|qimei36|sign|token)["']?\s*[:=]\s*["']?)[^&;\s"',}]+/gi, replacement: "$1[REDACTED]" },
];
const AUDIO_PATH = "/api/play/music/v2/audioUrl";
const UNLOCK_URL = "https://bd-api.kuwo.cn/api/service/advert/watch?uid=-1&token=&timestamp=1724306124436&sign=15a676d66285117ad714e8c8371691da";
const SEARCH_URL = "https://search.kuwo.cn/r.s?correct=1&vipver=1&stype=comprehensive&encoding=utf8&rformat=json&mobi=1&show_copyright_off=1&searchapi=6&all=";

export const bodianAudioUrl = (rid, br, timestamp) => {
  const query = `br=${br}&musicId=${rid}&timestamp=${timestamp}`;
  const sorted = query.replace(/[^a-zA-Z0-9]/g, "").split("").sort().join("");
  return `https://bd-api.kuwo.cn${AUDIO_PATH}?${query}&sign=${md5(`kuwotest${sorted}${AUDIO_PATH}`)}`;
};
const generateDeviceId = () => String(Math.floor(Math.random() * 90_000_000_000) + 10_000_000_000);
const decodeEntities = (value) => textOrEmpty(value).replace(
  /&(?:amp|lt|gt|quot|#39|apos|nbsp);/g,
  (entity) => ({ "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"',
    "&#39;": "'", "&apos;": "'", "&nbsp;": " " })[entity]);

export function createBodianProvider(runtime, sessions, { probe }) {
  const redact = createRedactor(bodianRedactionRules);
  const classifyError = (error) => {
    if (isTerminalError(error)) return "terminal";
    const code = String(error?.code ?? "");
    if (["BODIAN_UNLOCK_FAILED", "BODIAN_NETWORK_ERROR", "BODIAN_INVALID_RESPONSE",
      "BODIAN_HTTP_ERROR", "CHKSZ_REQUEST_TIMEOUT"].includes(code)) return "service";
    const status = Number(/^BODIAN_HTTP_(\d+)$/.exec(code)?.[1] ?? 0);
    return status === 429 || status >= 500 || (status >= 400 && status !== 404)
      ? "service" : "candidate";
  };
  const clock = (ctx) => ctx.state.clock();
  const assertActive = (ctx) => {
    sessions.assertCurrentSession(ctx.state);
    if (ctx.owner.expired || clock(ctx) >= ctx.deadline)
      throw pluginError("CHKSZ_RESOLUTION_TIMEOUT", "SPlayer 播放地址解析已达到时间上限。");
    if (clock(ctx) >= ctx.stageDeadline)
      throw pluginError("BODIAN_BUDGET_EXHAUSTED", "波点免费源兜底已达到时间上限。");
  };
  const cached = (ctx, key) => {
    assertActive(ctx);
    if (!ctx.state.config.smartCache) return undefined;
    const entry = ctx.bodian.responses.get(key);
    if (!entry) return undefined;
    if (entry.until <= clock(ctx)) { ctx.bodian.responses.delete(key); return undefined; }
    return entry.value;
  };
  const cache = (ctx, key, value, ttl = CACHE_TTL) => {
    assertActive(ctx);
    if (!ctx.state.config.smartCache || ttl <= 0) return;
    const map = ctx.bodian.responses;
    map.delete(key);
    while (map.size >= CACHE_LIMIT) map.delete(map.keys().next().value);
    map.set(key, { value, until: clock(ctx) + ttl });
  };
  const timeoutFor = (ctx, step) => Math.max(1, Math.min(step, ctx.stageDeadline - clock(ctx), ctx.deadline - clock(ctx)));
  const timeoutCode = (ctx, step) => ctx.deadline - clock(ctx) <= Math.min(step, ctx.stageDeadline - clock(ctx))
    ? "CHKSZ_RESOLUTION_TIMEOUT" : ctx.stageDeadline - clock(ctx) <= step
      ? "BODIAN_BUDGET_EXHAUSTED" : "CHKSZ_REQUEST_TIMEOUT";
  const headers = (ctx) => ({ "user-agent": "Dart/2.19 (dart:io)", plat: "ar",
    channel: "aliopen", devid: ctx.bodian.deviceId, ver: "3.9.0" });
  const request = async (url, options, ctx, step) => {
    assertActive(ctx);
    spendBudget(ctx.budget, () => clock(ctx));
    spendBudget(ctx.globalBudget, () => clock(ctx));
    let response;
    try {
      response = await requestWithTimeout(runtime, url, { ...options, responseType: "json",
        timeout: timeoutFor(ctx, step) }, timeoutCode(ctx, step));
    } catch (error) {
      assertActive(ctx);
      if (isTerminalError(error))
        throw pluginError(error.code || "PLUGIN_CANCELLED", redact(error.message));
      if (error?.code === "BODIAN_BUDGET_EXHAUSTED") throw error;
      throw pluginError(isHostRequestTimeoutError(error) || isRequestTimeoutError(error)
        ? "CHKSZ_REQUEST_TIMEOUT" : "BODIAN_NETWORK_ERROR",
      `波点请求失败：${redact(error?.message ?? error)}`);
    }
    assertActive(ctx);
    const status = Number(response?.status) || 0;
    if (status < 200 || status >= 300)
      throw pluginError(`BODIAN_HTTP_${status || "ERROR"}`, `波点请求失败（HTTP ${status}）。`,
        { status, retryAfterSeconds: parseRetryAfterSeconds(getHeader(response?.headers, "retry-after")) });
    const body = parseLooseJson(response?.body);
    if (!isRecord(body))
      throw pluginError("BODIAN_INVALID_RESPONSE", "波点返回的不是有效 JSON 对象。");
    return body;
  };
  const waitForUnlock = async (pending, ctx) => {
    assertActive(ctx);
    let timer;
    try {
      await Promise.race([pending, new Promise((_, reject) => {
        timer = setTimeout(() => reject(pluginError(timeoutCode(ctx, 3_000),
          "等待波点解锁已达到时间上限。")), timeoutFor(ctx, 3_000));
      })]);
      assertActive(ctx);
    } finally { if (timer !== undefined) clearTimeout(timer); }
  };
  const ensureUnlocked = async (ctx) => {
    assertActive(ctx);
    const bodian = ctx.bodian;
    if (bodian.unlockUntil > clock(ctx)) return;
    const initiated = !bodian.unlockPending;
    const pending = bodian.unlockPending ?? (() => {
      const next = (async () => {
        let body;
        try {
          body = await request(UNLOCK_URL, { method: "POST", headers: { ...headers(ctx),
            qimei36: "1e9970cbcdc20a031dee9f37100017e1840e",
            "content-type": "application/json; charset=utf-8" },
          body: JSON.stringify({ type: 5, subType: 5, musicId: 0, adToken: "" }) }, ctx, 3_000);
        } catch (error) {
          if (isTerminalError(error) || error?.code === "BODIAN_BUDGET_EXHAUSTED") throw error;
          throw pluginError("BODIAN_UNLOCK_FAILED", `波点解锁失败：${redact(error.message)}`,
            { retryAfterSeconds: error.retryAfterSeconds });
        }
        if (body.code !== 200) throw pluginError("BODIAN_UNLOCK_FAILED", "波点未成功解锁会话。");
        const expireTime = Math.max(120, Math.min(1800, Number(body?.data?.expireTime) || 1800));
        assertActive(ctx);
        bodian.unlockUntil = clock(ctx) + expireTime * 1000 - 60_000;
      })().finally(() => { if (bodian.unlockPending === next) bodian.unlockPending = null; });
      bodian.unlockPending = next;
      return next;
    })();
    try { await waitForUnlock(pending, ctx); }
    catch (error) {
      assertActive(ctx);
      if (!initiated && bodian.unlockPending !== pending && (isHostCancellationError(error)
        || error?.code === "CHKSZ_RESOLUTION_TIMEOUT" || error?.code === "BODIAN_BUDGET_EXHAUSTED"))
        return ensureUnlocked(ctx);
      throw error;
    }
  };
  const searchCandidates = async (track, ctx) => {
    const keyword = trackMatcher.keyword(track);
    const key = `bodian:search:v1:${keyword}`;
    let candidates = cached(ctx, key);
    if (candidates === undefined) {
      const body = await request(`${SEARCH_URL}${encodeURIComponent(keyword)}`, { method: "GET" }, ctx, 3_500);
      const page = Array.isArray(body.content) && body.content.find((item) => Array.isArray(item?.musicpage?.abslist));
      if (!page) throw pluginError("BODIAN_INVALID_RESPONSE", "波点返回的歌曲列表结构无效。");
      candidates = page.musicpage.abslist.filter(isRecord).map((item) => ({
        rid: String(item.MUSICRID ?? "").replace(/^MUSIC_/, ""),
        name: decodeEntities(item.SONGNAME), singer: decodeEntities(item.ARTIST),
        interval: Number(item.DURATION) || undefined,
      })).filter((item) => /^\d+$/.test(item.rid) && item.name);
      cache(ctx, key, candidates, candidates.length ? CACHE_TTL : UNAVAILABLE_TTL);
    }
    const hasDuration = parseDurationSeconds(track.interval) > 0;
    return candidates.map((candidate) => ({ candidate, score: trackMatcher.score(track, candidate,
      { requireDuration: hasDuration, requireDurationForRelaxed: hasDuration }) }))
      .filter(({ score }) => score > 0).sort((a, b) => b.score - a.score)
      .slice(0, ctx.state.config.economyMode ? 1 : CROSS_PLATFORM_MAX_CANDIDATES)
      .map(({ candidate }) => candidate);
  };
  const resolveCandidate = async (candidate, tier, ctx) => {
    const key = `bodian:url:v1:${candidate.rid}:${tier.br}`;
    const hit = cached(ctx, key);
    if (hit) return { ...hit };
    await ensureUnlocked(ctx);
    const usedUnlockUntil = ctx.bodian.unlockUntil;
    const fetchAudio = () => request(bodianAudioUrl(candidate.rid, tier.br, clock(ctx)),
      { method: "GET", headers: { ...headers(ctx), "X-Forwarded-For": "1.0.1.114" } }, ctx, 3_500);
    let body = await fetchAudio();
    if (body.code === 20018) {
      if (!ctx.unlockRetried) {
        ctx.unlockRetried = true;
        if (ctx.bodian.unlockUntil === usedUnlockUntil) ctx.bodian.unlockUntil = 0;
        await ensureUnlocked(ctx);
        body = await fetchAudio();
      }
      if (body.code === 20018) throw pluginError("BODIAN_UNLOCK_FAILED", "波点重试解锁后仍拒绝播放。");
    }
    if (body.code !== 200)
      throw pluginError("BODIAN_NO_URL", "波点没有返回候选播放地址。");
    const data = body.data;
    const validUrl = (value, httpsOnly = false) => {
      const text = textOrEmpty(value);
      if (!(httpsOnly ? /^https:\/\//i : /^https?:\/\//i).test(text)) return "";
      try { return new URL(text).hostname ? text : ""; } catch { return ""; }
    };
    const url = validUrl(data?.audioHttpsUrl, true) || validUrl(data?.audioUrl);
    if (!url) throw pluginError("BODIAN_NO_URL", "波点候选没有有效的播放直链。");
    if (ctx.state.config.verifyDelivery) {
      assertActive(ctx);
      if (readCache(ctx.state.probes, url) === undefined) spendBudget(ctx.budget, () => clock(ctx));
      const unusable = await probe.probeDelivery(url, ctx.state, Math.min(ctx.stageDeadline, ctx.deadline),
        { strict: true, globalBudget: ctx.globalBudget });
      assertActive(ctx);
      if (unusable) throw pluginError("BODIAN_DELIVERY_UNUSABLE", unusable);
    }
    const format = textOrEmpty(data?.format).toLowerCase();
    const bitrate = Number(data?.bitrate);
    const hasQuality = format || (data?.bitrate !== undefined && data?.bitrate !== null && data?.bitrate !== "");
    const quality = format === "flac" || bitrate >= 1000 ? "lossless"
      : hasQuality ? "hq" : tier.quality;
    const resolution = { url, quality };
    const expire = Number(data?.expire ?? body.expire);
    if (Number.isFinite(expire) && expire > 0) {
      const until = expire < 1_000_000_000_000 ? expire * 1000 : expire;
      if (until > clock(ctx)) resolution.expire = until;
    }
    cache(ctx, key, resolution, resolution.expire
      ? Math.min(CACHE_TTL, resolution.expire - URL_EXPIRY_MARGIN - clock(ctx)) : CACHE_TTL);
    return { ...resolution };
  };
  const resolveUrl = async (task, context) => {
    if (!task.track?.name) return null;
    const { state, deadline, globalBudget } = context;
    const stageDeadline = Math.min(deadline, state.clock() + 5_000);
    const ctx = { state, deadline, globalBudget, owner: context, stageDeadline,
      bodian: state.providers.bodian, unlockRetried: false,
      budget: { remaining: state.config.economyMode ? 4 : 6, deadline: stageDeadline, code: "BODIAN_BUDGET_EXHAUSTED" } };
    context.private.set("bodian", ctx);
    assertActive(ctx);
    const tiers = ["hi-res", "lossless"].includes(task.quality)
      ? [{ br: "2000kflac", quality: "lossless" }, { br: "320kmp3", quality: "hq" }]
      : [{ br: "320kmp3", quality: "hq" }];
    let lastError;
    for (const candidate of await searchCandidates(task.track, ctx)) {
      for (const tier of tiers) {
        try {
          const resolution = await resolveCandidate(candidate, tier, ctx);
          runtime.log.info(`《${task.track.name || task.id}》已由波点兜底解析（来源 ${task.source}，rid ${candidate.rid}），交付音质 ${resolution.quality}。`);
          return resolution;
        } catch (error) {
          if (classifyError(error) !== "candidate" || error?.code === "BODIAN_BUDGET_EXHAUSTED") throw error;
          lastError = error;
          runtime.log.warn(`波点候选（${candidate.rid}）不可用：${redact(error?.message ?? error)}`);
        }
      }
    }
    if (lastError) throw lastError;
    return null;
  };
  return { id: "bodian", name: "波点", tier: "thirdParty", stages: ["same"],
    supportedSources: ["wy", "tx", "kg"], redactionRules: bodianRedactionRules,
    createState: () => ({ deviceId: generateDeviceId(), unlockUntil: 0, unlockPending: null, responses: new Map() }),
    checkAvailability: () => ({ ok: true }), classifyError, capabilities: { resolveUrl } };
}
