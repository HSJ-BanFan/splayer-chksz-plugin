import { createChkszClient } from "./client.js";
import { createPlayback } from "./playback.js";
import { createSearch } from "./search.js";
import { createMetadata } from "./metadata.js";
import { SOURCE_POLICIES, isAccountError } from "./policies.js";
import { isTerminalError } from "../../core/errors.js";
import { extractTextField, remainingSeconds } from "../../core/utils.js";

export const chkszRedactionRules = [
  { pattern: /chksz_[A-Za-z0-9._~-]+/gi, replacement: "chksz_[REDACTED]" },
];
export function createChkszProvider(runtime, sessions, { probe }) {
  const client = createChkszClient(runtime, sessions);
  const playback = createPlayback(runtime, sessions, { client, probe });
  const search = createSearch(runtime, sessions, { client, playback });
  const metadata = createMetadata(runtime, sessions, { client, search });
  return {
    id: "chksz",
    name: "ChKSz",
    tier: "primary",
    stages: ["same", "cross"],
    supportedSources: Object.keys(SOURCE_POLICIES),
    // The client owns account and platform-specific service tickets.
    managesServiceBreakers: true,
    redactionRules: chkszRedactionRules,
    canFallback: (error) =>
      isAccountError(error) ||
      error?.code === "CHKSZ_CHANNEL_COOLDOWN" ||
      client.isUpstreamUnavailableError(error) ||
      client.isUnavailableQualityError(error),
    diagnoseFailure({ attempts, track, source }) {
      const primary = attempts.filter(
        (a) => a.providerId === "chksz" && a.error,
      );
      let selected =
        primary.filter((a) => a.status === "error").at(-1)?.error ??
        primary.at(-1)?.error;
      const crossRan = attempts.some(
        (a) =>
          a.stage === "cross" && ["hit", "miss", "error"].includes(a.status),
      );
      const names = SOURCE_POLICIES[source].crossPlatform.sources
        .map((id) => SOURCE_POLICIES[id].name)
        .join("、");
      if (
        crossRan &&
        selected?.code === "CHKSZ_HTTP_404" &&
        /quality level/i.test(selected.message)
      )
        selected = {
          code: "CHKSZ_TRACK_UNAVAILABLE",
          message: `在 ${names} 中未匹配到同一首歌《${track.name}》。`,
        };
      if (
        crossRan &&
        primary.filter((a) => a.status === "error").length === 1 &&
        /^CHKSZ_HTTP_50[234]$/.test(selected?.code ?? "")
      )
        selected = {
          code: "CHKSZ_CROSS_PLATFORM_UNAVAILABLE",
          message: `${names} 各通道暂不可用，不代表歌曲不存在。`,
        };
      return selected;
    },
    createState: () => ({
      responses: new Map(),
      metadata: new Map(),
      actions: new Map(),
      actionPending: new Map(),
      searchFailures: new Map(),
      unavailableTracks: new Map(),
    }),
    async checkAvailability(state, task) {
      if (task.capability === "cover" && task.source === "wy")
        return { ok: true };
      if (!state.apiKey)
        return {
          ok: false,
          code: "CHKSZ_CONFIG_MISSING",
          reason: "未配置 ChKSz API Key；请配置 Key 或手动开启第三方免费兜底。",
        };
      if (!/^chksz_[A-Za-z0-9._~-]+$/.test(state.apiKey))
        return {
          ok: false,
          code: "CHKSZ_CONFIG_INVALID",
          reason:
            "ChKSz API Key 格式无效；请配置有效 Key 或手动开启第三方免费兜底。",
        };
      if (
        task.stage === "same" &&
        task.capability === "resolveUrl" &&
        playback.hasCachedPlayback(state, task.source, task.id, task.quality)
      )
        return { ok: true };
      if (
        ["lyric", "cover"].includes(task.capability) &&
        metadata.readActionCache(
          state,
          task.source,
          task.capability === "lyric" ? "musicLyric" : "musicPic",
          task.id,
        )
      )
        return { ok: true };
      if (task.capability === "search" && metadata.hasCachedSearch(state, task))
        return { ok: true };
      await state.breaker.hydrate([
        "chksz:account",
        ...(task.stage === "same" && task.capability === "resolveUrl"
          ? [`chksz:${task.source}:playback`] : []),
      ]);
      const account = state.breaker.inspect("chksz:account");
      if (account.openUntil > state.clock() || account.state === "half-open")
        return {
          ok: false,
          cooldown: true,
          code: "CHKSZ_RATE_LIMITED",
          reason: `ChKSz 账户请求受限：请在 ${remainingSeconds(account.openUntil, state.clock)} 秒后再试。`,
        };
      if (task.stage === "same" && task.capability === "resolveUrl") {
        const channel = state.breaker.inspect(
          `chksz:${task.source}:playback`,
        );
        if (channel.openUntil > state.clock() || channel.state === "half-open")
          return {
            ok: false,
            cooldown: true,
            code: "CHKSZ_CHANNEL_COOLDOWN",
            reason: `${SOURCE_POLICIES[task.source].name}上游通道冷却中（${remainingSeconds(channel.openUntil, state.clock)} 秒），未发起请求。`,
          };
      }
      return { ok: true };
    },
    classifyError(error) {
      if (isTerminalError(error)) return "terminal";
      return isAccountError(error) || client.isUpstreamUnavailableError(error)
        ? "service"
        : "candidate";
    },
    capabilities: {
      resolveUrl(task, ctx) {
        return client.withBreakerOutcome(
          ctx,
          async (scoped) => {
            if (task.stage === "cross")
              return search.resolveAcrossPlatforms(
                SOURCE_POLICIES[task.source],
                task.quality,
                task.track,
                scoped.deadline,
                scoped.state,
                scoped.primaryError,
                scoped.globalBudget,
                scoped.breakerScope,
              );
            const cooling = [
              "chksz:account",
              `chksz:${task.source}:playback`,
            ].some((id) => {
              const channel = ctx.state.breaker.inspect(id);
              return (
                channel.openUntil > ctx.state.clock() || channel.state === "half-open"
              );
            });
            if (
              cooling &&
              playback.hasCachedPlayback(
                ctx.state,
                task.source,
                task.id,
                task.quality,
              )
            )
              scoped.cacheOnly = true;
            const resolution = await playback.resolveOnPlatform(
              task.source,
              task.quality,
              task.id,
              scoped,
            );
            scoped.breakerScope.acceptedSource = task.source;
            runtime.log.info(
              `《${task.track.name || task.id}》已由${SOURCE_POLICIES[task.source].name}解析，交付音质 ${resolution.result.quality}。`,
            );
            return resolution.result;
          },
          (result) => Boolean(result?.url),
        );
      },
      search: (task, ctx) =>
        client.withBreakerOutcome(
          ctx,
          async (scoped) => {
            const result = await metadata.searchMetadata(task, scoped);
            scoped.breakerScope.acceptedSource = task.source;
            return result;
          },
          (result) => Boolean(result?.list?.length),
        ),
      lyric(task, ctx) {
        return client.withBreakerOutcome(
          ctx,
          async (scoped) => {
            const body = await metadata.requestAction(
              task.source,
              "musicLyric",
              task.id,
              scoped,
            );
            scoped.breakerScope.acceptedSource = task.source;
            return {
              lyric: extractTextField(body, ["lyric", "lrc"]),
              tlyric: extractTextField(body, ["tlyric", "tlrc", "translation"]),
              rlyric: extractTextField(body, [
                "rlyric",
                "romalrc",
                "romanization",
              ]),
              awlyric: extractTextField(body, ["awlyric", "yrc", "qrc", "krc"]),
            };
          },
          (result) => Boolean(result?.lyric || result?.awlyric),
        );
      },
      cover(task, ctx) {
        return client.withBreakerOutcome(
          ctx,
          async (scoped) => {
            const body = await metadata.requestAction(
              task.source,
              "musicPic",
              task.id,
              scoped,
            );
            scoped.breakerScope.acceptedSource = task.source;
            const cover = extractTextField(body, [
              "cover",
              "coverUrl",
              "pic",
              "picUrl",
              "albumCover",
            ]);
            return { url: /^https?:\/\//i.test(cover) ? cover : "" };
          },
          (result) => Boolean(result?.url),
        );
      },
    },
  };
}
