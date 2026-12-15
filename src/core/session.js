import { pluginError } from "./errors.js";
import { createCircuitBreaker, createPersistence } from "./circuit-breaker.js";

const empty = (value) => value === undefined || value === null || value === "";
export const parseChannelIds = (value) => [
  ...new Set(
    String(value ?? "")
      .split(/[,\n]/)
      .map((id) => id.trim())
      .filter(Boolean),
  ),
];

export function createSessions(runtime, providers, { clock = Date.now } = {}) {
  let session;
  const invalidate = () => {
    session?.breaker.dispose();
    session = undefined;
  };
  if (typeof runtime.onSettingChange === "function")
    for (const key of [
      "apiKey",
      "thirdPartyFallback",
      "crossPlatformFallback",
      "directSearchFallback",
      "smartCache",
      "playableFirst",
      "verifyDelivery",
      "economyMode",
      "metadataFallback",
      "fallbackChannelOrder",
      "disabledChannels",
    ]) {
      try {
        runtime.onSettingChange(key, invalidate);
      } catch {
        /* Configuration reads still detect changes on older hooks. */
      }
    }
  const persistence = createPersistence(runtime.storage);
  const flag = (key, fallback) =>
    empty(runtime.getSetting(key))
      ? fallback
      : runtime.getSetting(key) === true;
  function readConfig() {
    return {
      apiKey: String(runtime.getSetting("apiKey") ?? "").trim(),
      thirdPartyFallback: flag("thirdPartyFallback", true),
      crossPlatformFallback: flag("crossPlatformFallback", true),
      directSearchFallback: flag("directSearchFallback", true),
      smartCache: flag("smartCache", true),
      playableFirst: flag("playableFirst", false),
      verifyDelivery: flag("verifyDelivery", true),
      economyMode: flag("economyMode", false),
      metadataFallback: flag("metadataFallback", true),
      fallbackChannelOrder: parseChannelIds(
        runtime.getSetting("fallbackChannelOrder"),
      ),
      disabledChannels: parseChannelIds(runtime.getSetting("disabledChannels")),
    };
  }
  function getSession() {
    const config = readConfig();
    const signature = JSON.stringify(config);
    if (session?.signature !== signature) {
      session?.breaker.dispose();
      session = {
        config,
        apiKey: config.apiKey,
        signature,
        clock,
        pending: new Map(),
        probes: new Map(),
        providers: Object.fromEntries(
          providers.map((provider) => [provider.id, provider.createState()]),
        ),
        breaker: createCircuitBreaker({ clock, persistence, scope: signature }),
      };
    }
    return session;
  }
  const assertCurrentSession = (state) => {
    if (state !== getSession())
      throw pluginError("CHKSZ_CONFIG_CHANGED", "配置已变化，请重新播放。");
  };
  return { getSession, assertCurrentSession };
}
