import {
  pluginError,
  isHostCancellationError,
  isHostRequestTimeoutError,
  isRequestTimeoutError,
} from "../../core/errors.js";
import {
  SEARCH_KEYWORD_MAX_LENGTH,
  CROSS_PLATFORM_MAX_CANDIDATES,
  splitArtists,
  trackMatcher,
} from "../../core/matcher.js";
import {
  isRecord,
  textOrEmpty,
  getHeader,
  parseLooseJson,
  readCache,
  writeCache,
  CACHE_TTL,
  URL_EXPIRY_MARGIN,
  redactSensitiveData,
  parseRetryAfterSeconds,
} from "../../core/utils.js";
import {
  requestWithTimeout as timedRequest,
  spendBudget,
} from "../../core/http.js";
import { isTerminalError } from "../../core/errors.js";
export const jianbinRedactionRules = [
  { pattern: /(mk_visit=)[^;\s]+/gi, replacement: "$1[REDACTED]" },
];
export function createJianbinProvider(runtime, sessions, { probe }) {
  const { assertCurrentSession } = sessions;
  const requestWithTimeout = (url, options, code) =>
    timedRequest(runtime, url, options, code);
  const { probeDelivery } = probe;
  const isFallbackTermination = isTerminalError;
  const logFallbackCandidateFailure = (provider, id, error) =>
    runtime.log.warn(
      `${provider.name}候选（${id}）不可用：${redactSensitiveData(error?.message ?? error)}`,
    );
  const JIANBIN_BASE_URL = "https://www.jbsou.cn/";

  const JIANBIN_CHANNEL_KEY = "jianbin";

  const JIANBIN_CACHE_VERSION = "jianbin:v1";

  const JIANBIN_USER_AGENT =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

  const JIANBIN_REQUEST_BUDGET = 6;

  const JIANBIN_SAME_TYPE_DEADLINE = 4_000;

  const JIANBIN_CROSS_TYPE_DEADLINE = 6_000;

  const JIANBIN_BOOTSTRAP_TIMEOUT = 4_000;

  const JIANBIN_SEARCH_TIMEOUT = 5_000;

  const JIANBIN_SIGN_TTL_SECONDS = 1_700;

  const JIANBIN_EXPIRY_MARGIN = 60_000;

  const JIANBIN_COOKIE_TTL = 11 * 60 * 60_000 + 55 * 60_000;

  const JIANBIN_COOKIE_PATTERN =
    /document\.cookie\s*=\s*["']mk_visit=([A-Za-z0-9_-]+);/;

  const JIANBIN_BOOTSTRAP_FAILED_ERROR = "JIANBIN_BOOTSTRAP_FAILED";

  const JIANBIN_FORBIDDEN_ERROR = "JIANBIN_FORBIDDEN";

  const JIANBIN_NETWORK_ERROR = "JIANBIN_NETWORK_ERROR";

  const JIANBIN_INVALID_RESPONSE_ERROR = "JIANBIN_INVALID_RESPONSE";

  const JIANBIN_INVALID_CANDIDATE_ERROR = "JIANBIN_INVALID_CANDIDATE";

  const JIANBIN_DELIVERY_UNUSABLE_ERROR = "JIANBIN_DELIVERY_UNUSABLE";

  const JIANBIN_BUDGET_EXHAUSTED_ERROR = "JIANBIN_BUDGET_EXHAUSTED";

  const JIANBIN_NOT_FOUND_ERROR = "JIANBIN_NOT_FOUND";

  const JIANBIN_API_TYPES = {
    netease: "wy",
    qq: "qq",
    kugou: "kg",
    kuwo: "kw",
  };

  const JIANBIN_POLICIES = {
    wy: {
      name: "煎饼·网易云",
      searchType: "netease",
      idPattern: /^\d+$/,
      crossTypes: ["kuwo", "qq", "kugou"],
    },
    tx: {
      name: "煎饼·QQ 音乐",
      searchType: "qq",
      idPattern: /^[A-Za-z0-9]{8,20}$/,
      crossTypes: ["kuwo", "netease", "kugou"],
    },
    kg: {
      name: "煎饼·酷狗",
      searchType: "kugou",
      idPattern: /^[0-9A-Fa-f]{32}$/,
      crossTypes: ["kuwo", "netease", "qq"],
    },
  };

  const createJianbinState = () => ({
    cookie: null,
    cookiePending: null,
    responses: new Map(),
  });

  const jianbinState = (state) =>
    (state.providers[JIANBIN_CHANNEL_KEY] ??= createJianbinState());

  const jianbinCacheId = (searchType, songid) =>
    `${JIANBIN_CACHE_VERSION}:${searchType}:${songid}`;

  const readJianbinCached = (state, searchType, songid) =>
    state.config.smartCache
      ? readCache(
          state.providers.jianbin.responses,
          jianbinCacheId(searchType, songid),
        )
      : undefined;

  const writeJianbinCached = (state, searchType, songid, resolution) => {
    if (!state.config.smartCache) return;
    writeCache(
      state.providers.jianbin.responses,
      jianbinCacheId(searchType, songid),
      resolution,
      Math.min(resolution.expire - URL_EXPIRY_MARGIN, Date.now() + CACHE_TTL),
    );
  };

  const isJianbinBudgetError = (error) =>
    error?.code === JIANBIN_BUDGET_EXHAUSTED_ERROR;

  const isJianbinForbidden = (error) =>
    error?.code === "JIANBIN_HTTP_403" || Number(error?.status) === 403;

  const isJianbinServiceError = (error) => {
    const code = String(error?.code ?? "");
    if (
      code === JIANBIN_BOOTSTRAP_FAILED_ERROR ||
      code === JIANBIN_FORBIDDEN_ERROR ||
      code === JIANBIN_NETWORK_ERROR ||
      code === JIANBIN_INVALID_RESPONSE_ERROR
    ) {
      return true;
    }
    const status = Number(
      /^JIANBIN_HTTP_(\d+)$/.exec(code)?.[1] ?? error?.status ?? 0,
    );
    return status === 429 || status >= 500;
  };

  const spendJianbin = (ctx) => {
    if (Date.now() >= ctx.deadline) {
      throw pluginError(
        "CHKSZ_RESOLUTION_TIMEOUT",
        "SPlayer 播放地址解析已达到时间上限。",
      );
    }
    if (
      ctx.budget.remaining <= 0 ||
      Date.now() >= ctx.budget.deadline ||
      Date.now() >= ctx.stageDeadline
    ) {
      throw pluginError(
        JIANBIN_BUDGET_EXHAUSTED_ERROR,
        "煎饼免费源兜底已达到请求或时间上限。",
      );
    }
    ctx.budget.remaining -= 1;
    spendBudget(ctx.globalBudget);
  };

  const jianbinTimeout = (stepTimeout, ctx) => {
    const remaining = Math.min(
      ctx.stageDeadline - Date.now(),
      ctx.deadline - Date.now(),
      ctx.budget.deadline - Date.now(),
    );
    return Math.max(1, Math.min(stepTimeout, remaining));
  };

  const throwJianbinFailure = (code, error, timeout) => {
    if (isHostCancellationError(error)) {
      const hostCode =
        typeof error?.code === "string" && error.code
          ? error.code
          : "PLUGIN_CANCELLED";
      throw pluginError(
        hostCode,
        redactSensitiveData(error?.message ?? "SPlayer 已取消请求。"),
      );
    }
    if (isTerminalError(error)) throw error;
    if (isHostRequestTimeoutError(error) || isRequestTimeoutError(error)) {
      throw pluginError(code, `煎饼请求超时（${timeout} 毫秒）。`);
    }
    throw pluginError(
      code,
      `煎饼请求失败：${redactSensitiveData(error?.message ?? error)}`,
    );
  };

  const jianbinHttpError = (response, { bootstrap = false } = {}) => {
    const status = Number(response?.status) || 0;
    const error = pluginError(
      bootstrap
        ? JIANBIN_BOOTSTRAP_FAILED_ERROR
        : `JIANBIN_HTTP_${status || "ERROR"}`,
      bootstrap
        ? `煎饼首页返回 HTTP ${status}，无法获取 mk_visit。`
        : `煎饼请求失败（HTTP ${status}）。`,
    );
    error.status = status;
    const seconds = parseRetryAfterSeconds(
      getHeader(response?.headers, "retry-after"),
    );
    if (seconds > 0) error.retryAfterSeconds = seconds;
    return error;
  };

  const waitForJianbinCookie = async (pending, ctx) => {
    const timeout = jianbinTimeout(JIANBIN_BOOTSTRAP_TIMEOUT, ctx);
    let timer;
    try {
      return await Promise.race([
        pending,
        new Promise((_, reject) => {
          timer = setTimeout(() => {
            reject(
              Date.now() >= ctx.deadline
                ? pluginError(
                    "CHKSZ_RESOLUTION_TIMEOUT",
                    "SPlayer 播放地址解析已达到时间上限。",
                  )
                : pluginError(
                    JIANBIN_BUDGET_EXHAUSTED_ERROR,
                    "煎饼免费源兜底已达到请求或时间上限。",
                  ),
            );
          }, timeout);
        }),
      ]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  };

  const bootstrapJianbinCookie = async (state, ctx) => {
    assertCurrentSession(state);
    const jianbin = jianbinState(state);
    if (jianbin.cookie && jianbin.cookie.until > Date.now()) {
      return jianbin.cookie.value;
    }
    // 每个等待者独立计费和限时；共享网络操作不持有任何播放调用的 ctx。
    spendJianbin(ctx);
    const initiated = !jianbin.cookiePending;
    if (initiated) {
      const pending = (async () => {
        assertCurrentSession(state);
        let response;
        try {
          response = await requestWithTimeout(JIANBIN_BASE_URL, {
            method: "GET",
            headers: {
              Referer: JIANBIN_BASE_URL,
              "User-Agent": JIANBIN_USER_AGENT,
            },
            responseType: "text",
            timeout: JIANBIN_BOOTSTRAP_TIMEOUT,
          });
        } catch (error) {
          throwJianbinFailure(
            JIANBIN_BOOTSTRAP_FAILED_ERROR,
            error,
            JIANBIN_BOOTSTRAP_TIMEOUT,
          );
        }
        assertCurrentSession(state);
        const status = Number(response?.status) || 0;
        if (status < 200 || status >= 300)
          throw jianbinHttpError(response, { bootstrap: true });
        const text = typeof response?.body === "string" ? response.body : "";
        const match = JIANBIN_COOKIE_PATTERN.exec(text);
        if (!match) {
          throw pluginError(
            JIANBIN_BOOTSTRAP_FAILED_ERROR,
            "煎饼首页没有返回 mk_visit Cookie。",
          );
        }
        jianbin.cookie = {
          value: match[1],
          until: Date.now() + JIANBIN_COOKIE_TTL,
        };
        return match[1];
      })().finally(() => {
        if (jianbin.cookiePending === pending) jianbin.cookiePending = null;
      });
      jianbin.cookiePending = pending;
    }
    try {
      const cookie = await waitForJianbinCookie(jianbin.cookiePending, ctx);
      assertCurrentSession(state);
      return cookie;
    } catch (error) {
      // 宿主若取消了发起者的 GET，其他调用可用自己的剩余预算重新共享一次取 Cookie。
      if (!initiated && isHostCancellationError(error))
        return bootstrapJianbinCookie(state, ctx);
      throw error;
    }
  };

  const jianbinResponseBody = (response) => {
    const status = Number(response?.status) || 0;
    if (status < 200 || status >= 300) {
      throw jianbinHttpError(response);
    }
    const body = parseLooseJson(response?.body);
    if (!isRecord(body)) {
      throw pluginError(
        JIANBIN_INVALID_RESPONSE_ERROR,
        "煎饼返回的不是有效 JSON 对象。",
      );
    }
    const code = Number(body.code);
    if (code === 403) {
      const error = pluginError("JIANBIN_HTTP_403", "煎饼拒绝访问（403）。");
      error.status = 403;
      throw error;
    }
    // 搜索没有命中时站点返回 HTTP 200 + code 404（data 为空字符串），这不是服务故障。
    if (code === 404) {
      throw pluginError(JIANBIN_NOT_FOUND_ERROR, "煎饼没有找到相关信息。");
    }
    if (code !== 200) {
      throw pluginError(
        JIANBIN_INVALID_RESPONSE_ERROR,
        `煎饼返回错误码 ${Number.isFinite(code) ? code : "invalid"}。`,
      );
    }
    return body;
  };

  const jianbinRequest = async (body, state, ctx, kind) => {
    assertCurrentSession(state);
    const cookie = await bootstrapJianbinCookie(state, ctx);
    assertCurrentSession(state);
    spendJianbin(ctx);
    const stepTimeout =
      kind === "bootstrap" ? JIANBIN_BOOTSTRAP_TIMEOUT : JIANBIN_SEARCH_TIMEOUT;
    const timeout = jianbinTimeout(stepTimeout, ctx);
    let response;
    try {
      response = await requestWithTimeout(JIANBIN_BASE_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
          Referer: JIANBIN_BASE_URL,
          "User-Agent": JIANBIN_USER_AGENT,
          // 站点仅对 XHR 形态的 POST 返回 JSON；缺少该头时返回 200 HTML。
          "X-Requested-With": "XMLHttpRequest",
          Cookie: `mk_visit=${cookie}`,
        },
        body,
        responseType: "json",
        timeout,
      });
    } catch (error) {
      throwJianbinFailure(JIANBIN_NETWORK_ERROR, error, timeout);
    }
    assertCurrentSession(state);
    try {
      return jianbinResponseBody(response);
    } catch (error) {
      if (isJianbinForbidden(error)) error.jianbinCookie = cookie;
      throw error;
    }
  };

  const jianbinCandidates = (body) => {
    const list = body?.data;
    if (!Array.isArray(list)) {
      throw pluginError(
        JIANBIN_INVALID_RESPONSE_ERROR,
        "煎饼返回的歌曲列表结构无效。",
      );
    }
    return list
      .filter(isRecord)
      .map((item) => ({
        name: textOrEmpty(item.name),
        singer: textOrEmpty(item.artist),
        songid:
          typeof item.songid === "string"
            ? textOrEmpty(item.songid)
            : typeof item.songid === "number" && Number.isFinite(item.songid)
              ? String(item.songid)
              : "",
        url: textOrEmpty(item.url),
      }))
      .filter((item) => item.name && item.songid && item.url);
  };

  const jianbinSearchByType = async (type, filter, input, state, ctx) => {
    const body = `input=${encodeURIComponent(input)}&filter=${filter}&type=${type}&page=1`;
    try {
      return jianbinCandidates(
        await jianbinRequest(body, state, ctx, "search"),
      );
    } catch (error) {
      if (error?.code === JIANBIN_NOT_FOUND_ERROR) {
        runtime.log.debug(`煎饼搜索无结果：${type} ${filter} ${input}`);
        return [];
      }
      if (!isJianbinForbidden(error)) throw error;
      if (ctx.forbiddenRetried) {
        throw pluginError(
          JIANBIN_FORBIDDEN_ERROR,
          "煎饼拒绝访问（HTTP 403），刷新 mk_visit 一次后仍被拒绝。",
        );
      }
      ctx.forbiddenRetried = true;
      const jianbin = jianbinState(state);
      if (jianbin.cookie?.value === error.jianbinCookie) jianbin.cookie = null;
      try {
        return jianbinCandidates(
          await jianbinRequest(body, state, ctx, "search"),
        );
      } catch (retryError) {
        if (!isJianbinForbidden(retryError)) throw retryError;
        throw pluginError(
          JIANBIN_FORBIDDEN_ERROR,
          "煎饼拒绝访问（HTTP 403），刷新 mk_visit 一次后仍被拒绝。",
        );
      }
    }
  };

  const jianbinLookupById = async (searchType, id, state, ctx) => {
    const candidates = await jianbinSearchByType(
      searchType,
      "id",
      id,
      state,
      ctx,
    );
    // 不存在的 ID 会回显成 name/artist 为空的占位条目，不能当作命中。
    const hits = candidates.filter(
      (candidate) => candidate.songid === id && candidate.name,
    );
    if (!hits.length) {
      runtime.log.warn(`煎饼 ID 直查没有返回 ${id} 对应的歌曲。`);
    }
    return hits;
  };

  const jianbinResolveCandidate = (candidate, apiType) => {
    const raw = textOrEmpty(candidate?.url);
    let url;
    try {
      // 站点返回的 url 字段是相对地址（api.php?...），这里统一拼成绝对地址。
      url = new URL(raw, JIANBIN_BASE_URL);
    } catch {
      throw pluginError(
        JIANBIN_INVALID_CANDIDATE_ERROR,
        "煎饼返回的播放地址不是有效 URL。",
      );
    }
    const params = url.searchParams;
    const t = Number(params.get("t"));
    const valid =
      url.protocol === "https:" &&
      url.host === "www.jbsou.cn" &&
      url.pathname === "/api.php" &&
      params.get("get") === "url" &&
      params.get("type") === JIANBIN_API_TYPES[apiType] &&
      params.get("id") === candidate.songid &&
      Boolean(params.get("sign")) &&
      Number.isInteger(t) &&
      t > 0;
    if (!valid) {
      throw pluginError(
        JIANBIN_INVALID_CANDIDATE_ERROR,
        `煎饼返回的播放地址不符合预期（${redactSensitiveData(raw)}）。`,
      );
    }
    return {
      url: url.toString(),
      expire: (t + JIANBIN_SIGN_TTL_SECONDS) * 1000 - JIANBIN_EXPIRY_MARGIN,
      quality: "hq",
    };
  };

  const jianbinMatchesTrack = async (searchType, track, state, ctx) => {
    const title = textOrEmpty(track.name).slice(0, SEARCH_KEYWORD_MAX_LENGTH);
    if (!title || !splitArtists(track.singer).length) return [];
    const candidates = await jianbinSearchByType(
      searchType,
      "name",
      title,
      state,
      ctx,
    );
    // 煎饼候选没有时长字段，无法证明宽松版本匹配的等价性，只接受规范标题严格相等。
    return candidates.filter(
      (candidate) =>
        trackMatcher.score(track, candidate, { requireSinger: true }) === 2,
    );
  };

  const resolveJianbinCandidates = async (
    candidates,
    searchType,
    state,
    ctx,
  ) => {
    const limit = state.config.economyMode ? 1 : CROSS_PLATFORM_MAX_CANDIDATES;
    let attempted = 0;
    for (const candidate of candidates) {
      try {
        const resolution = jianbinResolveCandidate(candidate, searchType);
        if (attempted >= limit) break;
        attempted += 1;
        const cached = readJianbinCached(state, searchType, candidate.songid);
        if (cached) {
          runtime.log.debug(`煎饼复用缓存：${searchType} ${candidate.songid}`);
          return { ...cached };
        }
        if (state.config.verifyDelivery) {
          if (readCache(state.probes, resolution.url) === undefined)
            spendJianbin(ctx);
          const unusable = await probeDelivery(
            resolution.url,
            state,
            Math.min(ctx.stageDeadline, ctx.deadline),
            { strict: true },
          );
          if (unusable)
            throw pluginError(JIANBIN_DELIVERY_UNUSABLE_ERROR, unusable);
        }
        writeJianbinCached(state, searchType, candidate.songid, resolution);
        runtime.log.debug(`煎饼 ${searchType} 命中候选 ${candidate.songid}。`);
        return resolution;
      } catch (error) {
        if (
          isFallbackTermination(error) ||
          isJianbinBudgetError(error) ||
          isJianbinServiceError(error)
        ) {
          throw error;
        }
        logFallbackCandidateFailure(jianbinProvider, candidate.songid, error);
      }
    }
    return null;
  };

  const resolveJianbinSameType = async (policy, track, id, state, ctx) => {
    ctx.stageDeadline = Math.min(
      ctx.deadline,
      Date.now() + JIANBIN_SAME_TYPE_DEADLINE,
    );
    const { searchType } = policy;
    if (policy.idPattern.test(String(id))) {
      const cached = readJianbinCached(state, searchType, String(id));
      if (cached) {
        runtime.log.debug(`煎饼复用缓存：${searchType} ${id}`);
        return { ...cached };
      }
      return resolveJianbinCandidates(
        await jianbinLookupById(searchType, String(id), state, ctx),
        searchType,
        state,
        ctx,
      );
    }
    // ID 不兼容时按歌名搜索，仍须验证标题、版本和歌手。
    return resolveJianbinCandidates(
      await jianbinMatchesTrack(searchType, track, state, ctx),
      searchType,
      state,
      ctx,
    );
  };

  const resolveJianbinCrossType = async (policy, track, state, ctx) => {
    ctx.stageDeadline = Math.min(
      ctx.deadline,
      Date.now() + JIANBIN_CROSS_TYPE_DEADLINE,
    );
    for (const searchType of policy.crossTypes) {
      const result = await resolveJianbinCandidates(
        await jianbinMatchesTrack(searchType, track, state, ctx),
        searchType,
        state,
        ctx,
      );
      if (result) return result;
    }
    return null;
  };

  const jianbinProvider = {
    id: JIANBIN_CHANNEL_KEY,
    name: "煎饼",
    tier: "thirdParty",
    stages: ["same", "cross"],
    supportedSources: Object.keys(JIANBIN_POLICIES),
    createState: createJianbinState,
    redactionRules: jianbinRedactionRules,
    checkAvailability: () => ({ ok: true }),
    classifyError: (error) =>
      isTerminalError(error)
        ? "terminal"
        : isJianbinServiceError(error)
          ? "service"
          : "candidate",
    capabilities: {
      async resolveUrl(task, context) {
        const { state } = context;
        // This call's budget and forbidden retry are private to this provider, shared across its stages.
        const ctx = context.private.get(JIANBIN_CHANNEL_KEY) ?? {
          state,
          deadline: context.deadline,
          stageDeadline: context.deadline,
          globalBudget: context.globalBudget,
          budget: {
            remaining: state.config.economyMode ? 3 : JIANBIN_REQUEST_BUDGET,
            deadline: context.deadline,
          },
          forbiddenRetried: false,
        };
        context.private.set(JIANBIN_CHANNEL_KEY, ctx);
        const policy = JIANBIN_POLICIES[task.source];
        const result =
          task.stage === "same"
            ? await resolveJianbinSameType(
                policy,
                task.track,
                task.id,
                state,
                ctx,
              )
            : await resolveJianbinCrossType(policy, task.track, state, ctx);
        if (result)
          runtime.log.info(
            `《${task.track.name || task.id}》已由煎饼免费源解析（来源 ${task.source}），交付音质 ${result.quality}。`,
          );
        return result;
      },
    },
  };
  return jianbinProvider;
}
