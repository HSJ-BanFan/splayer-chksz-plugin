export const isRecord = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const redactionRules = [];
export const registerRedactionRules = (rules = []) =>
  redactionRules.push(...rules);
export const createRedactor =
  (rules = []) =>
  (value) => {
    let text = String(value ?? "").replace(
      /([?&](?:api[_-]?key|token|vkey|sign|cookie|guid)=)[^&\s]+/gi,
      "$1[REDACTED]",
    );
    for (const { pattern, replacement = "[REDACTED]" } of [
      ...redactionRules,
      ...rules,
    ])
      text = text.replace(pattern, replacement);
    return text;
  };
export const redactSensitiveData = (value) => createRedactor()(value);
export const parseRetryAfterSeconds = (value) => {
  const text = String(value ?? "").trim();
  const seconds = /^\d+(?:\.\d+)?$/.test(text)
    ? Number(text)
    : /^[A-Za-z]{3,},? .+GMT$/.test(text)
      ? (Date.parse(text) - Date.now()) / 1000
      : 0;
  return Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, 7200) : 0;
};

export const textOrEmpty = (value) =>
  typeof value === "string" ? value.trim() : "";

export const getHeader = (headers, name) => {
  if (!isRecord(headers)) return "";
  const wanted = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === wanted && typeof value === "string") return value;
  }
  return "";
};

export const parseLooseJson = (body) => {
  if (isRecord(body)) return body;
  if (typeof body !== "string") return undefined;
  const text = body
    .trim()
    .replace(/^[\w$.]+\s*\(/, "")
    .replace(/\)\s*;?\s*$/, "");
  try {
    const parsed = JSON.parse(text);
    return isRecord(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
};

export const readCache = (map, key) => {
  const entry = map.get(key);
  if (!entry) return undefined;
  if (entry.until <= Date.now()) {
    map.delete(key);
    return undefined;
  }
  return entry.value;
};

export const writeCache = (map, key, value, until) => {
  if (until <= Date.now()) return;
  map.delete(key);
  while (map.size >= CACHE_LIMIT) map.delete(map.keys().next().value);
  map.set(key, { value, until });
};

export const remainingSeconds = (until, clock = Date.now) =>
  Math.max(0, Math.ceil((Number(until) - clock()) / 1000));

export const CACHE_LIMIT = 128;

export const CACHE_TTL = 5 * 60_000;

export const UNAVAILABLE_TTL = 60_000;

export const URL_EXPIRY_MARGIN = 30_000;

export const sharePending = async (state, map, key, operation) => {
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

export const textFromValue = (value) => {
  if (typeof value === "string") return value;
  if (!isRecord(value)) return "";
  for (const key of ["lyric", "text", "content"]) {
    if (typeof value[key] === "string") return value[key];
  }
  return "";
};

export const extractTextField = (body, names) => {
  for (const container of [body, body?.data, body?.result]) {
    if (!isRecord(container)) continue;
    for (const name of names) {
      const text = textFromValue(container[name]);
      if (text) return text;
    }
  }
  return "";
};
