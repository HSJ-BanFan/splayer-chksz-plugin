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
  // register() inserts defaults into SPlayer's cache. Preserve saved provenance first.
  const savedConsent = runtime.getSetting("thirdPartyFallback");
  const savedLegacyConsent = runtime.getSetting("jianbinFallback");
  let migrationActive = empty(savedConsent) && savedLegacyConsent === true;
  // 1.2.1's keyed hook and update-before-notify ordering were verified against the installed host.
  let canObserveConsent =
    runtime.appVersion === "1.2.1" &&
    runtime.apiLevel >= 5 &&
    typeof runtime.onSettingChange === "function";
  if (canObserveConsent) {
    try {
      const attached = runtime.onSettingChange("thirdPartyFallback", () => {
        migrationActive = false;
        invalidate();
      });
      if (attached !== undefined) canObserveConsent = false;
    } catch {
      canObserveConsent = false;
    }
  }
  if (canObserveConsent)
    for (const key of [
      "apiKey",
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
  if (migrationActive && !canObserveConsent)
    runtime.log?.warn?.(
      "旧第三方兜底设置无法安全迁移；请手动开启 thirdPartyFallback。",
    );
  const persistence = createPersistence(runtime.storage);
  const flag = (key, fallback) =>
    empty(runtime.getSetting(key))
      ? fallback
      : runtime.getSetting(key) === true;
  function readConfig() {
    const current = runtime.getSetting("thirdPartyFallback");
    // Without notifications, an inserted false and a later explicit false are indistinguishable.
    const consent =
      canObserveConsent &&
      migrationActive &&
      (empty(current) || current === false)
        ? true
        : current;
    return {
      apiKey: String(runtime.getSetting("apiKey") ?? "").trim(),
      thirdPartyFallback: consent === true,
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
