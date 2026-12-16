import { isRecord, textOrEmpty } from "./utils.js";
export const DURATION_TOLERANCE_SECONDS = 20;

export const SEARCH_RESULT_LIMIT = 10;

export const SEARCH_KEYWORD_MAX_LENGTH = 60;

export const CROSS_PLATFORM_MAX_CANDIDATES = 3;

export const ARTIST_SEPARATOR = /[/、,，&]/;

export const TITLE_BRACKET_PATTERN = /[（(\[【][^）)\]】]{0,40}[）)\]】]/g;

export const TITLE_TRAILING_VARIANT_PATTERN =
  /[\s\-–—_]+(?:live|remaster(?:ed)?|version|ver\.?|instrumental|inst\.?|off\s*vocal|伴奏|现场|演唱会).*$/i;

export const stripTitleVariant = (value) => {
  const original = textOrEmpty(value);
  const stripped = original
    .replace(TITLE_BRACKET_PATTERN, " ")
    .replace(TITLE_TRAILING_VARIANT_PATTERN, "")
    .replace(/\s+/g, " ")
    .trim();
  // 整个标题都是版本标记时（例如 "(Live)"）退回原值，避免把所有候选都视为同一首。
  return stripped || original;
};

export const getTrackDescriptor = (musicInfo) => ({
  name: textOrEmpty(musicInfo?.name),
  singer: textOrEmpty(musicInfo?.singer),
  interval: textOrEmpty(musicInfo?.interval),
});

export const normaliseText = (value) =>
  String(value ?? "")
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, "");

export const splitArtists = (value) =>
  String(value ?? "")
    .split(ARTIST_SEPARATOR)
    .map(normaliseText)
    .filter(Boolean);

export const exactlyEqual = (a, b) => Boolean(a) && Boolean(b) && a === b;

export const parseDurationSeconds = (value) => {
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value <= 0) return 0;
    // Values this large can only be milliseconds.
    return value >= 36_000 ? value / 1000 : value;
  }
  const text = textOrEmpty(value);
  const clock = /^(\d{1,3}):(\d{2})$/.exec(text);
  if (clock) return Number(clock[1]) * 60 + Number(clock[2]);
  return parseDurationSeconds(Number(text));
};

export const isVariantFallback = (wantedTitle, candidateTitle) => {
  const wanted = textOrEmpty(wantedTitle);
  const candidate = textOrEmpty(candidateTitle);
  const wantedBase = stripTitleVariant(wanted);
  const candidateBase = stripTitleVariant(candidate);
  // 原曲本身没有版本标记，说明它就是规范版本，不接受别的版本顶替。
  if (normaliseText(wantedBase) === normaliseText(wanted)) return false;
  // 候选自己也带版本标记时必须走精确匹配，否则会拿另一个变体冒充。
  if (normaliseText(candidateBase) !== normaliseText(candidate)) return false;
  return exactlyEqual(normaliseText(wantedBase), normaliseText(candidateBase));
};

export const matchScore = (
  track,
  candidate,
  {
    requireSinger = false,
    requireDuration = false,
    requireDurationForRelaxed = false,
  } = {},
) => {
  if (!isRecord(candidate)) return 0;
  const wantedName = normaliseText(track.name);
  const candidateName = normaliseText(candidate.name);
  const exact = exactlyEqual(wantedName, candidateName);
  const relaxed = !exact && isVariantFallback(track.name, candidate.name);
  if (!exact && !relaxed) return 0;

  const wantedArtists = splitArtists(track.singer);
  const candidateArtists = splitArtists(candidate.singer);
  if (requireSinger && !wantedArtists.length) return 0;
  if (
    wantedArtists.length &&
    (!candidateArtists.length ||
      !wantedArtists.some((artist) =>
        candidateArtists.some((other) => exactlyEqual(artist, other)),
      ))
  ) {
    return 0;
  }

  const wantedSeconds = parseDurationSeconds(track.interval);
  const candidateSeconds = parseDurationSeconds(
    candidate.interval ?? candidate.duration,
  );
  if (requireDuration && wantedSeconds && !candidateSeconds) return 0;
  if (
    requireDurationForRelaxed &&
    relaxed &&
    wantedSeconds &&
    !candidateSeconds
  )
    return 0;
  if (
    wantedSeconds &&
    candidateSeconds &&
    Math.abs(wantedSeconds - candidateSeconds) > DURATION_TOLERANCE_SECONDS
  ) {
    return 0;
  }

  return exact ? 2 : 1;
};

export const buildSearchKeyword = (track) => {
  const primaryArtist = track.singer.split(ARTIST_SEPARATOR)[0].trim();
  const title = stripTitleVariant(track.name)
    .slice(0, SEARCH_KEYWORD_MAX_LENGTH)
    .trim();
  const keyword = [title, primaryArtist].filter(Boolean).join(" ");
  return keyword.length > SEARCH_KEYWORD_MAX_LENGTH ? title : keyword;
};

export const createTrackMatcher = () => ({
  descriptor: getTrackDescriptor,
  keyword: buildSearchKeyword,
  stripTitleVariant,
  score: matchScore,
});

export const trackMatcher = createTrackMatcher();

export const normaliseCandidate = (candidate) => {
  if (!isRecord(candidate)) return candidate;
  const rawSinger = candidate.singer ?? candidate.artist ?? candidate.artists;
  const singer = Array.isArray(rawSinger)
    ? rawSinger
        .map((item) => textOrEmpty(item?.name ?? item))
        .filter(Boolean)
        .join("/")
    : textOrEmpty(rawSinger);
  return singer && singer !== candidate.singer
    ? { ...candidate, singer }
    : candidate;
};

export const extractCandidates = (body) => {
  for (const container of [body, body?.data, body?.result]) {
    if (Array.isArray(container)) return container.map(normaliseCandidate);
    for (const key of ["list", "songs", "items"]) {
      if (Array.isArray(container?.[key]))
        return container[key].map(normaliseCandidate);
    }
  }
  return [];
};

export const extractTrackDetails = (body) => {
  for (const container of [body, body?.data, body?.result]) {
    if (!isRecord(container)) continue;
    const details = {};
    for (const key of [
      "name",
      "singer",
      "artist",
      "artists",
      "interval",
      "duration",
    ]) {
      if (
        container[key] !== undefined &&
        container[key] !== null &&
        container[key] !== ""
      ) {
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
