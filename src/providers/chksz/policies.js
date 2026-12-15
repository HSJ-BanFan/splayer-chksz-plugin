import { pluginError } from "../../core/errors.js";
import { SEARCH_RESULT_LIMIT } from "../../core/matcher.js";
import { isRecord, textOrEmpty, CACHE_TTL } from "../../core/utils.js";
export const API_BASE_URL = "https://api.chksz.com";
export const DEFAULT_REQUEST_TIMEOUT = 12_000;
export const UPSTREAM_DEGRADED_REQUEST_TIMEOUT = 8_000;

export const isAccountError = (error) =>
  /^CHKSZ_(CONFIG_|RATE_LIMITED$|HTTP_(401|402|403|429)$)/.test(
    String(error?.code),
  );
export const isCrossPlatformLimitError = (error) =>
  error?.code === "CHKSZ_CROSS_PLATFORM_LIMIT";

export const CROSS_PLATFORM_REQUEST_BUDGET = 8;

export const CROSS_PLATFORM_TIME_BUDGET = 10_000;

export const CROSS_PLATFORM_LIMIT_ERROR = "CHKSZ_CROSS_PLATFORM_LIMIT";

export const CROSS_PLATFORM_UNAVAILABLE_ERROR =
  "CHKSZ_CROSS_PLATFORM_UNAVAILABLE";

export const CHANNEL_COOLDOWN_ERROR = "CHKSZ_CHANNEL_COOLDOWN";

export const RATE_LIMIT_ERROR = "CHKSZ_RATE_LIMITED";

export const NETWORK_ERROR = "CHKSZ_NETWORK_ERROR";

export const SEARCH_OUTAGE_THRESHOLD = 3;

export const DIRECT_SEARCH_ERROR = "CHKSZ_DIRECT_SEARCH_FAILED";

export const QQ_PUBLIC_SEARCH_URL = "https://u.y.qq.com/cgi-bin/musicu.fcg";

export const DIRECT_SEARCH_TIMEOUT = 4_000;

export const createSearchId = () =>
  String(
    BigInt(Math.floor(Math.random() * 20) + 1) * 18014398509481984n +
      BigInt(Math.floor(Math.random() * 4194305)) * 4294967296n +
      BigInt(Date.now() % 86400000),
  );

export const TRACK_UNAVAILABLE_TTL = CACHE_TTL;

export const DELIVERY_UNUSABLE_ERROR = "CHKSZ_DELIVERY_UNUSABLE";

export const QUALITY_NAMES = ["lq", "sq", "hq", "lossless", "hi-res"];

export const MASTER_TIER_LEVELS = new Set(["jymaster", "jyeffect", "sky"]);

export const NATIVE_QUALITY_LEVELS = {
  standard: "lq",
  "128k": "lq",
  exhigh: "hq",
  "320k": "hq",
  lossless: "lossless",
  flac: "lossless",
  hires: "hi-res",
  master: "hi-res",
  jymaster: "hi-res",
  sky: "hi-res",
  jyeffect: "hi-res",
};

export const QUALITY_FALLBACKS = Object.fromEntries(
  QUALITY_NAMES.map((quality, index) => [
    quality,
    QUALITY_NAMES.slice(0, index + 1).reverse(),
  ]),
);

export const SOURCE_POLICIES = {
  wy: {
    name: "ChKSz 网易云",
    identity: { idParameter: "id", idFields: ["id", "songId", "songmid"] },
    playback: {
      endpoint: "/api/163_music",
      qualityParameter: "level",
      qualityValues: {
        "hi-res": "jymaster",
        lossless: "lossless",
        hq: "exhigh",
        sq: "exhigh",
        lq: "standard",
      },
      qualityAlternatives: { "hi-res": ["hires"] },
      qualityFallbacks: QUALITY_FALLBACKS,
    },
    search: {
      endpoint: "/api/163_search",
      keywordParameter: "keyword",
      params: { limit: SEARCH_RESULT_LIMIT },
      candidateIdField: "id",
    },
    // NetEase lacks the rights to many catalogues; look the same song up elsewhere.
    crossPlatform: { sources: ["tx", "kg"] },
    actions: {
      musicLyric: { endpoint: "/api/163_lyric", params: {} },
      musicPic: {
        endpoint: "https://music.163.com/api/song/detail/",
        request: "songMetadata",
        params: {},
      },
    },
  },
  tx: {
    name: "ChKSz QQ 音乐",
    identity: {
      idParameter: "mid",
      idFields: ["songmid", "mid", "id", "songId"],
    },
    playback: {
      endpoint: "/api/qq_music",
      qualityParameter: "size",
      qualityValues: {
        "hi-res": "master",
        lossless: "flac",
        hq: "320k",
        sq: "320k",
        lq: "128k",
      },
      qualityAlternatives: { "hi-res": ["hires"] },
      qualityFallbacks: QUALITY_FALLBACKS,
    },
    search: {
      endpoint: "/api/qq_music",
      keywordParameter: "msg",
      params: { num: SEARCH_RESULT_LIMIT },
      candidateIdField: "mid",
    },
    crossPlatform: { sources: ["wy", "kg"] },
    // ChKSz 搜索不可用时的备用搜索：QQ 音乐公开接口，结果映射成与 ChKSz 搜索相同的候选字段。
    directSearch: {
      name: "QQ 音乐公开搜索",
      endpoint: QQ_PUBLIC_SEARCH_URL,
      cacheVersion: "qq-lite-v1",
      request: (keyword) => ({
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "User-Agent": "QQMusic 14090008(android 15)",
          Referer: "https://y.qq.com",
          Cookie: "tmeLoginType=-1;",
        },
        body: JSON.stringify({
          comm: {
            ct: 11,
            cv: "1003006",
            v: "1003006",
            chid: "10003505",
            os_ver: "15",
            phonetype: "24122RKC7C",
            tmeAppID: "qqmusiclight",
            nettype: "NETWORK_WIFI",
            udid: "0",
            OpenUDID: "0",
            QIMEI36: "0",
            uin: "0",
          },
          request: {
            module: "music.search.SearchCgiService",
            method: "DoSearchForQQMusicLite",
            param: {
              search_id: createSearchId(),
              remoteplace: "search.android.keyboard",
              query: keyword,
              page_num: 1,
              num_per_page: SEARCH_RESULT_LIMIT,
              search_type: 0,
              highlight: 0,
              nqc_flag: 0,
              page_id: 1,
              grp: 1,
            },
          },
        }),
      }),
      candidates: (body) => {
        const outer = body?.code;
        const inner = body?.request?.code;
        if (outer !== 0 || inner !== 0) {
          const codeLabel = (value) =>
            typeof value === "number" ? value : "invalid";
          throw pluginError(
            DIRECT_SEARCH_ERROR,
            `QQ 音乐公开搜索业务失败（outer=${codeLabel(outer)}，inner=${codeLabel(inner)}）。`,
          );
        }
        const list = body?.request?.data?.body?.item_song;
        if (!Array.isArray(list)) {
          throw pluginError(
            DIRECT_SEARCH_ERROR,
            "QQ 音乐公开搜索返回的歌曲列表结构无效。",
          );
        }
        return list
          .slice(0, SEARCH_RESULT_LIMIT)
          .map((item) => ({
            // title retains Live/Remix markers; the bare name must not bypass version checks.
            name: textOrEmpty(item?.title),
            singer: (Array.isArray(item?.singer) ? item.singer : [])
              .map((artist) => textOrEmpty(artist?.name))
              .filter(Boolean)
              .join("/"),
            album:
              textOrEmpty(item?.album?.name) || textOrEmpty(item?.album?.title),
            interval: Number(item?.interval) || undefined,
            mid: textOrEmpty(item?.mid),
          }))
          .filter((item) => item.mid && item.name);
      },
    },
    actions: {
      musicLyric: { request: "trackDetails" },
      musicPic: { request: "trackDetails" },
    },
  },
  kg: {
    name: "ChKSz 酷狗",
    identity: { idParameter: "id", idFields: ["hash", "id", "songId"] },
    playback: {
      endpoint: "/api/kugou_music",
      qualityParameter: "size",
      qualityValues: {
        "hi-res": "master",
        lossless: "flac",
        hq: "320k",
        sq: "320k",
        lq: "128k",
      },
      qualityAlternatives: { "hi-res": ["hires"] },
      qualityFallbacks: QUALITY_FALLBACKS,
    },
    search: {
      endpoint: "/api/kugou_music",
      keywordParameter: "msg",
      params: {},
      candidateIdField: "id",
    },
    crossPlatform: { sources: ["tx", "wy"] },
    actions: {
      musicLyric: { request: "trackDetails" },
      musicPic: { request: "trackDetails" },
    },
  },
};

export const getMusicId = (source, musicInfo) => {
  if (!isRecord(musicInfo)) {
    throw pluginError("CHKSZ_TRACK_INVALID", "SPlayer 未提供有效的歌曲信息。");
  }

  const fields = getSourcePolicy(source).identity.idFields ?? [];
  for (const key of fields) {
    const value = musicInfo[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value))
      return String(value);
  }

  throw pluginError("CHKSZ_TRACK_INVALID", "歌曲缺少平台 ID，无法请求 ChKSz。");
};

export const getSourcePolicy = (source) => {
  const policy = SOURCE_POLICIES[source];
  if (!policy) {
    throw pluginError(
      "CHKSZ_SOURCE_UNSUPPORTED",
      `不支持的 SPlayer 音源：${String(source)}。`,
    );
  }
  return policy;
};

export const buildTrackParams = (
  source,
  id,
  quality,
  nativeQualityOverride,
) => {
  const policy = getSourcePolicy(source);
  const requestedQuality = QUALITY_NAMES.includes(quality) ? quality : "hq";
  return {
    policy,
    requestedQuality,
    params: {
      [policy.identity.idParameter]: id,
      [policy.playback.qualityParameter]:
        nativeQualityOverride ??
        policy.playback.qualityValues[requestedQuality],
      type: "json",
    },
  };
};

export const buildActionRequest = (source, action, id) => {
  const policy = getSourcePolicy(source);
  const actionPolicy = policy.actions[action];
  const params = {
    [policy.identity.idParameter]: id,
    ...actionPolicy.params,
  };

  if (actionPolicy.request === "trackDetails") {
    params[policy.playback.qualityParameter] = policy.playback.qualityValues.lq;
    params.type = "json";
  }

  return {
    endpoint: actionPolicy.endpoint ?? policy.playback.endpoint,
    params,
  };
};

export const selectQualityCandidates = (
  policy,
  requestedQuality,
  config = {},
) => {
  const { economyMode = false, playableFirst = true } = config;
  const logicalQualities = economyMode
    ? [requestedQuality, "lq"]
    : (policy.playback.qualityFallbacks?.[requestedQuality] ?? [
        requestedQuality,
      ]);
  const attemptedNativeQualities = new Set();
  const { qualityValues } = policy.playback;

  const candidates = logicalQualities
    .flatMap((candidateQuality) =>
      [
        qualityValues[candidateQuality],
        ...(economyMode
          ? []
          : (policy.playback.qualityAlternatives?.[candidateQuality] ?? [])),
      ].map((nativeQuality) => ({ candidateQuality, nativeQuality })),
    )
    .filter(({ nativeQuality }) => {
      if (attemptedNativeQualities.has(nativeQuality)) return false;
      attemptedNativeQualities.add(nativeQuality);
      return true;
    });

  // 省配额模式本身就是用户显式选的取舍，不改它的顺序。
  if (!playableFirst || economyMode) return candidates;

  return [
    ...candidates.filter(
      ({ nativeQuality }) => !MASTER_TIER_LEVELS.has(nativeQuality),
    ),
    ...candidates.filter(({ nativeQuality }) =>
      MASTER_TIER_LEVELS.has(nativeQuality),
    ),
  ];
};
