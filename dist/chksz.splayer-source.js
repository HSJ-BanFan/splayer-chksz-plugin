/**
 * @name        ChKSz 音源
 * @id          chksz.splayer-source
 * @version     0.9.0
 * @description 为 SPlayer-Next 解析网易云 / QQ 音乐 / 酷狗音源：超清母带、Hi-Res、无损，无版权歌曲自动跨平台兜底
 * @author      HSJ-BanFan
 * @homepage    https://github.com/HSJ-BanFan/splayer-chksz-plugin
 * @type        source
 * @grant       network
 * @apiLevel    2
 * @updateUrl   https://raw.githubusercontent.com/HSJ-BanFan/splayer-chksz-plugin/main/dist/chksz.splayer-source.js
 * @changelog   模块化渠道管线；第三方免费兜底需手动开启，支持无 Key 解析、渠道排序与禁用、服务熔断恢复
 */
(() => {
  // src/plugin.js
  var API_BASE_URL = "https://api.chksz.com";
  var API_KEY_SETTING = "apiKey";
  var REQUEST_TIMEOUT = 2e4;
  var CROSS_PLATFORM_SETTING = "crossPlatformFallback";
  var DURATION_TOLERANCE_SECONDS = 20;
  var SEARCH_RESULT_LIMIT = 10;
  var CROSS_PLATFORM_MAX_CANDIDATES = 3;
  var CROSS_PLATFORM_REQUEST_BUDGET = 8;
  var CROSS_PLATFORM_TIME_BUDGET = 1e4;
  var CROSS_PLATFORM_LIMIT_ERROR = "CHKSZ_CROSS_PLATFORM_LIMIT";
  var CROSS_PLATFORM_UNAVAILABLE_ERROR = "CHKSZ_CROSS_PLATFORM_UNAVAILABLE";
  var CHANNEL_COOLDOWN_ERROR = "CHKSZ_CHANNEL_COOLDOWN";
  var RATE_LIMIT_ERROR = "CHKSZ_RATE_LIMITED";
  var RESOLUTION_TIME_BUDGET = 18e3;
  var RESOLUTION_TIMEOUT_ERROR = "CHKSZ_RESOLUTION_TIMEOUT";
  var REQUEST_TIMEOUT_ERROR = "CHKSZ_REQUEST_TIMEOUT";
  var NETWORK_ERROR = "CHKSZ_NETWORK_ERROR";
  var CACHE_LIMIT = 128;
  var CACHE_TTL = 5 * 6e4;
  var UNAVAILABLE_TTL = 6e4;
  var URL_EXPIRY_MARGIN = 3e4;
  var RATE_LIMIT_COOLDOWN = 6e4;
  var MAX_RATE_LIMIT_COOLDOWN = 15 * 6e4;
  var CHANNEL_COOLDOWN = 2 * 6e4;
  var MAX_CHANNEL_COOLDOWN = 15 * 6e4;
  var RETRY_AFTER_HTTP_DATE_PATTERNS = [
    /^[A-Za-z]{3}, \d{2} [A-Za-z]{3} \d{4} \d{2}:\d{2}:\d{2} GMT$/,
    /^[A-Za-z]+, \d{2}-[A-Za-z]{3}-\d{2} \d{2}:\d{2}:\d{2} GMT$/,
    /^[A-Za-z]{3} [A-Za-z]{3} {1,2}\d{1,2} \d{2}:\d{2}:\d{2} \d{4}$/
  ];
  var SEARCH_OUTAGE_THRESHOLD = 3;
  var SEARCH_KEYWORD_MAX_LENGTH = 60;
  var DIRECT_SEARCH_SETTING = "directSearchFallback";
  var DIRECT_SEARCH_ERROR = "CHKSZ_DIRECT_SEARCH_FAILED";
  var QQ_PUBLIC_SEARCH_URL = "https://u.y.qq.com/cgi-bin/musicu.fcg";
  var DIRECT_SEARCH_TIMEOUT = 4e3;
  var JIANBIN_SETTING = "jianbinFallback";
  var JIANBIN_BASE_URL = "https://www.jbsou.cn/";
  var JIANBIN_CHANNEL_KEY = "jianbin";
  var JIANBIN_CACHE_VERSION = "jianbin:v1";
  var JIANBIN_USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
  var JIANBIN_REQUEST_BUDGET = 6;
  var JIANBIN_SAME_TYPE_DEADLINE = 4e3;
  var JIANBIN_CROSS_TYPE_DEADLINE = 6e3;
  var JIANBIN_BOOTSTRAP_TIMEOUT = 4e3;
  var JIANBIN_SEARCH_TIMEOUT = 5e3;
  var JIANBIN_SIGN_TTL_SECONDS = 1700;
  var JIANBIN_EXPIRY_MARGIN = 6e4;
  var JIANBIN_COOKIE_TTL = 11 * 60 * 6e4 + 55 * 6e4;
  var JIANBIN_COOKIE_PATTERN = /document\.cookie\s*=\s*["']mk_visit=([A-Za-z0-9_-]+);/;
  var JIANBIN_BOOTSTRAP_FAILED_ERROR = "JIANBIN_BOOTSTRAP_FAILED";
  var JIANBIN_FORBIDDEN_ERROR = "JIANBIN_FORBIDDEN";
  var JIANBIN_RATE_LIMITED_ERROR = "JIANBIN_RATE_LIMITED";
  var JIANBIN_NETWORK_ERROR = "JIANBIN_NETWORK_ERROR";
  var JIANBIN_INVALID_RESPONSE_ERROR = "JIANBIN_INVALID_RESPONSE";
  var JIANBIN_INVALID_CANDIDATE_ERROR = "JIANBIN_INVALID_CANDIDATE";
  var JIANBIN_DELIVERY_UNUSABLE_ERROR = "JIANBIN_DELIVERY_UNUSABLE";
  var JIANBIN_BUDGET_EXHAUSTED_ERROR = "JIANBIN_BUDGET_EXHAUSTED";
  var JIANBIN_NOT_FOUND_ERROR = "JIANBIN_NOT_FOUND";
  var JIANBIN_ATTEMPTED_NOTE = "\uFF08\u714E\u997C\u514D\u8D39\u6E90\u5DF2\u5C1D\u8BD5\uFF0C\u672A\u8FD4\u56DE\u53EF\u64AD\u653E\u5730\u5740\uFF09";
  var JIANBIN_API_TYPES = {
    netease: "wy",
    qq: "qq",
    kugou: "kg",
    kuwo: "kw"
  };
  var JIANBIN_POLICIES = {
    wy: {
      name: "\u714E\u997C\xB7\u7F51\u6613\u4E91",
      searchType: "netease",
      idPattern: /^\d+$/,
      crossTypes: ["kuwo", "qq", "kugou"]
    },
    tx: {
      name: "\u714E\u997C\xB7QQ \u97F3\u4E50",
      searchType: "qq",
      idPattern: /^[A-Za-z0-9]{8,20}$/,
      crossTypes: ["kuwo", "netease", "kugou"]
    },
    kg: {
      name: "\u714E\u997C\xB7\u9177\u72D7",
      searchType: "kugou",
      idPattern: /^[0-9A-Fa-f]{32}$/,
      crossTypes: ["kuwo", "netease", "qq"]
    }
  };
  var createSearchId = () => String(
    BigInt(Math.floor(Math.random() * 20) + 1) * 18014398509481984n + BigInt(Math.floor(Math.random() * 4194305)) * 4294967296n + BigInt(Date.now() % 864e5)
  );
  var TRACK_UNAVAILABLE_TTL = CACHE_TTL;
  var DELIVERY_UNUSABLE_ERROR = "CHKSZ_DELIVERY_UNUSABLE";
  var PROBE_TIMEOUT = 4e3;
  var PROBE_RANGE = "bytes=0-3";
  var UNREACHABLE_PROBE_CODES = /* @__PURE__ */ new Set([
    REQUEST_TIMEOUT_ERROR,
    "PLUGIN_REQUEST_TIMEOUT",
    "PLUGIN_NETWORK_ERROR",
    "REQUEST_TIMEOUT",
    "ETIMEDOUT",
    "ESOCKETTIMEDOUT",
    "ENOTFOUND",
    "ECONNREFUSED",
    "ECONNRESET",
    "EAI_AGAIN"
  ]);
  var QUALITY_NAMES = ["lq", "sq", "hq", "lossless", "hi-res"];
  var MASTER_TIER_LEVELS = /* @__PURE__ */ new Set(["jymaster", "jyeffect", "sky"]);
  var NATIVE_QUALITY_LEVELS = {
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
    jyeffect: "hi-res"
  };
  var QUALITY_FALLBACKS = Object.fromEntries(
    QUALITY_NAMES.map((quality, index) => [
      quality,
      QUALITY_NAMES.slice(0, index + 1).reverse()
    ])
  );
  var SOURCE_POLICIES = {
    wy: {
      name: "ChKSz \u7F51\u6613\u4E91",
      identity: { idParameter: "id", idFields: ["id", "songId", "songmid"] },
      playback: {
        endpoint: "/api/163_music",
        qualityParameter: "level",
        qualityValues: {
          "hi-res": "jymaster",
          lossless: "lossless",
          hq: "exhigh",
          sq: "exhigh",
          lq: "standard"
        },
        qualityAlternatives: { "hi-res": ["hires"] },
        qualityFallbacks: QUALITY_FALLBACKS
      },
      search: {
        endpoint: "/api/163_search",
        keywordParameter: "keyword",
        params: { limit: SEARCH_RESULT_LIMIT },
        candidateIdField: "id"
      },
      // NetEase lacks the rights to many catalogues; look the same song up elsewhere.
      crossPlatform: { sources: ["tx", "kg"] },
      actions: {
        musicLyric: { endpoint: "/api/163_lyric", params: {} },
        musicPic: {
          endpoint: "https://music.163.com/api/song/detail/",
          request: "songMetadata",
          params: {}
        }
      }
    },
    tx: {
      name: "ChKSz QQ \u97F3\u4E50",
      identity: { idParameter: "mid", idFields: ["songmid", "mid", "id", "songId"] },
      playback: {
        endpoint: "/api/qq_music",
        qualityParameter: "size",
        qualityValues: {
          "hi-res": "master",
          lossless: "flac",
          hq: "320k",
          sq: "320k",
          lq: "128k"
        },
        qualityAlternatives: { "hi-res": ["hires"] },
        qualityFallbacks: QUALITY_FALLBACKS
      },
      search: {
        endpoint: "/api/qq_music",
        keywordParameter: "msg",
        params: { num: SEARCH_RESULT_LIMIT },
        candidateIdField: "mid"
      },
      crossPlatform: { sources: ["wy", "kg"] },
      // ChKSz 搜索不可用时的备用搜索：QQ 音乐公开接口，结果映射成与 ChKSz 搜索相同的候选字段。
      directSearch: {
        name: "QQ \u97F3\u4E50\u516C\u5F00\u641C\u7D22",
        endpoint: QQ_PUBLIC_SEARCH_URL,
        cacheVersion: "qq-lite-v1",
        request: (keyword) => ({
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "User-Agent": "QQMusic 14090008(android 15)",
            Referer: "https://y.qq.com",
            Cookie: "tmeLoginType=-1;"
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
              uin: "0"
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
                grp: 1
              }
            }
          })
        }),
        candidates: (body) => {
          const outer = body?.code;
          const inner = body?.request?.code;
          if (outer !== 0 || inner !== 0) {
            const codeLabel = (value) => typeof value === "number" ? value : "invalid";
            throw pluginError(
              DIRECT_SEARCH_ERROR,
              `QQ \u97F3\u4E50\u516C\u5F00\u641C\u7D22\u4E1A\u52A1\u5931\u8D25\uFF08outer=${codeLabel(outer)}\uFF0Cinner=${codeLabel(inner)}\uFF09\u3002`
            );
          }
          const list = body?.request?.data?.body?.item_song;
          if (!Array.isArray(list)) {
            throw pluginError(DIRECT_SEARCH_ERROR, "QQ \u97F3\u4E50\u516C\u5F00\u641C\u7D22\u8FD4\u56DE\u7684\u6B4C\u66F2\u5217\u8868\u7ED3\u6784\u65E0\u6548\u3002");
          }
          return list.slice(0, SEARCH_RESULT_LIMIT).map((item) => ({
            // title retains Live/Remix markers; the bare name must not bypass version checks.
            name: textOrEmpty(item?.title),
            singer: (Array.isArray(item?.singer) ? item.singer : []).map((artist) => textOrEmpty(artist?.name)).filter(Boolean).join("/"),
            album: textOrEmpty(item?.album?.name) || textOrEmpty(item?.album?.title),
            interval: Number(item?.interval) || void 0,
            mid: textOrEmpty(item?.mid)
          })).filter((item) => item.mid && item.name);
        }
      },
      actions: {
        musicLyric: { request: "trackDetails" },
        musicPic: { request: "trackDetails" }
      }
    },
    kg: {
      name: "ChKSz \u9177\u72D7",
      identity: { idParameter: "id", idFields: ["hash", "id", "songId"] },
      playback: {
        endpoint: "/api/kugou_music",
        qualityParameter: "size",
        qualityValues: {
          "hi-res": "master",
          lossless: "flac",
          hq: "320k",
          sq: "320k",
          lq: "128k"
        },
        qualityAlternatives: { "hi-res": ["hires"] },
        qualityFallbacks: QUALITY_FALLBACKS
      },
      search: {
        endpoint: "/api/kugou_music",
        keywordParameter: "msg",
        params: {},
        candidateIdField: "id"
      },
      crossPlatform: { sources: ["tx", "wy"] },
      actions: {
        musicLyric: { request: "trackDetails" },
        musicPic: { request: "trackDetails" }
      }
    }
  };
  var isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
  var pluginError = (code, message) => {
    const error = new Error(message);
    error.code = code;
    return error;
  };
  var getMusicId = (source, musicInfo) => {
    if (!isRecord(musicInfo)) {
      throw pluginError("CHKSZ_TRACK_INVALID", "SPlayer \u672A\u63D0\u4F9B\u6709\u6548\u7684\u6B4C\u66F2\u4FE1\u606F\u3002");
    }
    const fields = getSourcePolicy(source).identity.idFields ?? [];
    for (const key of fields) {
      const value = musicInfo[key];
      if (typeof value === "string" && value.trim()) return value.trim();
      if (typeof value === "number" && Number.isFinite(value))
        return String(value);
    }
    throw pluginError("CHKSZ_TRACK_INVALID", "\u6B4C\u66F2\u7F3A\u5C11\u5E73\u53F0 ID\uFF0C\u65E0\u6CD5\u8BF7\u6C42 ChKSz\u3002");
  };
  var textOrEmpty = (value) => typeof value === "string" ? value.trim() : "";
  var ARTIST_SEPARATOR = /[/、,，&]/;
  var TITLE_BRACKET_PATTERN = /[（(\[【][^）)\]】]{0,40}[）)\]】]/g;
  var TITLE_TRAILING_VARIANT_PATTERN = /[\s\-–—_]+(?:live|remaster(?:ed)?|version|ver\.?|instrumental|inst\.?|off\s*vocal|伴奏|现场|演唱会).*$/i;
  var stripTitleVariant = (value) => {
    const original = textOrEmpty(value);
    const stripped = original.replace(TITLE_BRACKET_PATTERN, " ").replace(TITLE_TRAILING_VARIANT_PATTERN, "").replace(/\s+/g, " ").trim();
    return stripped || original;
  };
  var getTrackDescriptor = (musicInfo) => ({
    name: textOrEmpty(musicInfo?.name),
    singer: textOrEmpty(musicInfo?.singer),
    interval: textOrEmpty(musicInfo?.interval)
  });
  var getSourcePolicy = (source) => {
    const policy = SOURCE_POLICIES[source];
    if (!policy) {
      throw pluginError(
        "CHKSZ_SOURCE_UNSUPPORTED",
        `\u4E0D\u652F\u6301\u7684 SPlayer \u97F3\u6E90\uFF1A${String(source)}\u3002`
      );
    }
    return policy;
  };
  var buildTrackParams = (source, id, quality, nativeQualityOverride) => {
    const policy = getSourcePolicy(source);
    const requestedQuality = QUALITY_NAMES.includes(quality) ? quality : "hq";
    return {
      policy,
      requestedQuality,
      params: {
        [policy.identity.idParameter]: id,
        [policy.playback.qualityParameter]: nativeQualityOverride ?? policy.playback.qualityValues[requestedQuality],
        type: "json"
      }
    };
  };
  var normaliseText = (value) => String(value ?? "").toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");
  var splitArtists = (value) => String(value ?? "").split(ARTIST_SEPARATOR).map(normaliseText).filter(Boolean);
  var exactlyEqual = (a, b) => Boolean(a) && Boolean(b) && a === b;
  var parseDurationSeconds = (value) => {
    if (typeof value === "number") {
      if (!Number.isFinite(value) || value <= 0) return 0;
      return value >= 36e3 ? value / 1e3 : value;
    }
    const text = textOrEmpty(value);
    const clock = /^(\d{1,3}):(\d{2})$/.exec(text);
    if (clock) return Number(clock[1]) * 60 + Number(clock[2]);
    return parseDurationSeconds(Number(text));
  };
  var isVariantFallback = (wantedTitle, candidateTitle) => {
    const wanted = textOrEmpty(wantedTitle);
    const candidate = textOrEmpty(candidateTitle);
    const wantedBase = stripTitleVariant(wanted);
    const candidateBase = stripTitleVariant(candidate);
    if (normaliseText(wantedBase) === normaliseText(wanted)) return false;
    if (normaliseText(candidateBase) !== normaliseText(candidate)) return false;
    return exactlyEqual(normaliseText(wantedBase), normaliseText(candidateBase));
  };
  var matchScore = (track, candidate, {
    requireSinger = false,
    requireDuration = false,
    requireDurationForRelaxed = false
  } = {}) => {
    if (!isRecord(candidate)) return 0;
    const wantedName = normaliseText(track.name);
    const candidateName = normaliseText(candidate.name);
    const exact = exactlyEqual(wantedName, candidateName);
    const relaxed = !exact && isVariantFallback(track.name, candidate.name);
    if (!exact && !relaxed) return 0;
    const wantedArtists = splitArtists(track.singer);
    const candidateArtists = splitArtists(candidate.singer);
    if (requireSinger && !wantedArtists.length) return 0;
    if (wantedArtists.length && (!candidateArtists.length || !wantedArtists.some(
      (artist) => candidateArtists.some((other) => exactlyEqual(artist, other))
    ))) {
      return 0;
    }
    const wantedSeconds = parseDurationSeconds(track.interval);
    const candidateSeconds = parseDurationSeconds(
      candidate.interval ?? candidate.duration
    );
    if (requireDuration && wantedSeconds && !candidateSeconds) return 0;
    if (requireDurationForRelaxed && relaxed && wantedSeconds && !candidateSeconds) return 0;
    if (wantedSeconds && candidateSeconds && Math.abs(wantedSeconds - candidateSeconds) > DURATION_TOLERANCE_SECONDS) {
      return 0;
    }
    return exact ? 2 : 1;
  };
  var buildSearchKeyword = (track) => {
    const primaryArtist = track.singer.split(ARTIST_SEPARATOR)[0].trim();
    const title = stripTitleVariant(track.name).slice(0, SEARCH_KEYWORD_MAX_LENGTH).trim();
    const keyword = [title, primaryArtist].filter(Boolean).join(" ");
    return keyword.length > SEARCH_KEYWORD_MAX_LENGTH ? title : keyword;
  };
  var createTrackMatcher = () => ({
    descriptor: getTrackDescriptor,
    keyword: buildSearchKeyword,
    stripTitleVariant,
    score: matchScore
  });
  var trackMatcher = createTrackMatcher();
  var enabledSetting = (key, fallback) => {
    const value = splayer.getSetting(key);
    return value === void 0 || value === null || value === "" ? fallback : value === true;
  };
  var getApiKey = () => {
    const value = splayer.getSetting(API_KEY_SETTING);
    const apiKey = typeof value === "string" ? value.trim() : "";
    if (!apiKey) {
      throw pluginError(
        "CHKSZ_CONFIG_MISSING",
        "\u672A\u914D\u7F6E ChKSz API Key\uFF1A\u8BF7\u6253\u5F00 \u8BBE\u7F6E \u2192 \u63D2\u4EF6\u7BA1\u7406 \u2192 ChKSz \u97F3\u6E90 \u2192 \u914D\u7F6E\u3002"
      );
    }
    if (!/^chksz_[A-Za-z0-9._~-]+$/.test(apiKey)) {
      throw pluginError(
        "CHKSZ_CONFIG_INVALID",
        "ChKSz API Key \u683C\u5F0F\u65E0\u6548\uFF1AKey \u5E94\u4EE5 chksz_ \u5F00\u5934\uFF0C\u5E76\u53EA\u5305\u542B URL \u5B89\u5168\u5B57\u7B26\u3002"
      );
    }
    return apiKey;
  };
  var session;
  var getSession = () => {
    const apiKey = getApiKey();
    const config = {
      smartCache: enabledSetting("smartCache", true),
      economyMode: enabledSetting("economyMode", false),
      metadataFallback: enabledSetting("metadataFallback", true),
      crossPlatformFallback: enabledSetting(CROSS_PLATFORM_SETTING, true),
      jianbinFallback: enabledSetting(JIANBIN_SETTING, false),
      directSearchFallback: enabledSetting(DIRECT_SEARCH_SETTING, true),
      playableFirst: enabledSetting("playableFirst", false),
      verifyDelivery: enabledSetting("verifyDelivery", true)
    };
    const signature = JSON.stringify([apiKey, config]);
    if (session?.signature !== signature) {
      session = {
        apiKey,
        config,
        signature,
        responses: /* @__PURE__ */ new Map(),
        metadata: /* @__PURE__ */ new Map(),
        actions: /* @__PURE__ */ new Map(),
        pending: /* @__PURE__ */ new Map(),
        actionPending: /* @__PURE__ */ new Map(),
        channelCooldowns: /* @__PURE__ */ new Map(),
        unavailableTracks: /* @__PURE__ */ new Map(),
        probes: /* @__PURE__ */ new Map(),
        searchFailures: /* @__PURE__ */ new Map(),
        searchCooldowns: /* @__PURE__ */ new Map(),
        directSearchCooldowns: /* @__PURE__ */ new Map(),
        rateLimitUntil: 0,
        fallback: Object.fromEntries(
          fallbackProviders.map((provider) => [provider.id, provider.createState()])
        )
      };
    }
    return session;
  };
  var assertCurrentSession = (state) => {
    if (state !== getSession()) {
      throw pluginError("CHKSZ_CONFIG_CHANGED", "ChKSz \u914D\u7F6E\u5DF2\u53D8\u5316\uFF0C\u8BF7\u91CD\u65B0\u64AD\u653E\u3002");
    }
  };
  var readCache = (map, key) => {
    const entry = map.get(key);
    if (!entry) return void 0;
    if (entry.until <= Date.now()) {
      map.delete(key);
      return void 0;
    }
    return entry.value;
  };
  var writeCache = (map, key, value, until) => {
    if (until <= Date.now()) return;
    map.delete(key);
    while (map.size >= CACHE_LIMIT) map.delete(map.keys().next().value);
    map.set(key, { value, until });
  };
  var remainingSeconds = (until) => Math.max(0, Math.ceil((Number(until) - Date.now()) / 1e3));
  var coolingDown = (map, source) => {
    const until = map.get(source);
    if (!until) return 0;
    const remaining = remainingSeconds(until);
    if (remaining <= 0) {
      map.delete(source);
      return 0;
    }
    return remaining;
  };
  var coolingDownChannel = (state, source) => coolingDown(state.channelCooldowns, source);
  var cooldownMillis = (error, fallback) => {
    const retryAfter = Number(error?.retryAfterSeconds);
    return Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter * 1e3, MAX_CHANNEL_COOLDOWN) : fallback;
  };
  var isCrossPlatformLimitError = (error) => error?.code === CROSS_PLATFORM_LIMIT_ERROR;
  var isResolutionTimeoutError = (error) => error?.code === RESOLUTION_TIMEOUT_ERROR;
  var isRequestTimeoutError = (error) => error?.code === REQUEST_TIMEOUT_ERROR;
  var isHostRequestTimeoutError = (error) => ["PLUGIN_REQUEST_TIMEOUT", "REQUEST_TIMEOUT", "ETIMEDOUT", "ESOCKETTIMEDOUT"].includes(
    String(error?.code)
  ) || error?.name === "TimeoutError";
  var isHostCancellationError = (error) => ["PLUGIN_CANCELLED", "PLUGIN_ABORTED", "ABORT_ERR", "ERR_ABORTED"].includes(
    String(error?.code)
  ) || error?.name === "AbortError";
  var isAccountError = (error) => /^CHKSZ_(CONFIG_|RATE_LIMITED$|HTTP_(401|402|403|429)$)/.test(String(error?.code));
  var redactSensitiveData = (value) => String(value ?? "").replace(/([?&]apikey=)[^&\s]+/gi, "$1[REDACTED]").replace(/chksz_[A-Za-z0-9._~-]+/gi, "chksz_[REDACTED]");
  var getHeader = (headers, name) => {
    if (!isRecord(headers)) return "";
    const wanted = name.toLowerCase();
    for (const [key, value] of Object.entries(headers)) {
      if (key.toLowerCase() === wanted && typeof value === "string")
        return value;
    }
    return "";
  };
  var parseRetryAfterSeconds = (value) => {
    const text = textOrEmpty(value);
    const numeric = /^\d+(?:\.\d+)?$/.test(text);
    const httpDate = RETRY_AFTER_HTTP_DATE_PATTERNS.some((pattern) => pattern.test(text));
    const seconds = numeric ? Number(text) : httpDate ? (Date.parse(text) - Date.now()) / 1e3 : NaN;
    return Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, MAX_CHANNEL_COOLDOWN / 1e3) : 0;
  };
  var requestWithTimeout = async (url, options, timeoutCode = REQUEST_TIMEOUT_ERROR) => {
    const timeout = Number(options?.timeout) > 0 ? Number(options.timeout) : REQUEST_TIMEOUT;
    let timer;
    try {
      return await Promise.race([
        Promise.resolve().then(() => splayer.request(url, options)),
        new Promise((_, reject) => {
          timer = setTimeout(() => {
            reject(
              pluginError(
                timeoutCode,
                timeoutCode === RESOLUTION_TIMEOUT_ERROR ? "SPlayer \u64AD\u653E\u5730\u5740\u89E3\u6790\u5DF2\u8FBE\u5230\u65F6\u95F4\u4E0A\u9650\u3002" : timeoutCode === CROSS_PLATFORM_LIMIT_ERROR ? "ChKSz \u8DE8\u5E73\u53F0\u515C\u5E95\u5DF2\u8FBE\u5230\u8BF7\u6C42\u6216\u65F6\u95F4\u4E0A\u9650\u3002" : `ChKSz \u8BF7\u6C42\u8D85\u8FC7 ${timeout} \u6BEB\u79D2\u3002`
              )
            );
          }, timeout);
        })
      ]);
    } finally {
      if (timer !== void 0) clearTimeout(timer);
    }
  };
  var parseLooseJson = (body) => {
    if (isRecord(body)) return body;
    if (typeof body !== "string") return void 0;
    const text = body.trim().replace(/^[\w$.]+\s*\(/, "").replace(/\)\s*;?\s*$/, "");
    try {
      const parsed = JSON.parse(text);
      return isRecord(parsed) ? parsed : void 0;
    } catch {
      return void 0;
    }
  };
  var isProbeBodyEmpty = (body) => {
    if (body === void 0 || body === null || body === "") return true;
    if (typeof body === "string") return body.length === 0;
    if (typeof body.byteLength === "number") return body.byteLength === 0;
    if (typeof body.length === "number") return body.length === 0;
    return false;
  };
  var probeDelivery = async (url, state, deadline, { strict = false } = {}) => {
    const cached = readCache(state.probes, url);
    if (cached !== void 0) return cached;
    const remaining = Number.isFinite(deadline) ? deadline - Date.now() : Infinity;
    if (remaining <= 0) return "";
    let response;
    try {
      response = await requestWithTimeout(url, {
        method: "GET",
        headers: { Range: PROBE_RANGE },
        responseType: "arraybuffer",
        timeout: Math.max(1, Math.min(PROBE_TIMEOUT, remaining))
      });
    } catch (error) {
      if (isHostCancellationError(error)) throw error;
      if (!UNREACHABLE_PROBE_CODES.has(String(error?.code))) {
        splayer.log.debug(
          `ChKSz \u4EA4\u4ED8\u4F53\u68C0\u65E0\u6CD5\u5224\u5B9A\uFF0C\u6309\u53EF\u7528\u5904\u7406\uFF1A${redactSensitiveData(error?.message ?? error)}`
        );
        return "";
      }
      const reason = `\u5730\u5740\u6253\u4E0D\u5F00\uFF08${redactSensitiveData(error?.message ?? error)}\uFF09`;
      writeCache(state.probes, url, reason, Date.now() + CACHE_TTL);
      return reason;
    }
    const status = Number(response?.status) || 0;
    if (status < 200 || status >= 300) {
      const reason = `\u5730\u5740\u8FD4\u56DE HTTP ${status}`;
      writeCache(state.probes, url, reason, Date.now() + CACHE_TTL);
      return reason;
    }
    if (strict) {
      const contentType = getHeader(response?.headers, "content-type");
      if (/^text\//i.test(contentType)) {
        const reason = `\u5730\u5740\u8FD4\u56DE\u7684\u662F\u7F51\u9875\uFF08Content-Type ${redactSensitiveData(contentType)}\uFF09`;
        writeCache(state.probes, url, reason, Date.now() + CACHE_TTL);
        return reason;
      }
      if (isProbeBodyEmpty(response?.body)) {
        const reason = "\u5730\u5740\u6CA1\u6709\u8FD4\u56DE\u4EFB\u4F55\u6570\u636E";
        writeCache(state.probes, url, reason, Date.now() + CACHE_TTL);
        return reason;
      }
    }
    writeCache(state.probes, url, "", Date.now() + CACHE_TTL);
    return "";
  };
  var createJianbinState = () => ({ cookie: null, cookiePending: null });
  var jianbinState = (state) => state.fallback[JIANBIN_CHANNEL_KEY] ??= createJianbinState();
  var jianbinCacheId = (searchType, songid) => `${JIANBIN_CACHE_VERSION}:${searchType}:${songid}`;
  var readJianbinCached = (state, searchType, songid) => state.config.smartCache ? readCache(state.responses, jianbinCacheId(searchType, songid)) : void 0;
  var writeJianbinCached = (state, searchType, songid, resolution) => {
    if (!state.config.smartCache) return;
    writeCache(
      state.responses,
      jianbinCacheId(searchType, songid),
      resolution,
      Math.min(resolution.expire - URL_EXPIRY_MARGIN, Date.now() + CACHE_TTL)
    );
  };
  var isJianbinBudgetError = (error) => error?.code === JIANBIN_BUDGET_EXHAUSTED_ERROR;
  var isJianbinForbidden = (error) => error?.code === "JIANBIN_HTTP_403" || Number(error?.status) === 403;
  var isJianbinServiceError = (error) => {
    const code = String(error?.code ?? "");
    if (code === JIANBIN_BOOTSTRAP_FAILED_ERROR || code === JIANBIN_FORBIDDEN_ERROR || code === JIANBIN_NETWORK_ERROR || code === JIANBIN_INVALID_RESPONSE_ERROR) {
      return true;
    }
    const status = Number(/^JIANBIN_HTTP_(\d+)$/.exec(code)?.[1] ?? error?.status ?? 0);
    return status === 429 || status >= 500;
  };
  var isFallbackTermination = (error) => isHostCancellationError(error) || isResolutionTimeoutError(error) || isCrossPlatformLimitError(error) || isAccountError(error);
  var noteJianbinFailure = (state, error) => {
    if (!isJianbinServiceError(error)) return;
    const duration = cooldownMillis(error, Number(error?.status) === 429 ? 6e4 : CHANNEL_COOLDOWN);
    state.channelCooldowns.set(JIANBIN_CHANNEL_KEY, Math.max(
      state.channelCooldowns.get(JIANBIN_CHANNEL_KEY) ?? 0,
      Date.now() + duration
    ));
  };
  var classifyJianbinError = (error) => isFallbackTermination(error) ? "terminal" : "service";
  var appendJianbinNote = (error, ctx) => {
    if (!ctx?.attempted) return error;
    const wrapped = pluginError(error?.code, `${error?.message ?? error}${JIANBIN_ATTEMPTED_NOTE}`);
    if (error?.status !== void 0) wrapped.status = error.status;
    if (error?.retryAfterSeconds !== void 0) wrapped.retryAfterSeconds = error.retryAfterSeconds;
    return wrapped;
  };
  var spendJianbin = (ctx) => {
    if (Date.now() >= ctx.deadline) {
      throw pluginError(RESOLUTION_TIMEOUT_ERROR, "SPlayer \u64AD\u653E\u5730\u5740\u89E3\u6790\u5DF2\u8FBE\u5230\u65F6\u95F4\u4E0A\u9650\u3002");
    }
    if (ctx.budget.remaining <= 0 || Date.now() >= ctx.budget.deadline || Date.now() >= ctx.stageDeadline) {
      throw pluginError(
        JIANBIN_BUDGET_EXHAUSTED_ERROR,
        "\u714E\u997C\u514D\u8D39\u6E90\u515C\u5E95\u5DF2\u8FBE\u5230\u8BF7\u6C42\u6216\u65F6\u95F4\u4E0A\u9650\u3002"
      );
    }
    ctx.budget.remaining -= 1;
  };
  var jianbinTimeout = (stepTimeout, ctx) => {
    const remaining = Math.min(
      ctx.stageDeadline - Date.now(),
      ctx.deadline - Date.now(),
      ctx.budget.deadline - Date.now()
    );
    return Math.max(1, Math.min(stepTimeout, remaining));
  };
  var throwJianbinFailure = (code, error, timeout) => {
    if (isHostCancellationError(error)) {
      const hostCode = typeof error?.code === "string" && error.code ? error.code : "PLUGIN_CANCELLED";
      throw pluginError(hostCode, redactSensitiveData(error?.message ?? "SPlayer \u5DF2\u53D6\u6D88\u8BF7\u6C42\u3002"));
    }
    if (isResolutionTimeoutError(error) || isCrossPlatformLimitError(error)) throw error;
    if (isHostRequestTimeoutError(error) || isRequestTimeoutError(error)) {
      throw pluginError(code, `\u714E\u997C\u8BF7\u6C42\u8D85\u65F6\uFF08${timeout} \u6BEB\u79D2\uFF09\u3002`);
    }
    throw pluginError(code, `\u714E\u997C\u8BF7\u6C42\u5931\u8D25\uFF1A${redactSensitiveData(error?.message ?? error)}`);
  };
  var jianbinHttpError = (response, { bootstrap = false } = {}) => {
    const status = Number(response?.status) || 0;
    const error = pluginError(
      bootstrap ? JIANBIN_BOOTSTRAP_FAILED_ERROR : `JIANBIN_HTTP_${status || "ERROR"}`,
      bootstrap ? `\u714E\u997C\u9996\u9875\u8FD4\u56DE HTTP ${status}\uFF0C\u65E0\u6CD5\u83B7\u53D6 mk_visit\u3002` : `\u714E\u997C\u8BF7\u6C42\u5931\u8D25\uFF08HTTP ${status}\uFF09\u3002`
    );
    error.status = status;
    const seconds = parseRetryAfterSeconds(getHeader(response?.headers, "retry-after"));
    if (seconds > 0) error.retryAfterSeconds = seconds;
    return error;
  };
  var waitForJianbinCookie = async (pending, ctx) => {
    const timeout = jianbinTimeout(JIANBIN_BOOTSTRAP_TIMEOUT, ctx);
    let timer;
    try {
      return await Promise.race([
        pending,
        new Promise((_, reject) => {
          timer = setTimeout(() => {
            reject(Date.now() >= ctx.deadline ? pluginError(RESOLUTION_TIMEOUT_ERROR, "SPlayer \u64AD\u653E\u5730\u5740\u89E3\u6790\u5DF2\u8FBE\u5230\u65F6\u95F4\u4E0A\u9650\u3002") : pluginError(JIANBIN_BUDGET_EXHAUSTED_ERROR, "\u714E\u997C\u514D\u8D39\u6E90\u515C\u5E95\u5DF2\u8FBE\u5230\u8BF7\u6C42\u6216\u65F6\u95F4\u4E0A\u9650\u3002"));
          }, timeout);
        })
      ]);
    } finally {
      if (timer !== void 0) clearTimeout(timer);
    }
  };
  var bootstrapJianbinCookie = async (state, ctx) => {
    assertCurrentSession(state);
    const jianbin = jianbinState(state);
    if (jianbin.cookie && jianbin.cookie.until > Date.now()) {
      return jianbin.cookie.value;
    }
    spendJianbin(ctx);
    const initiated = !jianbin.cookiePending;
    if (initiated) {
      const pending = (async () => {
        assertCurrentSession(state);
        let response;
        try {
          response = await requestWithTimeout(JIANBIN_BASE_URL, {
            method: "GET",
            headers: { Referer: JIANBIN_BASE_URL, "User-Agent": JIANBIN_USER_AGENT },
            responseType: "text",
            timeout: JIANBIN_BOOTSTRAP_TIMEOUT
          });
        } catch (error) {
          throwJianbinFailure(JIANBIN_BOOTSTRAP_FAILED_ERROR, error, JIANBIN_BOOTSTRAP_TIMEOUT);
        }
        assertCurrentSession(state);
        const status = Number(response?.status) || 0;
        if (status < 200 || status >= 300) throw jianbinHttpError(response, { bootstrap: true });
        const text = typeof response?.body === "string" ? response.body : "";
        const match = JIANBIN_COOKIE_PATTERN.exec(text);
        if (!match) {
          throw pluginError(
            JIANBIN_BOOTSTRAP_FAILED_ERROR,
            "\u714E\u997C\u9996\u9875\u6CA1\u6709\u8FD4\u56DE mk_visit Cookie\u3002"
          );
        }
        jianbin.cookie = { value: match[1], until: Date.now() + JIANBIN_COOKIE_TTL };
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
      if (!initiated && isHostCancellationError(error)) return bootstrapJianbinCookie(state, ctx);
      throw error;
    }
  };
  var jianbinResponseBody = (response) => {
    const status = Number(response?.status) || 0;
    if (status < 200 || status >= 300) {
      throw jianbinHttpError(response);
    }
    const body = parseLooseJson(response?.body);
    if (!isRecord(body)) {
      throw pluginError(JIANBIN_INVALID_RESPONSE_ERROR, "\u714E\u997C\u8FD4\u56DE\u7684\u4E0D\u662F\u6709\u6548 JSON \u5BF9\u8C61\u3002");
    }
    const code = Number(body.code);
    if (code === 403) {
      const error = pluginError("JIANBIN_HTTP_403", "\u714E\u997C\u62D2\u7EDD\u8BBF\u95EE\uFF08403\uFF09\u3002");
      error.status = 403;
      throw error;
    }
    if (code === 404) {
      throw pluginError(JIANBIN_NOT_FOUND_ERROR, "\u714E\u997C\u6CA1\u6709\u627E\u5230\u76F8\u5173\u4FE1\u606F\u3002");
    }
    if (code !== 200) {
      throw pluginError(
        JIANBIN_INVALID_RESPONSE_ERROR,
        `\u714E\u997C\u8FD4\u56DE\u9519\u8BEF\u7801 ${Number.isFinite(code) ? code : "invalid"}\u3002`
      );
    }
    return body;
  };
  var jianbinRequest = async (body, state, ctx, kind) => {
    assertCurrentSession(state);
    const cookie = await bootstrapJianbinCookie(state, ctx);
    assertCurrentSession(state);
    spendJianbin(ctx);
    const stepTimeout = kind === "bootstrap" ? JIANBIN_BOOTSTRAP_TIMEOUT : JIANBIN_SEARCH_TIMEOUT;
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
          Cookie: `mk_visit=${cookie}`
        },
        body,
        responseType: "json",
        timeout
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
  var jianbinCandidates = (body) => {
    const list = body?.data;
    if (!Array.isArray(list)) {
      throw pluginError(JIANBIN_INVALID_RESPONSE_ERROR, "\u714E\u997C\u8FD4\u56DE\u7684\u6B4C\u66F2\u5217\u8868\u7ED3\u6784\u65E0\u6548\u3002");
    }
    return list.filter(isRecord).map((item) => ({
      name: textOrEmpty(item.name),
      singer: textOrEmpty(item.artist),
      songid: typeof item.songid === "string" ? textOrEmpty(item.songid) : typeof item.songid === "number" && Number.isFinite(item.songid) ? String(item.songid) : "",
      url: textOrEmpty(item.url)
    })).filter((item) => item.name && item.songid && item.url);
  };
  var jianbinSearchByType = async (type, filter, input, state, ctx) => {
    const body = `input=${encodeURIComponent(input)}&filter=${filter}&type=${type}&page=1`;
    try {
      return jianbinCandidates(await jianbinRequest(body, state, ctx, "search"));
    } catch (error) {
      if (error?.code === JIANBIN_NOT_FOUND_ERROR) {
        splayer.log.debug(`\u714E\u997C\u641C\u7D22\u65E0\u7ED3\u679C\uFF1A${type} ${filter} ${input}`);
        return [];
      }
      if (!isJianbinForbidden(error)) throw error;
      if (ctx.forbiddenRetried) {
        throw pluginError(
          JIANBIN_FORBIDDEN_ERROR,
          "\u714E\u997C\u62D2\u7EDD\u8BBF\u95EE\uFF08HTTP 403\uFF09\uFF0C\u5237\u65B0 mk_visit \u4E00\u6B21\u540E\u4ECD\u88AB\u62D2\u7EDD\u3002"
        );
      }
      ctx.forbiddenRetried = true;
      const jianbin = jianbinState(state);
      if (jianbin.cookie?.value === error.jianbinCookie) jianbin.cookie = null;
      try {
        return jianbinCandidates(await jianbinRequest(body, state, ctx, "search"));
      } catch (retryError) {
        if (!isJianbinForbidden(retryError)) throw retryError;
        throw pluginError(
          JIANBIN_FORBIDDEN_ERROR,
          "\u714E\u997C\u62D2\u7EDD\u8BBF\u95EE\uFF08HTTP 403\uFF09\uFF0C\u5237\u65B0 mk_visit \u4E00\u6B21\u540E\u4ECD\u88AB\u62D2\u7EDD\u3002"
        );
      }
    }
  };
  var jianbinLookupById = async (searchType, id, state, ctx) => {
    const candidates = await jianbinSearchByType(searchType, "id", id, state, ctx);
    const hits = candidates.filter((candidate) => candidate.songid === id && candidate.name);
    if (!hits.length) {
      splayer.log.warn(`\u714E\u997C ID \u76F4\u67E5\u6CA1\u6709\u8FD4\u56DE ${id} \u5BF9\u5E94\u7684\u6B4C\u66F2\u3002`);
    }
    return hits;
  };
  var jianbinResolveCandidate = (candidate, apiType) => {
    const raw = textOrEmpty(candidate?.url);
    let url;
    try {
      url = new URL(raw, JIANBIN_BASE_URL);
    } catch {
      throw pluginError(JIANBIN_INVALID_CANDIDATE_ERROR, "\u714E\u997C\u8FD4\u56DE\u7684\u64AD\u653E\u5730\u5740\u4E0D\u662F\u6709\u6548 URL\u3002");
    }
    const params = url.searchParams;
    const t = Number(params.get("t"));
    const valid = url.protocol === "https:" && url.host === "www.jbsou.cn" && url.pathname === "/api.php" && params.get("get") === "url" && params.get("type") === JIANBIN_API_TYPES[apiType] && params.get("id") === candidate.songid && Boolean(params.get("sign")) && Number.isInteger(t) && t > 0;
    if (!valid) {
      throw pluginError(
        JIANBIN_INVALID_CANDIDATE_ERROR,
        `\u714E\u997C\u8FD4\u56DE\u7684\u64AD\u653E\u5730\u5740\u4E0D\u7B26\u5408\u9884\u671F\uFF08${redactSensitiveData(raw)}\uFF09\u3002`
      );
    }
    return {
      url: url.toString(),
      expire: (t + JIANBIN_SIGN_TTL_SECONDS) * 1e3 - JIANBIN_EXPIRY_MARGIN,
      quality: "hq"
    };
  };
  var jianbinMatchesTrack = async (searchType, track, state, ctx) => {
    const title = textOrEmpty(track.name).slice(0, SEARCH_KEYWORD_MAX_LENGTH);
    if (!title || !splitArtists(track.singer).length) return [];
    const candidates = await jianbinSearchByType(searchType, "name", title, state, ctx);
    return candidates.filter((candidate) => trackMatcher.score(track, candidate, { requireSinger: true }) === 2);
  };
  var resolveJianbinCandidates = async (candidates, searchType, state, ctx) => {
    const limit = state.config.economyMode ? 1 : CROSS_PLATFORM_MAX_CANDIDATES;
    let attempted = 0;
    for (const candidate of candidates) {
      try {
        const resolution = jianbinResolveCandidate(candidate, searchType);
        if (attempted >= limit) break;
        attempted += 1;
        const cached = readJianbinCached(state, searchType, candidate.songid);
        if (cached) {
          splayer.log.debug(`\u714E\u997C\u590D\u7528\u7F13\u5B58\uFF1A${searchType} ${candidate.songid}`);
          return { ...cached };
        }
        if (state.config.verifyDelivery) {
          if (readCache(state.probes, resolution.url) === void 0) spendJianbin(ctx);
          const unusable = await probeDelivery(
            resolution.url,
            state,
            Math.min(ctx.stageDeadline, ctx.deadline),
            { strict: true }
          );
          if (unusable) throw pluginError(JIANBIN_DELIVERY_UNUSABLE_ERROR, unusable);
        }
        writeJianbinCached(state, searchType, candidate.songid, resolution);
        splayer.log.debug(`\u714E\u997C ${searchType} \u547D\u4E2D\u5019\u9009 ${candidate.songid}\u3002`);
        return resolution;
      } catch (error) {
        if (isFallbackTermination(error) || isJianbinBudgetError(error) || isJianbinServiceError(error)) {
          throw error;
        }
        logFallbackCandidateFailure(jianbinProvider, candidate.songid, error);
      }
    }
    return null;
  };
  var resolveJianbinSameType = async (policy, track, id, state, ctx) => {
    ctx.stageDeadline = Math.min(ctx.deadline, Date.now() + JIANBIN_SAME_TYPE_DEADLINE);
    const { searchType } = policy;
    if (policy.idPattern.test(String(id))) {
      const cached = readJianbinCached(state, searchType, String(id));
      if (cached) {
        splayer.log.debug(`\u714E\u997C\u590D\u7528\u7F13\u5B58\uFF1A${searchType} ${id}`);
        return { ...cached };
      }
      return resolveJianbinCandidates(
        await jianbinLookupById(searchType, String(id), state, ctx),
        searchType,
        state,
        ctx
      );
    }
    return resolveJianbinCandidates(
      await jianbinMatchesTrack(searchType, track, state, ctx),
      searchType,
      state,
      ctx
    );
  };
  var resolveJianbinCrossType = async (policy, track, state, ctx) => {
    ctx.stageDeadline = Math.min(ctx.deadline, Date.now() + JIANBIN_CROSS_TYPE_DEADLINE);
    for (const searchType of policy.crossTypes) {
      const result = await resolveJianbinCandidates(
        await jianbinMatchesTrack(searchType, track, state, ctx),
        searchType,
        state,
        ctx
      );
      if (result) return result;
    }
    return null;
  };
  var jianbinProvider = {
    id: JIANBIN_CHANNEL_KEY,
    name: "\u714E\u997C",
    stages: ["same", "cross"],
    enabled(state, task) {
      if (!state.config.jianbinFallback || !JIANBIN_POLICIES[task.source]) return false;
      if (task.stage === "same") return true;
      return Boolean(state.config.crossPlatformFallback) && Boolean(textOrEmpty(task.track?.name));
    },
    createState: createJianbinState,
    async attempt(task, ctx) {
      const { state } = ctx;
      const policy = JIANBIN_POLICIES[task.source];
      const cooldownSeconds = coolingDownChannel(state, JIANBIN_CHANNEL_KEY);
      if (cooldownSeconds > 0) {
        const cooldownError = pluginError(
          JIANBIN_RATE_LIMITED_ERROR,
          `\u714E\u997C\u514D\u8D39\u6E90\u6545\u969C\u51B7\u5374\u4E2D\uFF08\u8FD8\u5269 ${cooldownSeconds} \u79D2\uFF09\uFF0C\u672A\u53D1\u8D77\u8BF7\u6C42\u3002`
        );
        splayer.log.warn(cooldownError.message);
        return null;
      }
      ctx.attempted = true;
      const result = task.stage === "same" ? await resolveJianbinSameType(policy, task.track, task.id, state, ctx) : await resolveJianbinCrossType(policy, task.track, state, ctx);
      if (result) {
        splayer.log.info(
          `\u300A${textOrEmpty(task.track.name) || task.id}\u300B\u5DF2\u7531\u714E\u997C\u514D\u8D39\u6E90\u89E3\u6790\uFF08\u6765\u6E90 ${task.source}\uFF09\uFF0C\u4EA4\u4ED8\u97F3\u8D28 ${result.quality}\u3002`
        );
      }
      return result;
    },
    classify: classifyJianbinError,
    noteFailure: noteJianbinFailure
  };
  var fallbackProviders = [jianbinProvider];
  var createFallbackContext = (state, deadline) => ({
    state,
    deadline,
    stageDeadline: deadline,
    budget: {
      remaining: state.config.economyMode ? 3 : JIANBIN_REQUEST_BUDGET,
      deadline
    },
    forbiddenRetried: false,
    attempted: false
  });
  var logFallbackCandidateFailure = (provider, candidateId, error) => splayer.log.warn(
    `${provider.name}\u5019\u9009\uFF08${candidateId}\uFF09\u4E0D\u53EF\u7528\uFF1A${redactSensitiveData(error?.message ?? error)}`
  );
  var runFallbackStage = async (stage, task, ctx) => {
    for (const provider of fallbackProviders) {
      if (!provider.stages.includes(stage)) continue;
      const providerTask = { stage, ...task };
      if (!provider.enabled(ctx.state, providerTask)) continue;
      try {
        const result = await provider.attempt(providerTask, ctx);
        if (result) return result;
      } catch (error) {
        const kind = provider.classify(error);
        if (kind === "terminal") throw error;
        if (kind === "service") {
          provider.noteFailure(ctx.state, error);
          splayer.log.warn(
            `${provider.name}\u514D\u8D39\u6E90\u515C\u5E95\u5931\u8D25\uFF1A${redactSensitiveData(error?.message ?? error)}`
          );
        } else if (kind === "candidate") {
          logFallbackCandidateFailure(provider, error?.candidateId, error);
        } else {
          throw pluginError(
            "FALLBACK_CLASSIFY_INVALID",
            `\u515C\u5E95 provider ${provider.id} \u8FD4\u56DE\u4E86\u672A\u77E5\u7684\u5931\u8D25\u5206\u7C7B\uFF1A${String(kind)}\u3002`
          );
        }
      }
    }
    return null;
  };
  var createResolutionCore = () => {
    const sharePending = async (state, map, key, operation) => {
      if (!state.config.smartCache) return operation();
      const existing = map.get(key);
      if (existing) return existing;
      if (map.size >= CACHE_LIMIT) return operation();
      const pending = Promise.resolve().then(operation);
      map.set(key, pending);
      try {
        return await pending;
      } finally {
        if (map.get(key) === pending) map.delete(key);
      }
    };
    const assertRateLimit = (state) => {
      const remaining = remainingSeconds(state.rateLimitUntil);
      if (remaining > 0) {
        throw pluginError(
          RATE_LIMIT_ERROR,
          `ChKSz \u8BF7\u6C42\u53D7\u9650\uFF1A\u8BF7\u5728 ${remaining} \u79D2\u540E\u518D\u8BD5\u3002`
        );
      }
    };
    const noteRateLimit = (state, error) => {
      if (Number(error?.status) !== 429) return;
      const retryAfter = Number(error?.retryAfterSeconds);
      const seconds = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : RATE_LIMIT_COOLDOWN / 1e3;
      const until = Date.now() + Math.min(seconds * 1e3, MAX_RATE_LIMIT_COOLDOWN);
      state.rateLimitUntil = Math.max(state.rateLimitUntil, until);
    };
    const isUpstreamUnavailableError = (error) => [502, 503, 504].includes(Number(error?.status));
    const canDirectSearch = (state, source) => Boolean(getSourcePolicy(source).directSearch) && Boolean(state?.config.directSearchFallback);
    const coolingDownPlatform = (state, source) => coolingDownChannel(state, source) || (canDirectSearch(state, source) ? 0 : coolingDown(state.searchCooldowns, source));
    const noteChannelFailure = (state, source, error) => {
      if (!isUpstreamUnavailableError(error)) return;
      state.channelCooldowns.set(source, Date.now() + cooldownMillis(error, CHANNEL_COOLDOWN));
    };
    const isSearchNotFoundError = (error) => error?.code === "CHKSZ_HTTP_404" && !isUnavailableQualityError(error);
    const noteSearchOutcome = (state, source, keyword, error) => {
      if (!error) {
        state.searchFailures.delete(source);
        state.searchCooldowns.delete(source);
        return;
      }
      if (isUpstreamUnavailableError(error)) {
        state.searchCooldowns.set(source, Date.now() + cooldownMillis(error, CHANNEL_COOLDOWN));
        return;
      }
      if (!isSearchNotFoundError(error)) return;
      const keywords = state.searchFailures.get(source) ?? /* @__PURE__ */ new Set();
      keywords.add(keyword);
      state.searchFailures.set(source, keywords);
      if (keywords.size >= SEARCH_OUTAGE_THRESHOLD) {
        state.searchFailures.delete(source);
        state.searchCooldowns.set(source, Date.now() + CHANNEL_COOLDOWN);
      }
    };
    const trackUnavailableKey = (source, id) => `${source}:${String(id)}`;
    const readUnavailableTrack = (state, source, id) => {
      const key = trackUnavailableKey(source, id);
      const entry = state.unavailableTracks.get(key);
      if (!entry) return void 0;
      if (entry.until <= Date.now()) {
        state.unavailableTracks.delete(key);
        return void 0;
      }
      return entry.error;
    };
    const rememberUnavailableTrack = (state, source, id, error) => {
      if (!state.config.smartCache) return;
      const key = trackUnavailableKey(source, id);
      state.unavailableTracks.delete(key);
      while (state.unavailableTracks.size >= CACHE_LIMIT) {
        state.unavailableTracks.delete(state.unavailableTracks.keys().next().value);
      }
      state.unavailableTracks.set(key, {
        error,
        until: Date.now() + TRACK_UNAVAILABLE_TTL
      });
    };
    const buildApiUrl = (endpoint, params, apiKey) => {
      const url = new URL(`${API_BASE_URL}${endpoint}`);
      for (const [key, value] of Object.entries({
        ...params,
        apikey: apiKey
      })) {
        if (value !== void 0 && value !== null && value !== "") {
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
        if (isRecord(value) && typeof value.message === "string" && value.message.trim()) {
          return value.message.trim();
        }
      }
      return "";
    };
    const throwHttpError = (response) => {
      const status = Number(response?.status) || 0;
      const bodyMessage = redactSensitiveData(getBodyMessage(response?.body));
      const parts = [`ChKSz \u8BF7\u6C42\u5931\u8D25\uFF08HTTP ${status}\uFF09`];
      if (bodyMessage) parts.push(bodyMessage);
      const retryAfter = getHeader(response?.headers, "retry-after");
      if (retryAfter && status === 429) {
        parts.push(`\u8BF7\u5728 ${redactSensitiveData(retryAfter)} \u79D2\u540E\u518D\u8BD5`);
      }
      if (status === 402 || status === 429) {
        const free = getHeader(response?.headers, "x-quota-free-remaining");
        const paid = getHeader(response?.headers, "x-quota-paid-remaining");
        if (free !== "" || paid !== "") {
          parts.push(
            `\u514D\u8D39\u989D\u5EA6\u5269\u4F59 ${redactSensitiveData(free || "?")}\uFF0C\u4ED8\u8D39\u989D\u5EA6\u5269\u4F59 ${redactSensitiveData(paid || "?")}`
          );
        }
      }
      const code = status > 0 ? `CHKSZ_HTTP_${status}` : "CHKSZ_HTTP_ERROR";
      const error = pluginError(code, parts.join("\uFF1A"));
      error.status = status;
      const retryAfterSeconds = Number(retryAfter);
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
      const prefix = isHttpStatus ? `ChKSz \u8BF7\u6C42\u5931\u8D25\uFF08HTTP ${apiCode}\uFF09` : `ChKSz \u8FD4\u56DE\u9519\u8BEF\u7801 ${apiCode}`;
      const code = isHttpStatus ? `CHKSZ_HTTP_${apiCode}` : `CHKSZ_API_${apiCode}`;
      const error = pluginError(code, bodyMessage ? `${prefix}\uFF1A${bodyMessage}` : prefix);
      error.status = apiCode;
      throw error;
    };
    const isUnavailableQualityError = (error) => error?.code === "CHKSZ_HTTP_404" && /music url not found\s*,\s*song may be unavailable at this quality level/i.test(
      error.message || ""
    );
    const isOperationalError = (error) => error?.code === NETWORK_ERROR || isRequestTimeoutError(error);
    const isProviderError = (error) => /^CHKSZ_(HTTP(?:_\d{3}|_ERROR)|API_|INVALID_RESPONSE)/.test(
      String(error?.code)
    );
    const performRequestJson = async (endpoint, params, { budget, deadline, state }) => {
      let timeout = REQUEST_TIMEOUT;
      let timeoutCode = REQUEST_TIMEOUT_ERROR;
      const remainingResolutionTime = Number.isFinite(deadline) ? deadline - Date.now() : Infinity;
      if (remainingResolutionTime <= 0) {
        throw pluginError(
          RESOLUTION_TIMEOUT_ERROR,
          "SPlayer \u64AD\u653E\u5730\u5740\u89E3\u6790\u5DF2\u8FBE\u5230\u65F6\u95F4\u4E0A\u9650\u3002"
        );
      }
      if (budget) {
        const remainingTime = budget.deadline - Date.now();
        if (budget.remaining <= 0 || remainingTime <= 0) {
          throw pluginError(
            CROSS_PLATFORM_LIMIT_ERROR,
            "ChKSz \u8DE8\u5E73\u53F0\u515C\u5E95\u5DF2\u8FBE\u5230\u8BF7\u6C42\u6216\u65F6\u95F4\u4E0A\u9650\u3002"
          );
        }
        budget.remaining -= 1;
        timeout = Math.max(1, Math.min(REQUEST_TIMEOUT, remainingTime));
        timeoutCode = CROSS_PLATFORM_LIMIT_ERROR;
      }
      if (Number.isFinite(remainingResolutionTime)) {
        if (remainingResolutionTime < timeout) {
          timeoutCode = RESOLUTION_TIMEOUT_ERROR;
        }
        timeout = Math.max(1, Math.min(timeout, remainingResolutionTime));
      }
      const requestUrl = buildApiUrl(endpoint, params, state.apiKey);
      const requestOptions = {
        method: "GET",
        responseType: "json",
        timeout
      };
      let response;
      try {
        response = await requestWithTimeout(requestUrl, requestOptions, timeoutCode);
      } catch (error) {
        if (isHostCancellationError(error)) {
          const code = typeof error?.code === "string" && error.code ? error.code : "PLUGIN_CANCELLED";
          throw pluginError(
            code,
            redactSensitiveData(error?.message ?? "SPlayer \u5DF2\u53D6\u6D88\u8BF7\u6C42\u3002")
          );
        }
        if (isRequestTimeoutError(error) || isResolutionTimeoutError(error) || isCrossPlatformLimitError(error)) {
          throw error;
        }
        if (isHostRequestTimeoutError(error)) {
          const hostTimeoutCode = timeoutCode === RESOLUTION_TIMEOUT_ERROR && Number.isFinite(deadline) && Date.now() >= deadline ? RESOLUTION_TIMEOUT_ERROR : timeoutCode === CROSS_PLATFORM_LIMIT_ERROR && budget && Date.now() >= budget.deadline ? CROSS_PLATFORM_LIMIT_ERROR : REQUEST_TIMEOUT_ERROR;
          throw pluginError(
            hostTimeoutCode,
            hostTimeoutCode === RESOLUTION_TIMEOUT_ERROR ? "SPlayer \u64AD\u653E\u5730\u5740\u89E3\u6790\u5DF2\u8FBE\u5230\u65F6\u95F4\u4E0A\u9650\u3002" : hostTimeoutCode === CROSS_PLATFORM_LIMIT_ERROR ? "ChKSz \u8DE8\u5E73\u53F0\u515C\u5E95\u5DF2\u8FBE\u5230\u8BF7\u6C42\u6216\u65F6\u95F4\u4E0A\u9650\u3002" : `ChKSz \u8BF7\u6C42\u8D85\u8FC7 ${timeout} \u6BEB\u79D2\u3002`
          );
        }
        throw pluginError(
          NETWORK_ERROR,
          `ChKSz \u7F51\u7EDC\u8BF7\u6C42\u5931\u8D25\uFF1A${redactSensitiveData(error?.message ?? error)}`
        );
      }
      if (!response || Number(response.status) < 200 || Number(response.status) >= 300) {
        throwHttpError(response);
      }
      if (!isRecord(response.body)) {
        throw pluginError(
          "CHKSZ_INVALID_RESPONSE",
          "ChKSz \u8FD4\u56DE\u7684\u4E0D\u662F\u6709\u6548 JSON \u5BF9\u8C61\u3002"
        );
      }
      throwApiError(response.body);
      return response.body;
    };
    const requestKey = (endpoint, params) => JSON.stringify([
      endpoint,
      Object.entries(params).sort(([left], [right]) => left.localeCompare(right))
    ]);
    const isTierUnavailable = (error) => isUnavailableQualityError(error) || error?.code === DELIVERY_UNUSABLE_ERROR;
    const hasActionMetadata = (body, action) => {
      const fields = action === "musicLyric" ? ["lyric", "lrc", "awlyric", "yrc", "qrc", "krc"] : ["cover", "coverUrl", "pic", "picUrl", "albumCover"];
      const text = extractTextField(body, fields);
      return Boolean(text) && (action === "musicLyric" || /^https?:\/\//i.test(text));
    };
    const requestJson = async (endpoint, params, context = {}) => {
      const state = context.state ?? getSession();
      assertCurrentSession(state);
      if (Number.isFinite(context.deadline) && Date.now() >= context.deadline) {
        throw pluginError(RESOLUTION_TIMEOUT_ERROR, "SPlayer \u64AD\u653E\u5730\u5740\u89E3\u6790\u5DF2\u8FBE\u5230\u65F6\u95F4\u4E0A\u9650\u3002");
      }
      if (context.budget && Date.now() >= context.budget.deadline) {
        throw pluginError(CROSS_PLATFORM_LIMIT_ERROR, "ChKSz \u8DE8\u5E73\u53F0\u515C\u5E95\u5DF2\u8FBE\u5230\u8BF7\u6C42\u6216\u65F6\u95F4\u4E0A\u9650\u3002");
      }
      const key = requestKey(endpoint, params);
      const cached = state.config.smartCache && readCache(state.responses, key);
      if (cached && (cached.error || !context.action || hasActionMetadata(cached.body, context.action))) {
        splayer.log.debug(`ChKSz \u590D\u7528\u7F13\u5B58\uFF1A${endpoint}`);
        if (cached.error) throw cached.error;
        return cached.body;
      }
      let body;
      try {
        assertRateLimit(state);
        body = await performRequestJson(endpoint, params, { ...context, state });
      } catch (error) {
        noteRateLimit(state, error);
        if (state.config.smartCache && isUnavailableQualityError(error)) {
          writeCache(state.responses, key, { error }, Date.now() + UNAVAILABLE_TTL);
        }
        throw error;
      }
      assertCurrentSession(state);
      if (state.config.smartCache) {
        if (params.msg || params.keyword) {
          const hasSearchShape = [body, body?.data, body?.result].some(
            (value) => Array.isArray(value) || Array.isArray(value?.list)
          );
          if (hasSearchShape) {
            const ttl = extractCandidates(body).length ? CACHE_TTL : UNAVAILABLE_TTL;
            writeCache(state.responses, key, { body }, Date.now() + ttl);
          }
        } else {
          const expiry = extractExpiry(body);
          if (extractUrl(body) && expiry) {
            writeCache(state.responses, key, { body }, Math.min(expiry - URL_EXPIRY_MARGIN, Date.now() + CACHE_TTL));
          }
          for (const [source, policy] of Object.entries(SOURCE_POLICIES)) {
            if (policy.playback.endpoint === endpoint && params[policy.identity.idParameter] != null) {
              writeCache(state.metadata, JSON.stringify([source, String(params[policy.identity.idParameter])]), body, Date.now() + CACHE_TTL);
            }
          }
        }
      }
      return body;
    };
    const extractUrl = (body) => {
      const candidates = [
        body?.url,
        body?.data?.url,
        body?.result?.url,
        typeof body?.data === "string" ? body.data : void 0,
        typeof body?.result === "string" ? body.result : void 0
      ];
      const url = candidates.find(
        (value) => typeof value === "string" && value.trim()
      );
      if (!url) return "";
      const trimmed = url.trim();
      return /^https?:\/\//i.test(trimmed) ? trimmed : "";
    };
    const normaliseExpiry = (value) => {
      const number = typeof value === "number" ? value : Number(value);
      if (!Number.isFinite(number) || number <= 0) return void 0;
      const expiry = number < 1e12 ? number * 1e3 : number;
      return expiry > Date.now() ? expiry : void 0;
    };
    const extractExpiry = (body) => {
      for (const container of [body, body?.data, body?.result]) {
        if (!isRecord(container)) continue;
        for (const key of ["expire", "expiresAt", "expires_at", "urlExpire"]) {
          const expiry = normaliseExpiry(container[key]);
          if (expiry) return expiry;
        }
      }
      return void 0;
    };
    const readServedQuality = (body) => {
      for (const container of [body, body?.data, body?.result]) {
        if (!isRecord(container)) continue;
        for (const key of ["level", "bitrate", "format"]) {
          const logical = NATIVE_QUALITY_LEVELS[textOrEmpty(container[key]).toLowerCase()];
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
          message ? `ChKSz \u672A\u8FD4\u56DE\u64AD\u653E\u5730\u5740\uFF1A${message}` : "ChKSz \u672A\u8FD4\u56DE\u64AD\u653E\u5730\u5740\u3002"
        );
      }
      const result = { url };
      const expire = extractExpiry(body);
      if (expire) result.expire = expire;
      return result;
    };
    const selectQualityCandidates = (policy, requestedQuality, config = {}) => {
      const { economyMode = false, playableFirst = true } = config;
      const logicalQualities = economyMode ? [requestedQuality, "lq"] : policy.playback.qualityFallbacks?.[requestedQuality] ?? [requestedQuality];
      const attemptedNativeQualities = /* @__PURE__ */ new Set();
      const { qualityValues } = policy.playback;
      const candidates = logicalQualities.flatMap(
        (candidateQuality) => [
          qualityValues[candidateQuality],
          ...economyMode ? [] : policy.playback.qualityAlternatives?.[candidateQuality] ?? []
        ].map((nativeQuality) => ({ candidateQuality, nativeQuality }))
      ).filter(({ nativeQuality }) => {
        if (attemptedNativeQualities.has(nativeQuality)) return false;
        attemptedNativeQualities.add(nativeQuality);
        return true;
      });
      if (!playableFirst || economyMode) return candidates;
      return [
        ...candidates.filter(({ nativeQuality }) => !MASTER_TIER_LEVELS.has(nativeQuality)),
        ...candidates.filter(({ nativeQuality }) => MASTER_TIER_LEVELS.has(nativeQuality))
      ];
    };
    const resolveOnPlatform = async (source, quality, id, requestContext = {}) => {
      const { policy, requestedQuality } = buildTrackParams(source, id, quality);
      const state = requestContext.state;
      const remembered = state ? readUnavailableTrack(state, source, id) : void 0;
      if (remembered) throw remembered;
      const economyMode = state?.config.economyMode;
      const qualityCandidates = selectQualityCandidates(policy, requestedQuality, state?.config);
      let body;
      let resolvedQuality = requestedQuality;
      for (const [index, { candidateQuality, nativeQuality }] of qualityCandidates.entries()) {
        const { params } = buildTrackParams(source, id, candidateQuality, nativeQuality);
        try {
          body = await requestJson(policy.playback.endpoint, params, requestContext);
          if (state?.config.verifyDelivery) {
            const candidateUrl = extractUrl(body);
            if (candidateUrl) {
              const unusable = await probeDelivery(candidateUrl, state, requestContext.deadline);
              if (unusable) throw pluginError(DELIVERY_UNUSABLE_ERROR, unusable);
            }
          }
          resolvedQuality = candidateQuality;
          break;
        } catch (error) {
          const hasFallback = index < qualityCandidates.length - 1;
          if (!hasFallback && state && !economyMode && isUnavailableQualityError(error)) {
            rememberUnavailableTrack(state, source, id, error);
          }
          if (!hasFallback || !isTierUnavailable(error)) throw error;
        }
      }
      const result = normalisePlaybackResponse(body);
      result.quality = readServedQuality(body) || resolvedQuality;
      return { result, body };
    };
    const extractCandidates = (body) => {
      for (const container of [body, body?.data, body?.result]) {
        if (Array.isArray(container)) return container;
        if (Array.isArray(container?.list)) return container.list;
      }
      return [];
    };
    const extractTrackDetails = (body) => {
      for (const container of [body, body?.data, body?.result]) {
        if (!isRecord(container)) continue;
        const details = {};
        for (const key of ["name", "singer", "artist", "artists", "interval", "duration"]) {
          if (container[key] !== void 0 && container[key] !== null && container[key] !== "") {
            details[key] = container[key];
          }
        }
        if (!details.singer) {
          const singer = textOrEmpty(details.artist || details.artists);
          if (singer) details.singer = singer;
        }
        if (Object.keys(details).length > 0) return details;
      }
      return {};
    };
    const normaliseCandidate = (candidate) => {
      if (!isRecord(candidate) || textOrEmpty(candidate.singer)) return candidate;
      const singer = textOrEmpty(candidate.artist || candidate.artists);
      return singer ? { ...candidate, singer } : candidate;
    };
    const performDirectSearch = async (source, keyword, { budget, deadline, state } = {}) => {
      const { directSearch } = getSourcePolicy(source);
      if (state) assertCurrentSession(state);
      const cacheKey = requestKey(directSearch.cacheVersion, { keyword });
      const assertSearchDeadline = () => {
        if (Number.isFinite(deadline) && Date.now() >= deadline) {
          throw pluginError(RESOLUTION_TIMEOUT_ERROR, "SPlayer \u64AD\u653E\u5730\u5740\u89E3\u6790\u5DF2\u8FBE\u5230\u65F6\u95F4\u4E0A\u9650\u3002");
        }
        if (budget && Date.now() >= budget.deadline) {
          throw pluginError(CROSS_PLATFORM_LIMIT_ERROR, "ChKSz \u8DE8\u5E73\u53F0\u515C\u5E95\u5DF2\u8FBE\u5230\u8BF7\u6C42\u6216\u65F6\u95F4\u4E0A\u9650\u3002");
        }
      };
      assertSearchDeadline();
      if (state?.config.smartCache) {
        const cached = readCache(state.responses, cacheKey);
        if (cached?.candidates) return cached.candidates;
      }
      const cooldown = state ? coolingDown(state.directSearchCooldowns, source) : 0;
      if (cooldown > 0) {
        throw pluginError(DIRECT_SEARCH_ERROR, `${directSearch.name}\u6545\u969C\u51B7\u5374\u4E2D\uFF08${cooldown} \u79D2\uFF09\uFF0C\u672A\u53D1\u8D77\u8BF7\u6C42\u3002`);
      }
      let timeout = DIRECT_SEARCH_TIMEOUT;
      let timeoutCode = REQUEST_TIMEOUT_ERROR;
      if (budget) {
        const remaining = budget.deadline - Date.now();
        if (remaining <= 0) {
          throw pluginError(CROSS_PLATFORM_LIMIT_ERROR, "ChKSz \u8DE8\u5E73\u53F0\u515C\u5E95\u5DF2\u8FBE\u5230\u8BF7\u6C42\u6216\u65F6\u95F4\u4E0A\u9650\u3002");
        }
        if (remaining <= timeout) {
          timeout = remaining;
          timeoutCode = CROSS_PLATFORM_LIMIT_ERROR;
        }
      }
      if (Number.isFinite(deadline)) {
        const remaining = deadline - Date.now();
        if (remaining <= 0) {
          throw pluginError(RESOLUTION_TIMEOUT_ERROR, "SPlayer \u64AD\u653E\u5730\u5740\u89E3\u6790\u5DF2\u8FBE\u5230\u65F6\u95F4\u4E0A\u9650\u3002");
        }
        if (remaining < timeout) {
          timeout = remaining;
          timeoutCode = RESOLUTION_TIMEOUT_ERROR;
        }
      }
      let response;
      try {
        response = await requestWithTimeout(
          directSearch.endpoint,
          {
            ...directSearch.request(keyword),
            responseType: "json",
            timeout: Math.max(1, timeout)
          },
          timeoutCode
        );
      } catch (error) {
        if (isHostCancellationError(error) || isResolutionTimeoutError(error) || isCrossPlatformLimitError(error)) {
          throw error;
        }
        if (state) assertCurrentSession(state);
        assertSearchDeadline();
        throw pluginError(
          DIRECT_SEARCH_ERROR,
          `${directSearch.name}\u8BF7\u6C42\u5931\u8D25\uFF1A${redactSensitiveData(error?.message ?? error)}`
        );
      }
      if (state) assertCurrentSession(state);
      assertSearchDeadline();
      const status = Number(response?.status) || 0;
      if (status < 200 || status >= 300) {
        throw pluginError(DIRECT_SEARCH_ERROR, `${directSearch.name}\u8FD4\u56DE HTTP ${status}\u3002`);
      }
      const body = parseLooseJson(response?.body);
      if (!body) {
        throw pluginError(DIRECT_SEARCH_ERROR, `${directSearch.name}\u8FD4\u56DE\u7684\u4E0D\u662F\u6709\u6548 JSON\u3002`);
      }
      const candidates = directSearch.candidates(body);
      if (state?.config.smartCache) {
        writeCache(
          state.responses,
          cacheKey,
          { candidates },
          Date.now() + (candidates.length ? CACHE_TTL : UNAVAILABLE_TTL)
        );
      }
      return candidates;
    };
    const isSearchTermination = (error) => isHostCancellationError(error) || isResolutionTimeoutError(error) || isCrossPlatformLimitError(error) || isAccountError(error);
    const searchCandidates = async (source, keyword, requestContext = {}) => {
      const policy = getSourcePolicy(source);
      const { search, directSearch } = policy;
      const state = requestContext.state;
      const useDirect = canDirectSearch(state, source);
      const searchCooldown = state ? coolingDown(state.searchCooldowns, source) : 0;
      let providerError;
      if (searchCooldown > 0) {
        providerError = pluginError(
          CHANNEL_COOLDOWN_ERROR,
          `${policy.name}\u641C\u7D22\u901A\u9053\u6545\u969C\u51B7\u5374\u4E2D\uFF08${searchCooldown} \u79D2\uFF09\uFF0C\u672A\u53D1\u8D77\u8BF7\u6C42\u3002`
        );
        if (!useDirect) throw providerError;
        splayer.log.warn(providerError.message);
      } else {
        try {
          const body = await requestJson(
            search.endpoint,
            { ...search.params, [search.keywordParameter]: keyword },
            requestContext
          );
          if (state) noteSearchOutcome(state, source, keyword);
          const candidates = extractCandidates(body);
          if (candidates.length || !useDirect) return candidates;
        } catch (error) {
          if (isSearchTermination(error)) throw error;
          if (state) noteSearchOutcome(state, source, keyword, error);
          if (!useDirect || !(isProviderError(error) || isOperationalError(error))) throw error;
          providerError = error;
        }
      }
      try {
        const candidates = await performDirectSearch(source, keyword, requestContext);
        splayer.log.info(
          `${policy.name}\u641C\u7D22${providerError ? `\u5931\u8D25\uFF08${providerError.message}\uFF09` : "\u6CA1\u6709\u7ED3\u679C"}\uFF0C${directSearch.name}\u8FD4\u56DE ${candidates.length} \u4E2A\u5019\u9009\u3002`
        );
        return candidates;
      } catch (error) {
        if (isSearchTermination(error)) throw error;
        if (state) {
          assertCurrentSession(state);
          if (!coolingDown(state.directSearchCooldowns, source)) {
            state.directSearchCooldowns.set(source, Date.now() + CHANNEL_COOLDOWN);
          }
        }
        const message = redactSensitiveData(error?.message ?? error);
        splayer.log.warn(message);
        throw pluginError(
          providerError && providerError.code !== CHANNEL_COOLDOWN_ERROR ? providerError.code : DIRECT_SEARCH_ERROR,
          `${providerError?.message ?? `${policy.name}\u641C\u7D22\u6CA1\u6709\u7ED3\u679C`}\uFF1B${message}`
        );
      }
    };
    const findMatchingTracks = async (source, track, requestContext = {}, matchOptions = {}) => {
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
      return matches.sort((left, right) => right.score - left.score).slice(0, requestContext.state?.config.economyMode ? 1 : CROSS_PLATFORM_MAX_CANDIDATES).map(({ candidate, id }) => ({ candidate, id }));
    };
    const resolveAcrossPlatforms = async (policy, quality, track, deadline, state, primaryError) => {
      const budget = {
        remaining: state.config.economyMode ? 4 : CROSS_PLATFORM_REQUEST_BUDGET,
        deadline: Math.min(deadline, Date.now() + CROSS_PLATFORM_TIME_BUDGET)
      };
      const requestContext = { budget, deadline, state };
      const attempts = [];
      let firstRecoverableError;
      let completedSearch = false;
      const rememberRecoverableError = (error) => {
        if (!firstRecoverableError && (isOperationalError(error) || isProviderError(error) || error?.code === DIRECT_SEARCH_ERROR)) {
          firstRecoverableError = error;
        }
      };
      for (const targetSource of policy.crossPlatform.sources) {
        const targetPolicy = getSourcePolicy(targetSource);
        const cooldownSeconds = coolingDownPlatform(state, targetSource);
        if (cooldownSeconds > 0) {
          attempts.push({ name: targetPolicy.name, outcome: "cooldown", cooldownSeconds });
          splayer.log.warn(
            `${targetPolicy.name} \u4E0A\u6E38\u6545\u969C\u51B7\u5374\u4E2D\uFF0C${cooldownSeconds} \u79D2\u5185\u8DF3\u8FC7\u300A${track.name}\u300B\u7684\u8DE8\u5E73\u53F0\u5339\u914D\u3002`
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
            requireDuration: targetSource !== "wy" && trackHasDuration
          };
          const searchMatchOptions = {
            requireDurationForRelaxed: matchOptions.requireDurationForRelaxed
          };
          const matches = await findMatchingTracks(
            targetSource,
            track,
            requestContext,
            searchMatchOptions
          );
          completedSearch = true;
          attempts.push({
            name: targetPolicy.name,
            outcome: matches.length ? "candidates" : "no-match"
          });
          for (const { candidate, id } of matches) {
            try {
              const resolution = await resolveOnPlatform(
                targetSource,
                quality,
                id,
                requestContext
              );
              const details = extractTrackDetails(resolution.body);
              const resolvedCandidate = {
                ...candidate,
                ...details
              };
              if (targetSource === "tx" && matchOptions.requireDuration && parseDurationSeconds(details.interval ?? details.duration) <= 0) {
                splayer.log.warn(
                  `${targetPolicy.name} \u5019\u9009\uFF08${id}\uFF09\u8BE6\u60C5\u7F3A\u5C11\u6709\u6548\u65F6\u957F\uFF0C\u8DF3\u8FC7\u300A${track.name}\u300B\u3002`
                );
                continue;
              }
              if (trackMatcher.score(track, resolvedCandidate, matchOptions) <= 0) {
                splayer.log.warn(
                  `${targetPolicy.name} \u5019\u9009\uFF08${id}\uFF09\u672A\u901A\u8FC7\u300A${track.name}\u300B\u7684\u65F6\u957F\u6821\u9A8C\u3002`
                );
                continue;
              }
              splayer.log.info(
                `\u300A${track.name}\u300B\u5728${policy.name}\u4E0D\u53EF\u7528\uFF0C\u5DF2\u6539\u7528 ${targetPolicy.name} \u64AD\u653E\uFF08${id}\uFF09\u3002`
              );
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
              noteChannelFailure(state, targetSource, error);
              if (coolingDownChannel(state, targetSource) > 0) break;
              splayer.log.warn(
                `${targetPolicy.name} \u5339\u914D\u300A${track.name}\u300B\u5931\u8D25\uFF1A${error?.message ?? error}`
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
          splayer.log.warn(
            `${targetPolicy.name} \u5339\u914D\u300A${track.name}\u300B\u5931\u8D25\uFF1A${error?.message ?? error}`
          );
        }
      }
      if (!completedSearch && attempts.length > 0 && !isOperationalError(firstRecoverableError)) {
        const detail = attempts.map(
          ({ name, outcome, error, cooldownSeconds }) => outcome === "cooldown" ? `${name}\uFF08${cooldownSeconds} \u79D2\u51B7\u5374\u4E2D\uFF0C\u672A\u53D1\u8D77\u8BF7\u6C42\uFF09` : `${name}\uFF08${error?.message ?? "\u672A\u5B8C\u6210\u641C\u7D22"}\uFF09`
        ).join("\uFF1B");
        throw pluginError(
          CROSS_PLATFORM_UNAVAILABLE_ERROR,
          `${policy.name}\u65E0\u6CD5\u63D0\u4F9B\u300A${track.name}\u300B\u7684\u64AD\u653E\u5730\u5740\uFF08${primaryError?.message ?? "\u6CA1\u6709\u53EF\u7528\u97F3\u8D28"}\uFF09\uFF0C\u4E14\u8DE8\u5E73\u53F0\u641C\u7D22\u672A\u80FD\u5B8C\u6210\uFF1A${detail}\u3002\u4EE5\u4E0A\u662F\u5404\u641C\u7D22\u6216\u89E3\u6790\u901A\u9053\u7684\u72B6\u6001\uFF0C\u4E0D\u4EE3\u8868\u6B4C\u66F2\u4E0D\u5B58\u5728\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5\u6216\u66F4\u6362\u97F3\u6E90\u3002`
        );
      }
      if (firstRecoverableError) throw firstRecoverableError;
      if (budget.remaining <= 0 || budget.deadline - Date.now() <= 0) {
        throw pluginError(
          CROSS_PLATFORM_LIMIT_ERROR,
          "ChKSz \u8DE8\u5E73\u53F0\u515C\u5E95\u5DF2\u8FBE\u5230\u8BF7\u6C42\u6216\u65F6\u95F4\u4E0A\u9650\u3002"
        );
      }
      return null;
    };
    const resolveCrossFallback = async (source, policy, quality, track, deadline, state, primaryError, fallbackContext) => {
      let fallback = null;
      let crossError = null;
      try {
        fallback = await resolveAcrossPlatforms(policy, quality, track, deadline, state, primaryError);
      } catch (error) {
        if (isCrossPlatformLimitError(error)) {
          if (Date.now() >= deadline) {
            throw pluginError(RESOLUTION_TIMEOUT_ERROR, "SPlayer \u64AD\u653E\u5730\u5740\u89E3\u6790\u5DF2\u8FBE\u5230\u65F6\u95F4\u4E0A\u9650\u3002");
          }
        } else if (isFallbackTermination(error)) {
          throw error;
        }
        crossError = error;
      }
      if (fallback) return { result: fallback };
      const fallbackResult = await runFallbackStage(
        "cross",
        { source, track, id: "" },
        fallbackContext
      );
      if (fallbackResult) return { result: fallbackResult };
      return { error: crossError };
    };
    const resolveUncached = async ({ source, quality, id, track }, state) => {
      const { policy } = buildTrackParams(source, id, quality);
      const descriptor = trackMatcher.descriptor(track);
      const deadline = Date.now() + RESOLUTION_TIME_BUDGET;
      const canCrossSearch = Boolean(policy.crossPlatform) && Boolean(descriptor.name) && state.config.crossPlatformFallback;
      const fallbackTask = { source, track: descriptor, id };
      const fallbackContext = createFallbackContext(state, deadline);
      const primaryCooldownSeconds = coolingDownChannel(state, source);
      if (primaryCooldownSeconds > 0) {
        const cooldownError = pluginError(
          CHANNEL_COOLDOWN_ERROR,
          `${policy.name}\u4E0A\u6E38\u901A\u9053\u51B7\u5374\u4E2D\uFF08\u8FD8\u5269 ${primaryCooldownSeconds} \u79D2\uFF09\uFF0C\u8DF3\u8FC7\u672C\u6B21\u4E3B\u6E20\u9053\u8BF7\u6C42\u3002`
        );
        const sameStageResult = await runFallbackStage("same", fallbackTask, fallbackContext);
        if (sameStageResult) return sameStageResult;
        if (!canCrossSearch) throw appendJianbinNote(cooldownError, fallbackContext);
        const cross = await resolveCrossFallback(
          source,
          policy,
          quality,
          descriptor,
          deadline,
          state,
          cooldownError,
          fallbackContext
        );
        if (cross.result) return cross.result;
        throw appendJianbinNote(
          cross.error ?? pluginError(
            CROSS_PLATFORM_UNAVAILABLE_ERROR,
            `${cooldownError.message}\u4E14\u5728\u5176\u4ED6\u5E73\u53F0\u4E2D\u672A\u5339\u914D\u5230\u300A${descriptor.name}\u300B\u3002\u8BF7\u7A0D\u540E\u91CD\u8BD5\u6216\u66F4\u6362\u97F3\u6E90\u3002`
          ),
          fallbackContext
        );
      }
      try {
        const resolution = await resolveOnPlatform(source, quality, id, { deadline, state });
        splayer.log.info(
          `\u300A${descriptor.name || id}\u300B\u5DF2\u7531${policy.name}\u89E3\u6790\uFF0C\u4EA4\u4ED8\u97F3\u8D28 ${resolution.result.quality}\u3002`
        );
        return resolution.result;
      } catch (error) {
        noteChannelFailure(state, source, error);
        const recoverable = isUnavailableQualityError(error) || isUpstreamUnavailableError(error);
        if (!recoverable) throw error;
        const sameStageResult = await runFallbackStage("same", fallbackTask, fallbackContext);
        if (sameStageResult) return sameStageResult;
        if (!canCrossSearch) throw appendJianbinNote(error, fallbackContext);
        const cross = await resolveCrossFallback(
          source,
          policy,
          quality,
          descriptor,
          deadline,
          state,
          error,
          fallbackContext
        );
        if (cross.result) return cross.result;
        if (cross.error) throw appendJianbinNote(cross.error, fallbackContext);
        const platformNames = policy.crossPlatform.sources.map((target) => getSourcePolicy(target).name).join("\u3001");
        if (isUpstreamUnavailableError(error)) {
          throw appendJianbinNote(pluginError(
            CROSS_PLATFORM_UNAVAILABLE_ERROR,
            `${policy.name}\u65E0\u6CD5\u63D0\u4F9B\u300A${descriptor.name}\u300B\u7684\u64AD\u653E\u5730\u5740\uFF08${error.message}\uFF09\uFF0C\u4E14\u5728 ${platformNames} \u4E2D\u672A\u5339\u914D\u5230\u540C\u4E00\u9996\u6B4C\u3002\u4EE5\u4E0A\u662F\u5404\u641C\u7D22\u6216\u89E3\u6790\u901A\u9053\u7684\u72B6\u6001\uFF0C\u4E0D\u4EE3\u8868\u6B4C\u66F2\u4E0D\u5B58\u5728\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5\u6216\u66F4\u6362\u97F3\u6E90\u3002`
          ), fallbackContext);
        }
        throw appendJianbinNote(pluginError(
          "CHKSZ_TRACK_UNAVAILABLE",
          `${policy.name}\u65E0\u6CD5\u63D0\u4F9B\u300A${descriptor.name}\u300B\u7684\u64AD\u653E\u5730\u5740\uFF08${error.message}\uFF09\uFF0C\u4E14\u5728 ${platformNames} \u4E2D\u672A\u5339\u914D\u5230\u540C\u4E00\u9996\u6B4C\u3002`
        ), fallbackContext);
      }
    };
    const resolve = async (input) => {
      const state = getSession();
      const { requestedQuality } = buildTrackParams(input.source, input.id, input.quality);
      const key = JSON.stringify([input.source, String(input.id), requestedQuality, trackMatcher.descriptor(input.track)]);
      const result = await sharePending(state, state.pending, key, () => resolveUncached(input, state));
      assertCurrentSession(state);
      return { ...result };
    };
    const searchMetadata2 = async ({ source, keyword, page = 1, limit = SEARCH_RESULT_LIMIT }) => {
      const policy = getSourcePolicy(source);
      const state = getSession();
      const query = textOrEmpty(keyword).slice(0, SEARCH_KEYWORD_MAX_LENGTH);
      if (!state.config.metadataFallback || !query || page !== 1) return { list: [] };
      const count = Number.isInteger(limit) ? Math.max(1, Math.min(limit, SEARCH_RESULT_LIMIT)) : SEARCH_RESULT_LIMIT;
      const deadline = Date.now() + CROSS_PLATFORM_TIME_BUDGET;
      const candidates = await searchCandidates(source, query, {
        state,
        deadline,
        budget: { remaining: 2, deadline }
      });
      assertCurrentSession(state);
      return { list: candidates.slice(0, count).map((candidate) => {
        const id = textOrEmpty(String(candidate?.[policy.search.candidateIdField] ?? ""));
        const seconds = parseDurationSeconds(candidate?.interval ?? candidate?.duration);
        return {
          id,
          name: textOrEmpty(candidate?.name),
          singer: textOrEmpty(candidate?.singer),
          album: textOrEmpty(candidate?.album),
          ...seconds > 0 ? { durationMs: seconds * 1e3 } : {},
          cover: extractTextField(candidate, ["cover", "coverUrl", "pic", "picUrl", "albumCover"])
        };
      }).filter((candidate) => candidate.id && candidate.name) };
    };
    const requestSongMetadata = async (id, state) => {
      if (!/^\d+$/.test(String(id))) return {};
      const url = new URL(SOURCE_POLICIES.wy.actions.musicPic.endpoint);
      url.searchParams.set("id", String(id));
      url.searchParams.set("ids", JSON.stringify([Number(id)]));
      let response;
      try {
        response = await requestWithTimeout(url.toString(), {
          method: "GET",
          responseType: "json",
          timeout: CROSS_PLATFORM_TIME_BUDGET
        });
      } catch (error) {
        if (isHostCancellationError(error)) throw error;
        throw pluginError(NETWORK_ERROR, redactSensitiveData(error?.message ?? error));
      }
      assertCurrentSession(state);
      if (response?.status < 200 || response?.status >= 300 || !response?.status) {
        throw pluginError("CHKSZ_METADATA_FAILED", `\u7F51\u6613\u4E91\u6B4C\u66F2\u8BE6\u60C5\u8FD4\u56DE HTTP ${Number(response?.status) || 0}\u3002`);
      }
      const body = parseLooseJson(response.body);
      if (body?.code !== 200 || !Array.isArray(body?.songs)) {
        throw pluginError("CHKSZ_METADATA_FAILED", "\u7F51\u6613\u4E91\u6B4C\u66F2\u8BE6\u60C5\u54CD\u5E94\u65E0\u6548\u3002");
      }
      const song = body.songs.find((item) => String(item?.id) === String(id));
      return { cover: song?.album?.picUrl ?? song?.al?.picUrl ?? "" };
    };
    const requestAction2 = async (source, action, id) => {
      const state = getSession();
      const { endpoint, params } = buildActionRequest(source, action, id);
      const key = requestKey(endpoint, params);
      if (state.config.smartCache) {
        const metadata = readCache(state.metadata, JSON.stringify([source, String(id)]));
        if (hasActionMetadata(metadata, action)) return metadata;
        const cached = readCache(state.actions, key);
        if (hasActionMetadata(cached, action)) return cached;
      }
      if (!state.config.metadataFallback) return {};
      return sharePending(state, state.actionPending, key, async () => {
        const body = source === "wy" && action === "musicPic" ? await requestSongMetadata(id, state) : await requestJson(endpoint, params, { state, action });
        if (state.config.smartCache) writeCache(state.actions, key, body, Date.now() + CACHE_TTL);
        return body;
      });
    };
    return { requestAction: requestAction2, searchMetadata: searchMetadata2, resolve };
  };
  var resolutionImplementation = createResolutionCore();
  var { requestAction, searchMetadata } = resolutionImplementation;
  var resolutionCore = { resolve: resolutionImplementation.resolve };
  var resolveUrl = async ({ source, quality, musicInfo }) => {
    const id = getMusicId(source, musicInfo);
    return resolutionCore.resolve({ source, quality, id, track: musicInfo });
  };
  var textFromValue = (value) => {
    if (typeof value === "string") return value;
    if (!isRecord(value)) return "";
    for (const key of ["lyric", "text", "content"]) {
      if (typeof value[key] === "string") return value[key];
    }
    return "";
  };
  var extractTextField = (body, names) => {
    for (const container of [body, body?.data, body?.result]) {
      if (!isRecord(container)) continue;
      for (const name of names) {
        const text = textFromValue(container[name]);
        if (text) return text;
      }
    }
    return "";
  };
  var buildActionRequest = (source, action, id) => {
    const policy = getSourcePolicy(source);
    const actionPolicy = policy.actions[action];
    const params = {
      [policy.identity.idParameter]: id,
      ...actionPolicy.params
    };
    if (actionPolicy.request === "trackDetails") {
      params[policy.playback.qualityParameter] = policy.playback.qualityValues.lq;
      params.type = "json";
    }
    return {
      endpoint: actionPolicy.endpoint ?? policy.playback.endpoint,
      params
    };
  };
  var getLyric = async ({ source, musicInfo }) => {
    const id = getMusicId(source, musicInfo);
    const body = await requestAction(source, "musicLyric", id);
    return {
      lyric: extractTextField(body, ["lyric", "lrc"]),
      tlyric: extractTextField(body, ["tlyric", "tlrc", "translation"]),
      rlyric: extractTextField(body, ["rlyric", "romalrc", "romanization"]),
      awlyric: extractTextField(body, ["awlyric", "yrc", "qrc", "krc"])
    };
  };
  var getCover = async ({ source, musicInfo }) => {
    getSourcePolicy(source);
    const supplied = [musicInfo?.cover, musicInfo?.picUrl, musicInfo?.album?.picUrl, musicInfo?.album?.cover].find((value) => typeof value === "string" && /^https?:\/\//i.test(value));
    if (supplied) return { url: supplied };
    const id = getMusicId(source, musicInfo);
    const body = await requestAction(source, "musicPic", id);
    const cover = extractTextField(body, [
      "cover",
      "coverUrl",
      "pic",
      "picUrl",
      "albumCover"
    ]);
    return { url: /^https?:\/\//i.test(cover) ? cover : "" };
  };
  var createRuntimeAdapter = (runtime) => ({
    register(metadata) {
      runtime.register(metadata);
    },
    bind({ musicUrl, musicLyric, musicPic, musicSearch }) {
      runtime.on("musicUrl", musicUrl);
      runtime.on("musicLyric", musicLyric);
      runtime.on("musicPic", musicPic);
      runtime.on("musicSearch", musicSearch);
    }
  });
  var runtimeAdapter = createRuntimeAdapter(splayer);
  runtimeAdapter.register({
    sources: Object.fromEntries(
      Object.entries(SOURCE_POLICIES).map(([source, policy]) => [
        source,
        {
          name: policy.name,
          actions: ["musicUrl", "musicLyric", "musicPic", "musicSearch"],
          qualities: QUALITY_NAMES
        }
      ])
    ),
    settings: [
      {
        key: API_KEY_SETTING,
        type: "text",
        label: "ChKSz API Key",
        description: "\u4EC5\u4FDD\u5B58\u5728 SPlayer \u672C\u673A\u8BBE\u7F6E\u4E2D\uFF1B\u4E0D\u8981\u5206\u4EAB\u914D\u7F6E\u6587\u4EF6\u3002",
        default: "",
        placeholder: "chksz_..."
      },
      {
        key: CROSS_PLATFORM_SETTING,
        type: "switch",
        label: "\u4E3B\u6E20\u9053\u4E0D\u53EF\u7528\u65F6\u8DE8\u5E73\u53F0\u515C\u5E95",
        description: "\u5F53\u524D\u6765\u6E90\u65E0\u7248\u6743\u6216\u4E0A\u6E38\u6545\u969C\u65F6\uFF0C\u6309\u6B4C\u540D\u3001\u6B4C\u624B\u548C\u65F6\u957F\u5728\u5176\u4ED6\u5E73\u53F0\u5339\u914D\u540C\u4E00\u9996\u6B4C\uFF0C\u518D\u4F7F\u7528\u76EE\u6807\u5E73\u53F0\u81EA\u5DF1\u7684 ID \u89E3\u6790\u3002\u6BCF\u6B21\u5339\u914D\u4F1A\u989D\u5916\u6D88\u8017 ChKSz \u989D\u5EA6\u3002",
        default: true
      },
      {
        key: JIANBIN_SETTING,
        type: "switch",
        label: "\u714E\u997C\u514D\u8D39\u6E90\u515C\u5E95",
        description: "\u5F00\u542F\u540E\uFF0C\u4E3B\u6E20\u9053\u65E0\u7248\u6743\u6216\u4E0A\u6E38\u6545\u969C\u65F6\u5411\u7B2C\u4E09\u65B9\u714E\u997C\uFF08jbsou.cn\uFF09\u53D1\u9001\u6B4C\u66F2 ID \u6216\u6B4C\u540D\u4EE5\u67E5\u627E\u514D\u8D39\u6E90\u3002\u4E0D\u6D88\u8017 ChKSz \u989D\u5EA6\uFF0C\u97F3\u8D28\u4E0A\u9650\u7EA6 320k mp3\uFF1B\u4ECD\u9700\u914D\u7F6E ChKSz API Key\u3002",
        default: false
      },
      {
        key: DIRECT_SEARCH_SETTING,
        type: "switch",
        label: "ChKSz \u641C\u7D22\u4E0D\u53EF\u7528\u65F6\u6539\u7528 QQ \u97F3\u4E50\u516C\u5F00\u641C\u7D22",
        description: "ChKSz \u7684 QQ \u97F3\u4E50\u641C\u7D22\u8FD4\u56DE 404\u30015xx \u6216\u6CA1\u6709\u7ED3\u679C\u65F6\uFF0C\u6539\u7528 QQ \u97F3\u4E50\u516C\u5F00\u641C\u7D22\u63A5\u53E3\u627E\u540C\u4E00\u9996\u6B4C\u7684 mid\uFF0C\u518D\u4EA4\u7ED9 ChKSz \u6309 mid \u89E3\u6790\u3002\u516C\u5F00\u641C\u7D22\u4E0D\u6D88\u8017 ChKSz \u989D\u5EA6\u3002",
        default: true
      },
      {
        key: "smartCache",
        type: "switch",
        label: "\u667A\u80FD\u8BF7\u6C42\u590D\u7528",
        description: "\u5408\u5E76\u76F8\u540C\u64AD\u653E\u8BF7\u6C42\uFF1B\u7F13\u5B58\u660E\u786E\u6709\u6548\u7684\u5730\u5740\u4E0E\u641C\u7D22\u7ED3\u679C\uFF0C\u77ED\u6682\u8DF3\u8FC7\u4E0D\u53EF\u7528\u97F3\u8D28\u3002\u4EC5\u4FDD\u5B58\u5728\u5185\u5B58\uFF0C\u5207\u6362\u914D\u7F6E\u4F1A\u6E05\u7A7A\u3002",
        default: true
      },
      {
        key: "playableFirst",
        type: "switch",
        label: "\u53EF\u64AD\u653E\u4F18\u5148\uFF08\u6BCD\u5E26\u6863\u7559\u5230\u6700\u540E\uFF09",
        description: "\u9ED8\u8BA4\u6BCD\u5E26\u4F18\u5148\uFF0C\u62FF\u6700\u597D\u7684\u97F3\u8D28\u3002\u7F51\u7EDC\u6216\u8BBE\u5907\u5403\u4E0D\u4E0B 46\u2013150MB \u7684\u6BCD\u5E26\u6587\u4EF6\u65F6\u6253\u5F00\uFF1A\u6539\u4E3A\u5148\u53D6 hires\u3001\u65E0\u635F\u7B49\u901A\u7528\u6863\u4F4D\uFF0C\u628A\u7F51\u6613\u4E91\u7684\u6BCD\u5E26/\u97F3\u6548\u6863\u6392\u5230\u6700\u540E\u3002",
        default: false
      },
      {
        key: "verifyDelivery",
        type: "switch",
        label: "\u4EA4\u4ED8\u4F53\u68C0\uFF08\u8FD4\u56DE\u524D\u9A8C\u8BC1\u5730\u5740\u80FD\u62C9\u6D41\uFF09",
        description: "\u62FF\u5230\u64AD\u653E\u5730\u5740\u540E\u5148\u53D6\u524D\u51E0\u4E2A\u5B57\u8282\u786E\u8BA4\u53EF\u8BBF\u95EE\uFF0C\u5730\u5740\u88AB\u62D2\u6216\u6253\u4E0D\u5F00\u65F6\u81EA\u52A8\u6539\u7528\u4E0B\u4E00\u6863\u3002\u8FD9\u662F CDN \u8BF7\u6C42\uFF0C\u4E0D\u6D88\u8017 ChKSz \u989D\u5EA6\u3002",
        default: true
      },
      {
        key: "economyMode",
        type: "switch",
        label: "\u7701\u914D\u989D\u6A21\u5F0F\uFF08\u51CF\u5C11\u97F3\u8D28\u4E0E\u5019\u9009\u63A2\u6D4B\uFF09",
        description: "\u53EA\u5C1D\u8BD5\u76EE\u6807\u97F3\u8D28\u548C\u6807\u51C6\u97F3\u8D28\uFF1B\u8DE8\u5E73\u53F0\u6BCF\u4E2A\u5E73\u53F0\u53EA\u63A2\u6D4B\u4E00\u4E2A\u5019\u9009\u3001\u6700\u591A\u56DB\u6B21\u8BF7\u6C42\u3002\u53EF\u80FD\u9519\u8FC7\u4E2D\u95F4\u97F3\u8D28\u6216\u53EF\u64AD\u7248\u672C\u3002",
        default: false
      },
      {
        key: "metadataFallback",
        type: "switch",
        label: "\u5141\u8BB8\u4E3A\u6B4C\u8BCD\u548C\u5C01\u9762\u989D\u5916\u8BF7\u6C42",
        description: "\u5173\u95ED\u540E\u4EC5\u8FD4\u56DE\u5DF2\u6709\u7F13\u5B58\u4E2D\u7684\u6B4C\u8BCD\u3001\u5C01\u9762\uFF0C\u4E0D\u4E3A\u8FD9\u4E9B\u52A8\u4F5C\u5355\u72EC\u8C03\u7528 ChKSz\u3002",
        default: true
      }
    ]
  });
  runtimeAdapter.bind({
    musicUrl: resolveUrl,
    musicLyric: getLyric,
    musicPic: getCover,
    musicSearch: searchMetadata
  });
})();
