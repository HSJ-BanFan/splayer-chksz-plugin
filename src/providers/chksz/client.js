import {
  pluginError,
  isHostCancellationError,
  isResolutionTimeoutError,
  isHostRequestTimeoutError,
  isRequestTimeoutError,
} from "../../core/errors.js";
import {
  API_BASE_URL,
  DEFAULT_REQUEST_TIMEOUT,
  UPSTREAM_DEGRADED_REQUEST_TIMEOUT,
  CROSS_PLATFORM_LIMIT_ERROR,
  RATE_LIMIT_ERROR,
  NETWORK_ERROR,
  SEARCH_OUTAGE_THRESHOLD,
  TRACK_UNAVAILABLE_TTL,
  DELIVERY_UNUSABLE_ERROR,
  NATIVE_QUALITY_LEVELS,
  SOURCE_POLICIES,
  getSourcePolicy,
  isCrossPlatformLimitError,
  isAccountError,
} from "./policies.js";
import { extractCandidates } from "../../core/matcher.js";
import {
  isRecord,
  textOrEmpty,
  getHeader,
  readCache,
  writeCache,
  remainingSeconds,
  CACHE_LIMIT,
  CACHE_TTL,
  UNAVAILABLE_TTL,
  URL_EXPIRY_MARGIN,
  extractTextField,
  redactSensitiveData,
  parseRetryAfterSeconds,
} from "../../core/utils.js";
import {
  requestWithTimeout as timedRequest,
  spendBudget,
} from "../../core/http.js";
import { isTerminalError } from "../../core/errors.js";
export function createChkszClient(runtime, sessions) {
  const { getSession, assertCurrentSession } = sessions;
  const assertContext = (context) => {
    const owner = context.breakerScope?.context ?? context;
    assertCurrentSession(owner.state);
    if (owner.expired || owner.state.clock() >= owner.deadline)
      throw pluginError(
        "CHKSZ_RESOLUTION_TIMEOUT",
        "SPlayer 播放地址解析已达到时间上限。",
      );
  };
  const requestWithTimeout = (url, options, code) =>
    timedRequest(runtime, url, options, code);
  const assertRateLimit = (state) => {
    const remaining = breakerRemaining(state, "chksz:account");
    if (remaining > 0) {
      throw pluginError(
        RATE_LIMIT_ERROR,
        `ChKSz 请求受限：请在 ${remaining} 秒后再试。`,
      );
    }
  };

  const breakerRemaining = (state, key) =>
    remainingSeconds(state.breaker.inspect(key).openUntil, state.clock);

  const isUpstreamUnavailableError = (error) =>
    [502, 503, 504].includes(Number(error?.status));

  const canDirectSearch = (state, source) =>
    Boolean(getSourcePolicy(source).directSearch) &&
    Boolean(state?.config.directSearchFallback);

  const coolingDownPlatform = (state, source) =>
    breakerRemaining(state, `chksz:${source}:playback`) ||
    (canDirectSearch(state, source)
      ? 0
      : breakerRemaining(state, `chksz:${source}:search`));

  const isSearchNotFoundError = (error) =>
    error?.code === "CHKSZ_HTTP_404" && !isUnavailableQualityError(error);

  const noteSearchOutcome = (state, source, keyword, error) => {
    if (!error) {
      state.providers.chksz.searchFailures.delete(source);
      return;
    }
    if (isUpstreamUnavailableError(error)) {
      return;
    }
    if (!isSearchNotFoundError(error)) return;
    const keywords =
      state.providers.chksz.searchFailures.get(source) ?? new Set();
    keywords.add(keyword);
    state.providers.chksz.searchFailures.set(source, keywords);
    if (keywords.size >= SEARCH_OUTAGE_THRESHOLD) {
      state.providers.chksz.searchFailures.delete(source);
      state.breaker.complete(
        state.breaker.acquire(`chksz:${source}:search`),
        "service",
      );
    }
  };

  const trackUnavailableKey = (source, id) => `${source}:${String(id)}`;

  const readUnavailableTrack = (state, source, id) => {
    const key = trackUnavailableKey(source, id);
    const entry = state.providers.chksz.unavailableTracks.get(key);
    if (!entry) return undefined;
    if (entry.until <= Date.now()) {
      state.providers.chksz.unavailableTracks.delete(key);
      return undefined;
    }
    return entry.error;
  };

  const rememberUnavailableTrack = (state, source, id, error) => {
    if (!state.config.smartCache) return;
    const key = trackUnavailableKey(source, id);
    state.providers.chksz.unavailableTracks.delete(key);
    while (state.providers.chksz.unavailableTracks.size >= CACHE_LIMIT) {
      state.providers.chksz.unavailableTracks.delete(
        state.providers.chksz.unavailableTracks.keys().next().value,
      );
    }
    state.providers.chksz.unavailableTracks.set(key, {
      error,
      until: Date.now() + TRACK_UNAVAILABLE_TTL,
    });
  };

  const buildApiUrl = (endpoint, params, apiKey) => {
    const url = new URL(`${API_BASE_URL}${endpoint}`);
    for (const [key, value] of Object.entries({
      ...params,
      apikey: apiKey,
    })) {
      if (value !== undefined && value !== null && value !== "") {
        url.searchParams.set(key, String(value));
      }
    }
    return url.toString();
  };

  const getBodyMessage = (body) => {
    if (!isRecord(body)) return "";
    for (const key of ["msg", "message", "error"]) {
      const value = body[key];
      if (typeof value === "string" && value.trim()) return value.trim();
      if (
        isRecord(value) &&
        typeof value.message === "string" &&
        value.message.trim()
      ) {
        return value.message.trim();
      }
    }
    return "";
  };

  const throwHttpError = (response) => {
    const status = Number(response?.status) || 0;
    const bodyMessage = redactSensitiveData(getBodyMessage(response?.body));
    const parts = [`ChKSz 请求失败（HTTP ${status}）`];
    if (bodyMessage) parts.push(bodyMessage);

    const retryAfter = getHeader(response?.headers, "retry-after");
    if (retryAfter && status === 429) {
      parts.push(`请在 ${redactSensitiveData(retryAfter)} 秒后再试`);
    }
    // 额度类错误把响应头里的剩余额度写进文案，用户一眼知道是免费还是付费额度用完。
    if (status === 402 || status === 429) {
      const free = getHeader(response?.headers, "x-quota-free-remaining");
      const paid = getHeader(response?.headers, "x-quota-paid-remaining");
      if (free !== "" || paid !== "") {
        parts.push(
          `免费额度剩余 ${redactSensitiveData(free || "?")}，付费额度剩余 ${redactSensitiveData(paid || "?")}`,
        );
      }
    }

    const code = status > 0 ? `CHKSZ_HTTP_${status}` : "CHKSZ_HTTP_ERROR";
    const error = pluginError(code, parts.join("："));
    // 结构化状态供限流/通道冷却判定，避免从文案反推。Retry-After 对 429 和 5xx 都记录。
    error.status = status;
    const retryAfterSeconds = parseRetryAfterSeconds(retryAfter);
    if (Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0) {
      error.retryAfterSeconds = retryAfterSeconds;
    }
    throw error;
  };

  const throwApiError = (body) => {
    const apiCode = Number(body?.code);
    if (!Number.isInteger(apiCode) || apiCode === 200) return;

    const bodyMessage = redactSensitiveData(getBodyMessage(body));
    const isHttpStatus = apiCode >= 400 && apiCode <= 599;
    const prefix = isHttpStatus
      ? `ChKSz 请求失败（HTTP ${apiCode}）`
      : `ChKSz 返回错误码 ${apiCode}`;
    const code = isHttpStatus
      ? `CHKSZ_HTTP_${apiCode}`
      : `CHKSZ_API_${apiCode}`;
    const error = pluginError(
      code,
      bodyMessage ? `${prefix}：${bodyMessage}` : prefix,
    );
    error.status = apiCode;
    throw error;
  };

  const isUnavailableQualityError = (error) =>
    error?.code === "CHKSZ_HTTP_404" &&
    /music url not found\s*,\s*song may be unavailable at this quality level/i.test(
      error.message || "",
    );

  const isOperationalError = (error) =>
    error?.code === NETWORK_ERROR || isRequestTimeoutError(error);

  const isProviderError = (error) =>
    /^CHKSZ_(HTTP(?:_\d{3}|_ERROR)|API_|INVALID_RESPONSE)/.test(
      String(error?.code),
    );

  const performRequestJson = async (
    endpoint,
    params,
    context,
  ) => {
    const { budget, deadline, state, globalBudget } = context;
    assertContext(context);
    let timeout = ["/api/qq_music", "/api/kugou_music"].includes(endpoint)
      ? UPSTREAM_DEGRADED_REQUEST_TIMEOUT
      : DEFAULT_REQUEST_TIMEOUT;
    let timeoutCode = "CHKSZ_REQUEST_TIMEOUT";
    const remainingResolutionTime = Number.isFinite(deadline)
      ? deadline - state.clock()
      : Infinity;
    if (remainingResolutionTime <= 0) {
      throw pluginError(
        "CHKSZ_RESOLUTION_TIMEOUT",
        "SPlayer 播放地址解析已达到时间上限。",
      );
    }

    if (budget) {
      const remainingTime = budget.deadline - state.clock();
      if (budget.remaining <= 0 || remainingTime <= 0) {
        throw pluginError(
          CROSS_PLATFORM_LIMIT_ERROR,
          "ChKSz 跨平台兜底已达到请求或时间上限。",
        );
      }
      budget.remaining -= 1;
      if (remainingTime <= timeout) timeoutCode = CROSS_PLATFORM_LIMIT_ERROR;
      timeout = Math.max(1, Math.min(timeout, remainingTime));
    }
    if (Number.isFinite(remainingResolutionTime)) {
      if (remainingResolutionTime < timeout) {
        timeoutCode = "CHKSZ_RESOLUTION_TIMEOUT";
      }
      timeout = Math.max(1, Math.min(timeout, remainingResolutionTime));
    }

    spendBudget(globalBudget, state.clock);
    const requestUrl = buildApiUrl(endpoint, params, state.apiKey);
    const requestOptions = {
      method: "GET",
      responseType: "json",
      timeout,
    };
    let response;
    try {
      response = await requestWithTimeout(
        requestUrl,
        requestOptions,
        timeoutCode,
      );
    } catch (error) {
      assertContext(context);
      if (isHostCancellationError(error)) {
        const code =
          typeof error?.code === "string" && error.code
            ? error.code
            : "PLUGIN_CANCELLED";
        throw pluginError(
          code,
          redactSensitiveData(error?.message ?? "SPlayer 已取消请求。"),
        );
      }
      if (
        isRequestTimeoutError(error) ||
        isResolutionTimeoutError(error) ||
        isCrossPlatformLimitError(error)
      ) {
        throw error;
      }
      if (isHostRequestTimeoutError(error)) {
        const hostTimeoutCode =
          timeoutCode === "CHKSZ_RESOLUTION_TIMEOUT" &&
          Number.isFinite(deadline) &&
          state.clock() >= deadline
            ? "CHKSZ_RESOLUTION_TIMEOUT"
            : timeoutCode === CROSS_PLATFORM_LIMIT_ERROR &&
                budget &&
                state.clock() >= budget.deadline
              ? CROSS_PLATFORM_LIMIT_ERROR
              : "CHKSZ_REQUEST_TIMEOUT";
        throw pluginError(
          hostTimeoutCode,
          hostTimeoutCode === "CHKSZ_RESOLUTION_TIMEOUT"
            ? "SPlayer 播放地址解析已达到时间上限。"
            : hostTimeoutCode === CROSS_PLATFORM_LIMIT_ERROR
              ? "ChKSz 跨平台兜底已达到请求或时间上限。"
              : `ChKSz 请求超过 ${timeout} 毫秒。`,
        );
      }
      throw pluginError(
        NETWORK_ERROR,
        `ChKSz 网络请求失败：${redactSensitiveData(error?.message ?? error)}`,
      );
    }

    assertContext(context);
    if (
      !response ||
      Number(response.status) < 200 ||
      Number(response.status) >= 300
    ) {
      throwHttpError(response);
    }

    if (!isRecord(response.body)) {
      throw pluginError(
        "CHKSZ_INVALID_RESPONSE",
        "ChKSz 返回的不是有效 JSON 对象。",
      );
    }

    throwApiError(response.body);
    return response.body;
  };

  const requestKey = (endpoint, params) =>
    JSON.stringify([
      endpoint,
      Object.entries(params).sort(([left], [right]) =>
        left.localeCompare(right),
      ),
    ]);

  const isTierUnavailable = (error) =>
    isUnavailableQualityError(error) || error?.code === DELIVERY_UNUSABLE_ERROR;

  const hasActionMetadata = (body, action) => {
    const fields =
      action === "musicLyric"
        ? ["lyric", "lrc", "awlyric", "yrc", "qrc", "krc"]
        : ["cover", "coverUrl", "pic", "picUrl", "albumCover"];
    const text = extractTextField(body, fields);
    return (
      Boolean(text) && (action === "musicLyric" || /^https?:\/\//i.test(text))
    );
  };

  const requestJson = async (endpoint, params, context = {}) => {
    const state = context.state ?? getSession();
    context = { ...context, state };
    assertContext(context);
    // Cache hits do not spend a request budget, but must respect the total deadline.
    if (context.budget && state.clock() >= context.budget.deadline) {
      throw pluginError(
        CROSS_PLATFORM_LIMIT_ERROR,
        "ChKSz 跨平台兜底已达到请求或时间上限。",
      );
    }
    const key = requestKey(endpoint, params);
    const cached =
      state.config.smartCache &&
      readCache(state.providers.chksz.responses, key);
    if (
      cached &&
      (cached.error ||
        !context.action ||
        hasActionMetadata(cached.body, context.action))
    ) {
      runtime.log.debug(`ChKSz 复用缓存：${endpoint}`);
      if (cached.error) throw cached.error;
      return cached.body;
    }
    let body;
    const source = Object.entries(SOURCE_POLICIES).find(
      ([, policy]) =>
        policy.playback.endpoint === endpoint ||
        policy.search.endpoint === endpoint ||
        Object.values(policy.actions).some(
          (action) => action.endpoint === endpoint,
        ),
    )?.[0];
    const channel = `chksz:${source}:${params.msg || params.keyword ? "search" : "playback"}`;
    await state.breaker.hydrate(["chksz:account", channel]);
    assertContext(context);
    let accountTicket, channelTicket;
    const acquire = (id) => {
      if (!context.breakerScope) return state.breaker.acquire(id);
      const tickets = context.breakerScope.tickets;
      if (!tickets.has(id)) {
        const ticket = state.breaker.acquire(id);
        if (ticket) {
          tickets.set(id, ticket);
          context.breakerScope.context.tickets?.add(ticket);
        }
      }
      return tickets.get(id);
    };
    try {
      // 缓存命中不算请求，因此限流闸门放在缓存之后、真正发请求之前。
      assertRateLimit(state);
      accountTicket = acquire("chksz:account");
      channelTicket = acquire(channel);
      if (!accountTicket || !channelTicket) {
        state.breaker.complete(accountTicket, "candidate");
        state.breaker.complete(channelTicket, "candidate");
        throw pluginError(
          "CHKSZ_CHANNEL_COOLDOWN",
          "ChKSz 通道冷却中或半开探测已在进行，未发起请求。",
        );
      }
      body = await performRequestJson(endpoint, params, { ...context, state });
      assertContext(context);
      if (!context.breakerScope) {
        state.breaker.complete(accountTicket, "candidate");
        state.breaker.complete(channelTicket, "candidate");
      }
    } catch (error) {
      try {
        assertContext(context);
      } catch (inactive) {
        state.breaker.complete(accountTicket, "candidate");
        state.breaker.complete(channelTicket, "candidate");
        throw inactive;
      }
      if (isAccountError(error))
        state.breaker.complete(
          accountTicket,
          "service",
          error.retryAfterSeconds,
        );
      if (isUpstreamUnavailableError(error))
        state.breaker.complete(
          channelTicket,
          "service",
          error.retryAfterSeconds,
        );
      if (!context.breakerScope || isTerminalError(error)) {
        state.breaker.complete(accountTicket, "candidate");
        state.breaker.complete(channelTicket, "candidate");
      }
      if (accountTicket?.settled)
        context.breakerScope?.tickets.delete("chksz:account");
      if (channelTicket?.settled) context.breakerScope?.tickets.delete(channel);
      if (state.config.smartCache && isUnavailableQualityError(error)) {
        writeCache(
          state.providers.chksz.responses,
          key,
          { error },
          Date.now() + UNAVAILABLE_TTL,
        );
      }
      throw error;
    }
    assertCurrentSession(state);
    if (state.config.smartCache) {
      if (params.msg || params.keyword) {
        const hasSearchShape = [body, body?.data, body?.result].some(
          (value) => Array.isArray(value) || Array.isArray(value?.list),
        );
        if (hasSearchShape) {
          const ttl = extractCandidates(body).length
            ? CACHE_TTL
            : UNAVAILABLE_TTL;
          writeCache(
            state.providers.chksz.responses,
            key,
            { body },
            Date.now() + ttl,
          );
        }
      } else {
        const expiry = extractExpiry(body);
        if (extractUrl(body) && expiry) {
          writeCache(
            state.providers.chksz.responses,
            key,
            { body },
            Math.min(expiry - URL_EXPIRY_MARGIN, Date.now() + CACHE_TTL),
          );
        }
        for (const [source, policy] of Object.entries(SOURCE_POLICIES)) {
          if (
            policy.playback.endpoint === endpoint &&
            params[policy.identity.idParameter] != null
          ) {
            writeCache(
              state.providers.chksz.metadata,
              JSON.stringify([
                source,
                String(params[policy.identity.idParameter]),
              ]),
              body,
              Date.now() + CACHE_TTL,
            );
          }
        }
      }
    }
    return body;
  };

  // One capability owns a recovery probe across its search/quality requests. Only a
  // fully accepted result resets the account and the destination's service channels.
  const withBreakerOutcome = async (context, operation, isHit) => {
    const breakerScope = { tickets: new Map(), acceptedSource: undefined, context };
    const scoped = { ...context, breakerScope };
    let hit = false;
    try {
      const result = await operation(scoped);
      assertContext(context);
      hit = isHit(result);
      return result;
    } finally {
      for (const [id, ticket] of breakerScope.tickets) {
        const accepted =
          id === "chksz:account" ||
          id.startsWith(`chksz:${breakerScope.acceptedSource}:`);
        context.state.breaker.complete(
          ticket,
          hit && accepted ? "success" : "candidate",
        );
        context.tickets?.delete(ticket);
      }
    }
  };

  const extractUrl = (body) => {
    const candidates = [
      body?.url,
      body?.data?.url,
      body?.result?.url,
      typeof body?.data === "string" ? body.data : undefined,
      typeof body?.result === "string" ? body.result : undefined,
    ];

    const url = candidates.find(
      (value) => typeof value === "string" && value.trim(),
    );
    if (!url) return "";

    const trimmed = url.trim();
    return /^https?:\/\//i.test(trimmed) ? trimmed : "";
  };

  const normaliseExpiry = (value) => {
    const number = typeof value === "number" ? value : Number(value);
    if (!Number.isFinite(number) || number <= 0) return undefined;
    const expiry = number < 1_000_000_000_000 ? number * 1000 : number;
    return expiry > Date.now() ? expiry : undefined;
  };

  const extractExpiry = (body) => {
    for (const container of [body, body?.data, body?.result]) {
      if (!isRecord(container)) continue;
      for (const key of ["expire", "expiresAt", "expires_at", "urlExpire"]) {
        const expiry = normaliseExpiry(container[key]);
        if (expiry) return expiry;
      }
    }
    return undefined;
  };

  const readServedQuality = (body) => {
    for (const container of [body, body?.data, body?.result]) {
      if (!isRecord(container)) continue;
      for (const key of ["level", "bitrate", "format"]) {
        const logical =
          NATIVE_QUALITY_LEVELS[textOrEmpty(container[key]).toLowerCase()];
        if (logical) return logical;
      }
    }
    return "";
  };

  const normalisePlaybackResponse = (body) => {
    const url = extractUrl(body);
    if (!url) {
      const message = redactSensitiveData(getBodyMessage(body));
      throw pluginError(
        "CHKSZ_NO_URL",
        message ? `ChKSz 未返回播放地址：${message}` : "ChKSz 未返回播放地址。",
      );
    }

    const result = { url };
    const expire = extractExpiry(body);
    if (expire) result.expire = expire;
    return result;
  };
  return {
    assertContext,
    withBreakerOutcome,
    requestJson,
    requestKey,
    hasActionMetadata,
    extractUrl,
    extractExpiry,
    readServedQuality,
    normalisePlaybackResponse,
    readUnavailableTrack,
    rememberUnavailableTrack,
    isUnavailableQualityError,
    isTierUnavailable,
    isOperationalError,
    isProviderError,
    isUpstreamUnavailableError,
    canDirectSearch,
    coolingDownPlatform,
    noteSearchOutcome,
  };
}
