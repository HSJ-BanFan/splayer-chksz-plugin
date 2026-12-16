import { pluginError } from "../../core/errors.js";
import {
  CROSS_PLATFORM_TIME_BUDGET,
  NETWORK_ERROR,
  SOURCE_POLICIES,
  getSourcePolicy,
  buildActionRequest,
} from "./policies.js";
import {
  SEARCH_RESULT_LIMIT,
  SEARCH_KEYWORD_MAX_LENGTH,
  parseDurationSeconds,
} from "../../core/matcher.js";
import {
  textOrEmpty,
  parseLooseJson,
  readCache,
  writeCache,
  CACHE_TTL,
  sharePending,
  extractTextField,
  redactSensitiveData,
} from "../../core/utils.js";
import {
  requestWithTimeout as timedRequest,
  spendBudget,
} from "../../core/http.js";
import { isTerminalError } from "../../core/errors.js";
export function createMetadata(runtime, sessions, { client, search }) {
  const { getSession, assertCurrentSession } = sessions;
  const requestWithTimeout = (url, options, code) =>
    timedRequest(runtime, url, options, code);
  const { requestJson, requestKey, hasActionMetadata } = client;
  const { searchCandidates } = search;
  const hasCachedSearch = (state, task) => {
    const policy = getSourcePolicy(task.source);
    const query = textOrEmpty(task.keyword).slice(0, SEARCH_KEYWORD_MAX_LENGTH);
    const key = requestKey(policy.search.endpoint, {
      ...policy.search.params,
      [policy.search.keywordParameter]: query,
    });
    return Boolean(
      state.config.smartCache &&
        readCache(state.providers.chksz.responses, key)?.body,
    );
  };
  const searchMetadata = async (
    { source, keyword, page = 1, limit = SEARCH_RESULT_LIMIT },
    context = {},
  ) => {
    const policy = getSourcePolicy(source);
    const state = context.state ?? getSession();
    const query = textOrEmpty(keyword).slice(0, SEARCH_KEYWORD_MAX_LENGTH);
    if (!state.config.metadataFallback || !query || page !== 1)
      return { list: [] };
    const count = Number.isInteger(limit)
      ? Math.max(1, Math.min(limit, SEARCH_RESULT_LIMIT))
      : SEARCH_RESULT_LIMIT;
    const deadline = Math.min(
      context.deadline ?? Infinity,
      Date.now() + CROSS_PLATFORM_TIME_BUDGET,
    );
    const candidates = await searchCandidates(source, query, {
      ...context,
      state,
      deadline,
      budget: { remaining: 2, deadline },
    });
    assertCurrentSession(state);
    return {
      list: candidates
        .slice(0, count)
        .map((candidate) => {
          const id = textOrEmpty(
            String(candidate?.[policy.search.candidateIdField] ?? ""),
          );
          const seconds = parseDurationSeconds(
            candidate?.interval ?? candidate?.duration,
          );
          const rawSinger =
            candidate?.singer ?? candidate?.artist ?? candidate?.artists;
          const singer = Array.isArray(rawSinger)
            ? rawSinger
                .map((item) => textOrEmpty(item?.name ?? item))
                .filter(Boolean)
                .join("/")
            : textOrEmpty(rawSinger);
          const rawAlbum = candidate?.album;
          return {
            id,
            name: textOrEmpty(candidate?.name),
            singer,
            album:
              typeof rawAlbum === "string"
                ? rawAlbum
                : textOrEmpty(rawAlbum?.name),
            ...(seconds > 0 ? { durationMs: seconds * 1000 } : {}),
            cover: extractTextField(candidate, [
              "cover",
              "coverUrl",
              "pic",
              "picUrl",
              "albumCover",
            ]),
          };
        })
        .filter((candidate) => candidate.id && candidate.name),
    };
  };

  const requestSongMetadata = async (id, state, context) => {
    if (!/^\d+$/.test(String(id))) return {};
    const url = new URL(SOURCE_POLICIES.wy.actions.musicPic.endpoint);
    url.searchParams.set("id", String(id));
    url.searchParams.set("ids", JSON.stringify([Number(id)]));
    let response;
    assertCurrentSession(state);
    spendBudget(context.globalBudget);
    try {
      response = await requestWithTimeout(url.toString(), {
        method: "GET",
        responseType: "json",
        timeout: Math.max(
          1,
          Math.min(CROSS_PLATFORM_TIME_BUDGET, context.deadline - Date.now()),
        ),
      });
    } catch (error) {
      if (isTerminalError(error)) throw error;
      throw pluginError(
        NETWORK_ERROR,
        redactSensitiveData(error?.message ?? error),
      );
    }
    assertCurrentSession(state);
    if (
      response?.status < 200 ||
      response?.status >= 300 ||
      !response?.status
    ) {
      throw pluginError(
        "CHKSZ_METADATA_FAILED",
        `网易云歌曲详情返回 HTTP ${Number(response?.status) || 0}。`,
      );
    }
    const body = parseLooseJson(response.body);
    if (body?.code !== 200 || !Array.isArray(body?.songs)) {
      throw pluginError("CHKSZ_METADATA_FAILED", "网易云歌曲详情响应无效。");
    }
    const song = body.songs.find((item) => String(item?.id) === String(id));
    return { cover: song?.album?.picUrl ?? song?.al?.picUrl ?? "" };
  };

  const readActionCache = (state, source, action, id) => {
    const { endpoint, params } = buildActionRequest(source, action, id);
    const key = requestKey(endpoint, params);
    if (state.config.smartCache) {
      const metadata = readCache(
        state.providers.chksz.metadata,
        JSON.stringify([source, String(id)]),
      );
      if (hasActionMetadata(metadata, action)) return metadata;
      const cached = readCache(state.providers.chksz.actions, key);
      if (hasActionMetadata(cached, action)) return cached;
    }
    return undefined;
  };

  const requestAction = async (source, action, id, context = {}) => {
    const state = context.state ?? getSession();
    const { endpoint, params } = buildActionRequest(source, action, id);
    const key = requestKey(endpoint, params);
    const cached = readActionCache(state, source, action, id);
    if (cached) return cached;
    if (!state.config.metadataFallback) return {};
    return sharePending(
      state,
      state.providers.chksz.actionPending,
      key,
      async () => {
        const body =
          source === "wy" && action === "musicPic"
            ? await requestSongMetadata(id, state, context)
            : await requestJson(endpoint, params, {
                ...context,
                state,
                action,
              });
        if (state.config.smartCache)
          writeCache(
            state.providers.chksz.actions,
            key,
            body,
            Date.now() + CACHE_TTL,
          );
        return body;
      },
    );
  };
  return { searchMetadata, requestAction, readActionCache, hasCachedSearch };
}
