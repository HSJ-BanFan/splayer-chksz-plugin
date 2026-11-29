import { isTerminalError } from "./errors.js";
import {
  getHeader,
  readCache,
  writeCache,
  CACHE_TTL,
  redactSensitiveData,
} from "./utils.js";
import { requestWithTimeout as timedRequest, spendBudget } from "./http.js";

export function createProbe(runtime, sessions) {
  const { assertCurrentSession } = sessions;
  const requestWithTimeout = (url, options, code) =>
    timedRequest(runtime, url, options, code);
  const PROBE_TIMEOUT = 4_000;

  const PROBE_RANGE = "bytes=0-3";

  const UNREACHABLE_PROBE_CODES = new Set([
    "CHKSZ_REQUEST_TIMEOUT",
    "PLUGIN_REQUEST_TIMEOUT",
    "PLUGIN_NETWORK_ERROR",
    "REQUEST_TIMEOUT",
    "ETIMEDOUT",
    "ESOCKETTIMEDOUT",
    "ENOTFOUND",
    "ECONNREFUSED",
    "ECONNRESET",
    "EAI_AGAIN",
  ]);

  const isProbeBodyEmpty = (body) => {
    if (body === undefined || body === null || body === "") return true;
    if (typeof body === "string") return body.length === 0;
    if (typeof body.byteLength === "number") return body.byteLength === 0;
    if (typeof body.length === "number") return body.length === 0;
    return false;
  };

  const probeDelivery = async (
    url,
    state,
    deadline,
    { strict = false, globalBudget } = {},
  ) => {
    assertCurrentSession(state);
    const cached = readCache(state.probes, url);
    if (cached !== undefined) return cached;
    const remaining = Number.isFinite(deadline)
      ? deadline - Date.now()
      : Infinity;
    // 时间预算已经用尽时不再体检，交给调用方按原结果返回。
    if (remaining <= 0) return "";

    let response;
    spendBudget(globalBudget);
    try {
      response = await requestWithTimeout(url, {
        method: "GET",
        headers: { Range: PROBE_RANGE },
        responseType: "arraybuffer",
        timeout: Math.max(1, Math.min(PROBE_TIMEOUT, remaining)),
      });
    } catch (error) {
      if (isTerminalError(error)) throw error;
      assertCurrentSession(state);
      if (!UNREACHABLE_PROBE_CODES.has(String(error?.code))) {
        // 老版本宿主可能不支持自定义头或 arraybuffer；无法判定时按可用处理，绝不因此降级。
        runtime.log.debug(
          `交付体检无法判定，按可用处理：${redactSensitiveData(error?.message ?? error)}`,
        );
        return "";
      }
      const reason = `地址打不开（${redactSensitiveData(error?.message ?? error)}）`;
      writeCache(state.probes, url, reason, Date.now() + CACHE_TTL);
      return reason;
    }

    assertCurrentSession(state);
    const status = Number(response?.status) || 0;
    if (status < 200 || status >= 300) {
      const reason = `地址返回 HTTP ${status}`;
      writeCache(state.probes, url, reason, Date.now() + CACHE_TTL);
      return reason;
    }

    if (strict) {
      const contentType = getHeader(response?.headers, "content-type");
      if (/^text\//i.test(contentType)) {
        const reason = `地址返回的是网页（Content-Type ${redactSensitiveData(contentType)}）`;
        writeCache(state.probes, url, reason, Date.now() + CACHE_TTL);
        return reason;
      }
      if (isProbeBodyEmpty(response?.body)) {
        const reason = "地址没有返回任何数据";
        writeCache(state.probes, url, reason, Date.now() + CACHE_TTL);
        return reason;
      }
    }

    writeCache(state.probes, url, "", Date.now() + CACHE_TTL);
    return "";
  };
  return { probeDelivery };
}
