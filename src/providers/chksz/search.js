import {
  pluginError,
  isHostCancellationError,
  isResolutionTimeoutError,
} from "../../core/errors.js";
import {
  CROSS_PLATFORM_REQUEST_BUDGET,
  CROSS_PLATFORM_TIME_BUDGET,
  CROSS_PLATFORM_LIMIT_ERROR,
  CROSS_PLATFORM_UNAVAILABLE_ERROR,
  CHANNEL_COOLDOWN_ERROR,
  NETWORK_ERROR,
  DIRECT_SEARCH_ERROR,
  DIRECT_SEARCH_TIMEOUT,
  getSourcePolicy,
  isAccountError,
  isCrossPlatformLimitError,
} from "./policies.js";
import {
  CROSS_PLATFORM_MAX_CANDIDATES,
  parseDurationSeconds,
  trackMatcher,
  normaliseCandidate,
  extractCandidates,
  extractTrackDetails,
} from "../../core/matcher.js";
import {
  isRecord,
  textOrEmpty,
  parseLooseJson,
  readCache,
  writeCache,
  CACHE_TTL,
  UNAVAILABLE_TTL,
  redactSensitiveData,
  remainingSeconds,
} from "../../core/utils.js";
import {
  requestWithTimeout as timedRequest,
  spendBudget,
} from "../../core/http.js";
import { isTerminalError } from "../../core/errors.js";
export function createSearch(runtime, sessions, { client, playback }) {
  const { assertCurrentSession } = sessions;
  const requestWithTimeout = (url, options, code) =>
    timedRequest(runtime, url, options, code);
  const {
    requestJson,
    requestKey,
    isOperationalError,
    isProviderError,
    canDirectSearch,
    coolingDownPlatform,
    noteSearchOutcome,
  } = client;
  const { resolveOnPlatform } = playback;
  const breakerRemaining = (state, key) =>
    remainingSeconds(state.breaker.inspect(key).openUntil, state.clock);
  const performDirectSearch = async (
    source,
    keyword,
    { budget, deadline, state, globalBudget, breakerScope } = {},
  ) => {
    const clock = state?.clock ?? Date.now;
    const { directSearch } = getSourcePolicy(source);
    if (state) assertCurrentSession(state);
    const cacheKey = requestKey(directSearch.cacheVersion, { keyword });
    const assertSearchDeadline = () => {
      if (state) client.assertContext({ state, deadline, breakerScope });
      if (Number.isFinite(deadline) && clock() >= deadline) {
        throw pluginError(
          "CHKSZ_RESOLUTION_TIMEOUT",
          "SPlayer 播放地址解析已达到时间上限。",
        );
      }
      if (budget && clock() >= budget.deadline) {
        throw pluginError(
          CROSS_PLATFORM_LIMIT_ERROR,
          "ChKSz 跨平台兜底已达到请求或时间上限。",
        );
      }
    };
    assertSearchDeadline();
    if (state?.config.smartCache) {
      const cached = readCache(state.providers.chksz.responses, cacheKey);
      if (cached?.candidates) return cached.candidates;
    }

    const channel = `chksz:${source}:direct`;
    if (state) await state.breaker.hydrate([channel]);
    assertSearchDeadline();

    const cooldown = state
      ? breakerRemaining(state, `chksz:${source}:direct`)
      : 0;
    if (cooldown > 0) {
      throw pluginError(
        DIRECT_SEARCH_ERROR,
        `${directSearch.name}故障冷却中（${cooldown} 秒），未发起请求。`,
      );
    }
    let timeout = DIRECT_SEARCH_TIMEOUT;
    let timeoutCode = "CHKSZ_REQUEST_TIMEOUT";
    if (budget) {
      const remaining = budget.deadline - clock();
      if (remaining <= 0) {
        throw pluginError(
          CROSS_PLATFORM_LIMIT_ERROR,
          "ChKSz 跨平台兜底已达到请求或时间上限。",
        );
      }
      if (remaining <= timeout) {
        timeout = remaining;
        timeoutCode = CROSS_PLATFORM_LIMIT_ERROR;
      }
    }
    if (Number.isFinite(deadline)) {
      const remaining = deadline - clock();
      if (remaining <= 0) {
        throw pluginError(
          "CHKSZ_RESOLUTION_TIMEOUT",
          "SPlayer 播放地址解析已达到时间上限。",
        );
      }
      if (remaining < timeout) {
        timeout = remaining;
        timeoutCode = "CHKSZ_RESOLUTION_TIMEOUT";
      }
    }

    const ticket =
      breakerScope?.tickets.get(channel) ?? state?.breaker.acquire(channel);
    if (state && !ticket)
      throw pluginError(
        DIRECT_SEARCH_ERROR,
        `${directSearch.name}半开探测正在进行，未发起请求。`,
      );
    if (ticket && breakerScope) {
      breakerScope.tickets.set(channel, ticket);
      breakerScope.context.tickets?.add(ticket);
    }
    try {
      let response;
      spendBudget(globalBudget, clock);
      try {
        response = await requestWithTimeout(
          directSearch.endpoint,
          {
            ...directSearch.request(keyword),
            responseType: "json",
            timeout: Math.max(1, timeout),
          },
          timeoutCode,
        );
      } catch (error) {
        if (
          isHostCancellationError(error) ||
          isResolutionTimeoutError(error) ||
          isCrossPlatformLimitError(error)
        ) {
          throw error;
        }
        if (state) assertCurrentSession(state);
        assertSearchDeadline();
        throw pluginError(
          DIRECT_SEARCH_ERROR,
          `${directSearch.name}请求失败：${redactSensitiveData(error?.message ?? error)}`,
        );
      }
      if (state) assertCurrentSession(state);
      assertSearchDeadline();

      const status = Number(response?.status) || 0;
      if (status < 200 || status >= 300) {
        throw pluginError(
          DIRECT_SEARCH_ERROR,
          `${directSearch.name}返回 HTTP ${status}。`,
        );
      }
      const body = parseLooseJson(response?.body);
      if (!body) {
        throw pluginError(
          DIRECT_SEARCH_ERROR,
          `${directSearch.name}返回的不是有效 JSON。`,
        );
      }
      const candidates = directSearch.candidates(body);
      if (state?.config.smartCache) {
        writeCache(
          state.providers.chksz.responses,
          cacheKey,
          { candidates },
          clock() + (candidates.length ? CACHE_TTL : UNAVAILABLE_TTL),
        );
      }
      if (!breakerScope) state?.breaker.complete(ticket, "candidate");
      return candidates;
    } catch (error) {
      try {
        assertSearchDeadline();
      } catch (inactive) {
        state?.breaker.complete(ticket, "candidate");
        throw inactive;
      }
      state?.breaker.complete(
        ticket,
        isTerminalError(error) || isCrossPlatformLimitError(error)
          ? "candidate"
          : "service",
        error.retryAfterSeconds,
      );
      breakerScope?.tickets.delete(channel);
      throw error;
    } finally {
      if (ticket?.settled) breakerScope?.context.tickets?.delete(ticket);
    }
  };

  const isSearchTermination = (error) =>
    isTerminalError(error) ||
    isCrossPlatformLimitError(error) ||
    isAccountError(error);

  const searchCandidates = async (source, keyword, requestContext = {}) => {
    const policy = getSourcePolicy(source);
    const { search, directSearch } = policy;
    const state = requestContext.state;
    const useDirect = canDirectSearch(state, source);
    const searchCooldown = state
      ? breakerRemaining(state, `chksz:${source}:search`)
      : 0;
    let providerError;

    if (searchCooldown > 0) {
      providerError = pluginError(
        CHANNEL_COOLDOWN_ERROR,
        `${policy.name}搜索通道故障冷却中（${searchCooldown} 秒），未发起请求。`,
      );
      if (!useDirect) throw providerError;
      runtime.log.warn(providerError.message);
    } else {
      try {
        const body = await requestJson(
          search.endpoint,
          { ...search.params, [search.keywordParameter]: keyword },
          requestContext,
        );
        if (state) noteSearchOutcome(state, source, keyword);
        const candidates = extractCandidates(body);
        if (candidates.length || !useDirect) return candidates;
      } catch (error) {
        if (isSearchTermination(error)) throw error;
        if (state) noteSearchOutcome(state, source, keyword, error);
        if (
          !useDirect ||
          !(isProviderError(error) || isOperationalError(error))
        )
          throw error;
        providerError = error;
      }
    }

    try {
      const candidates = await performDirectSearch(
        source,
        keyword,
        requestContext,
      );
      runtime.log.info(
        `${policy.name}搜索${providerError ? `失败（${providerError.message}）` : "没有结果"}，${directSearch.name}返回 ${candidates.length} 个候选。`,
      );
      return candidates;
    } catch (error) {
      if (isSearchTermination(error)) throw error;
      if (state) {
        assertCurrentSession(state);
      }
      const message = redactSensitiveData(error?.message ?? error);
      runtime.log.warn(message);
      throw pluginError(
        providerError && providerError.code !== CHANNEL_COOLDOWN_ERROR
          ? providerError.code
          : DIRECT_SEARCH_ERROR,
        `${providerError?.message ?? `${policy.name}搜索没有结果`}；${message}`,
      );
    }
  };

  const findMatchingTracks = async (
    source,
    track,
    requestContext = {},
    matchOptions = {},
  ) => {
    const { search } = getSourcePolicy(source);
    const keyword = trackMatcher.keyword(track);
    const candidates = await searchCandidates(source, keyword, requestContext);

    const matches = [];
    for (const rawCandidate of candidates) {
      const candidate = normaliseCandidate(rawCandidate);
      const score = trackMatcher.score(track, candidate, matchOptions);
      if (score <= 0 || !isRecord(candidate)) continue;
      const rawId = candidate[search.candidateIdField];
      const id = typeof rawId === "number" ? String(rawId) : textOrEmpty(rawId);
      if (id) matches.push({ candidate, id, score });
    }
    return matches
      .sort((left, right) => right.score - left.score)
      .slice(
        0,
        requestContext.state?.config.economyMode
          ? 1
          : CROSS_PLATFORM_MAX_CANDIDATES,
      )
      .map(({ candidate, id }) => ({ candidate, id }));
  };

  const resolveAcrossPlatforms = async (
    policy,
    quality,
    track,
    deadline,
    state,
    primaryError,
    globalBudget,
    breakerScope,
  ) => {
    const budget = {
      remaining: state.config.economyMode ? 4 : CROSS_PLATFORM_REQUEST_BUDGET,
      deadline: Math.min(deadline, state.clock() + CROSS_PLATFORM_TIME_BUDGET),
    };
    const requestContext = {
      budget,
      deadline,
      state,
      globalBudget,
      breakerScope,
    };
    const attempts = [];
    let firstRecoverableError;
    let completedSearch = false;

    const rememberRecoverableError = (error) => {
      if (
        !firstRecoverableError &&
        (isOperationalError(error) ||
          isProviderError(error) ||
          error?.code === DIRECT_SEARCH_ERROR)
      ) {
        firstRecoverableError = error;
      }
    };

    for (const targetSource of policy.crossPlatform.sources) {
      const targetPolicy = getSourcePolicy(targetSource);
      const cooldownSeconds = coolingDownPlatform(state, targetSource);
      if (cooldownSeconds > 0) {
        attempts.push({
          name: targetPolicy.name,
          outcome: "cooldown",
          cooldownSeconds,
        });
        runtime.log.warn(
          `${targetPolicy.name} 上游故障冷却中，${cooldownSeconds} 秒内跳过《${track.name}》的跨平台匹配。`,
        );
        continue;
      }
      try {
        const trackHasDuration = parseDurationSeconds(track.interval) > 0;
        const matchOptions = {
          // ChKSz's NetEase search contract does not promise duration. Keep exact
          // title matches usable, but never let an unknown-duration clean title
          // replace a versioned original through the relaxed-match path.
          requireDurationForRelaxed: targetSource === "wy" && trackHasDuration,
          requireDuration: targetSource !== "wy" && trackHasDuration,
        };
        const searchMatchOptions = {
          requireDurationForRelaxed: matchOptions.requireDurationForRelaxed,
        };
        const matches = await findMatchingTracks(
          targetSource,
          track,
          requestContext,
          searchMatchOptions,
        );
        // 搜索本身跑通了才算"这首歌在该平台不存在"；搜索失败只能说明平台不可用。
        completedSearch = true;
        attempts.push({
          name: targetPolicy.name,
          outcome: matches.length ? "candidates" : "no-match",
        });
        for (const { candidate, id } of matches) {
          try {
            const resolution = await resolveOnPlatform(
              targetSource,
              quality,
              id,
              requestContext,
            );
            const details = extractTrackDetails(resolution.body);
            const resolvedCandidate = {
              ...candidate,
              ...details,
            };
            if (
              targetSource === "tx" &&
              matchOptions.requireDuration &&
              parseDurationSeconds(details.interval ?? details.duration) <= 0
            ) {
              runtime.log.warn(
                `${targetPolicy.name} 候选（${id}）详情缺少有效时长，跳过《${track.name}》。`,
              );
              continue;
            }
            if (
              trackMatcher.score(track, resolvedCandidate, matchOptions) <= 0
            ) {
              runtime.log.warn(
                `${targetPolicy.name} 候选（${id}）未通过《${track.name}》的时长校验。`,
              );
              continue;
            }

            runtime.log.info(
              `《${track.name}》在${policy.name}不可用，已改用 ${targetPolicy.name} 播放（${id}）。`,
            );
            if (breakerScope) breakerScope.acceptedSource = targetSource;
            return resolution.result;
          } catch (error) {
            if (isHostCancellationError(error)) throw error;
            if (isResolutionTimeoutError(error)) throw error;
            if (isCrossPlatformLimitError(error)) {
              if (firstRecoverableError) throw firstRecoverableError;
              throw error;
            }
            if (isAccountError(error)) throw error;
            rememberRecoverableError(error);
            if (breakerRemaining(state, `chksz:${targetSource}:playback`) > 0)
              break;
            runtime.log.warn(
              `${targetPolicy.name} 匹配《${track.name}》失败：${error?.message ?? error}`,
            );
          }
        }
      } catch (error) {
        if (isHostCancellationError(error)) throw error;
        if (isResolutionTimeoutError(error)) throw error;
        if (isCrossPlatformLimitError(error)) {
          if (firstRecoverableError) throw firstRecoverableError;
          throw error;
        }
        if (isAccountError(error)) throw error;
        rememberRecoverableError(error);
        attempts.push({ name: targetPolicy.name, outcome: "error", error });
        runtime.log.warn(
          `${targetPolicy.name} 匹配《${track.name}》失败：${error?.message ?? error}`,
        );
      }
    }

    // 没有平台完成搜索时保留各通道故障，不能报成"没有这首歌"。
    // 但本机网络/超时类错误本身已足够精确，保持原有的 NETWORK_ERROR 语义。
    if (
      !completedSearch &&
      attempts.length > 0 &&
      !isOperationalError(firstRecoverableError)
    ) {
      const detail = attempts
        .map(({ name, outcome, error, cooldownSeconds }) =>
          outcome === "cooldown"
            ? `${name}（${cooldownSeconds} 秒冷却中，未发起请求）`
            : `${name}（${error?.message ?? "未完成搜索"}）`,
        )
        .join("；");
      throw pluginError(
        CROSS_PLATFORM_UNAVAILABLE_ERROR,
        `${policy.name}无法提供《${track.name}》的播放地址（${primaryError?.message ?? "没有可用音质"}），且跨平台搜索未能完成：${detail}。以上是各搜索或解析通道的状态，不代表歌曲不存在，请稍后重试或更换音源。`,
      );
    }

    if (firstRecoverableError) throw firstRecoverableError;

    if (budget.remaining <= 0 || budget.deadline - state.clock() <= 0) {
      throw pluginError(
        CROSS_PLATFORM_LIMIT_ERROR,
        "ChKSz 跨平台兜底已达到请求或时间上限。",
      );
    }
    return null;
  };
  return { searchCandidates, resolveAcrossPlatforms };
}
