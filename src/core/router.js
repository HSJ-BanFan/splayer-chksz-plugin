import { isTerminalError, pluginError } from "./errors.js";
import { trackMatcher } from "./matcher.js";
import { createRedactor, sharePending } from "./utils.js";
import { validateProviders } from "../providers/contract.js";
import { createBudgetedRequester } from "./http.js";

export const DEFAULT_ROUTES = [
  { stage: "same", tier: "primary" },
  { stage: "same", tier: "thirdParty" },
  { stage: "cross", tier: "primary" },
  { stage: "cross", tier: "thirdParty" },
];
const THIRD_PARTY_FIRST_ROUTES = [
  { stage: "same", tier: "thirdParty" },
  { stage: "same", tier: "primary" },
  { stage: "cross", tier: "primary" },
  { stage: "cross", tier: "thirdParty" },
];
export const SOURCE_ROUTES = {
  tx: THIRD_PARTY_FIRST_ROUTES,
  kg: THIRD_PARTY_FIRST_ROUTES,
};
const DEFAULT_TIMERS = {
  setTimeout: (...args) => setTimeout(...args),
  clearTimeout: (...args) => clearTimeout(...args),
};
export function createRouter({
  runtime,
  sessions,
  providers,
  routeTable = DEFAULT_ROUTES,
  sourceRoutes = SOURCE_ROUTES,
  clock = Date.now,
  totalBudget = 18_000,
  totalRequests = 64,
  timers = DEFAULT_TIMERS,
}) {
  validateProviders(providers);
  const ordered = (config, tier) =>
    providers
      .filter((p) => p.tier === tier)
      .map((provider, index) => ({ provider, index }))
      .sort((a, b) => {
        const rank = (id) => {
          const i = config.fallbackChannelOrder.indexOf(id);
          return i < 0 ? Infinity : i;
        };
        return rank(a.provider.id) - rank(b.provider.id) || a.index - b.index;
      })
      .map(({ provider }) => provider);
  function assertActive(ctx) {
    sessions.assertCurrentSession(ctx.state);
    if (ctx.expired || clock() >= ctx.deadline)
      throw pluginError(
        "CHKSZ_RESOLUTION_TIMEOUT",
        "SPlayer 播放地址解析已达到时间上限。",
      );
  }
  async function attempt(provider, task, ctx) {
    assertActive(ctx);
    const redact = createRedactor(provider.redactionRules);
    const trace = {
      providerId: provider.id,
      providerName: provider.name,
      stage: task.stage,
      tier: provider.tier,
      status: "skipped",
      reason: "",
      error: null,
    };
    ctx.attempts.push(trace);
    const config = ctx.state.config;
    if (config.disabledChannels.includes(provider.id)) {
      trace.reason = "渠道已禁用，未发起请求";
      return null;
    }
    if (provider.tier === "thirdParty" && !config.thirdPartyFallback) {
      trace.reason =
        "第三方免费兜底未开启，请手动开启以允许向第三方发送歌曲 ID 或歌名";
      return null;
    }
    if (
      !provider.supportedSources.includes(task.source) ||
      typeof provider.capabilities[task.capability] !== "function"
    ) {
      trace.reason = "不支持此来源或能力";
      return null;
    }
    const available = await provider.checkAvailability(ctx.state, task);
    assertActive(ctx);
    if (!available.ok) {
      trace.reason = redact(available.reason ?? "渠道不可用");
      trace.status = available.cooldown ? "cooldown" : "skipped";
      if (available.code)
        trace.error = { code: available.code, message: trace.reason };
      return null;
    }
    if (!provider.managesServiceBreakers) {
      await ctx.state.breaker.hydrate([provider.id]);
      assertActive(ctx);
    }
    const ticket = provider.managesServiceBreakers
      ? undefined
      : ctx.state.breaker.acquire(provider.id);
    if (!provider.managesServiceBreakers && !ticket) {
      trace.status = "cooldown";
      trace.reason = `服务故障冷却中或半开探测正在进行（${Math.max(0, Math.ceil((ctx.state.breaker.inspect(provider.id).openUntil - clock()) / 1000))} 秒），未发起请求`;
      runtime.log.warn(`${provider.name}${trace.reason}`);
      return null;
    }
    if (ticket) ctx.tickets.add(ticket);
    try {
      const result = await provider.capabilities[task.capability](task, ctx);
      assertActive(ctx);
      const hit =
        task.capability === "resolveUrl"
          ? Boolean(result?.url)
          : task.capability === "search"
            ? Boolean(result?.list?.length)
            : task.capability === "cover"
              ? Boolean(result?.url)
              : Boolean(result?.lyric || result?.awlyric);
      trace.status = hit ? "hit" : "miss";
      trace.reason = hit ? "已返回结果" : "未匹配到可用结果";
      ctx.state.breaker.complete(ticket, hit ? "success" : "candidate");
      if (hit) return result;
      return null;
    } catch (error) {
      const kind = isTerminalError(error)
        ? "terminal"
        : provider.classifyError(error);
      trace.status = "error";
      trace.error = {
        code: error?.code ?? "PROVIDER_ERROR",
        message: redact(error?.message ?? error),
      };
      trace.reason = kind;
      if (!["terminal", "service", "candidate"].includes(kind)) {
        ctx.state.breaker.complete(ticket, "candidate");
        throw pluginError(
          "FALLBACK_CLASSIFY_INVALID",
          `provider ${provider.id} 返回了未知的失败分类：${String(kind)}。`,
        );
      }
      ctx.state.breaker.complete(
        ticket,
        kind === "service" ? "service" : "candidate",
        error?.retryAfterSeconds,
      );
      if (kind === "terminal") throw error;
      if (kind === "service") provider.onServiceError?.(ctx.state, error);
      if (provider.tier === "primary" && task.stage === "same") {
        ctx.primaryError = error;
        ctx.primaryProvider = provider;
      }
      runtime.log.warn(
        `${provider.name}${kind === "service" ? "免费源兜底失败" : `候选（${error?.candidateId ?? task.id}）不可用`}：${trace.error.message}`,
      );
      return null;
    } finally {
      ctx.tickets.delete(ticket);
    }
  }
  function context(state, budget = totalBudget) {
    const deadline = clock() + budget;
    const globalBudget = {
      remaining: totalRequests,
      deadline,
      code: "CHKSZ_RESOLUTION_TIMEOUT",
    };
    return {
      state,
      deadline,
      globalBudget,
      attempts: [],
      private: new Map(),
      tickets: new Set(),
      expired: false,
      request: createBudgetedRequester({
        runtime,
        deadline,
        budget: globalBudget,
        clock,
      }),
    };
  }
  async function bounded(ctx, operation) {
    let timer;
    try {
      return await Promise.race([
        Promise.resolve().then(operation),
        new Promise((_, reject) => {
          timer = timers.setTimeout(
            () => {
              ctx.expired = true;
              for (const ticket of ctx.tickets)
                ctx.state.breaker.complete(ticket, "candidate");
              reject(
                pluginError(
                  "CHKSZ_RESOLUTION_TIMEOUT",
                  "SPlayer 播放地址解析已达到时间上限。",
                ),
              );
            },
            Math.max(1, ctx.deadline - clock()),
          );
        }),
      ]);
    } finally {
      for (const ticket of ctx.tickets)
        ctx.state.breaker.complete(ticket, "candidate");
      ctx.tickets.clear();
      if (timer !== undefined) timers.clearTimeout(timer);
    }
  }
  function failure(ctx, track) {
    const primary = ctx.attempts.filter((a) => a.tier === "primary" && a.error);
    const selected =
      ctx.primaryProvider?.diagnoseFailure?.({
        attempts: ctx.attempts,
        track,
        source: ctx.source,
      }) ??
      primary.filter((a) => a.status === "error").at(-1)?.error ??
      primary.at(-1)?.error;
    const detail = ctx.attempts
      .map(
        (a) =>
          `${a.providerName} ${a.stage}/${a.tier} ${a.status}：${a.error?.message ?? a.reason}`,
      )
      .join("；");
    return pluginError(
      selected?.code ?? "CHKSZ_TRACK_UNAVAILABLE",
      `${selected?.message ?? `未匹配到《${track.name}》的播放地址，请检查渠道设置。`} ${detail}`,
      { attempts: ctx.attempts },
    );
  }
  async function resolve(input) {
    const state = sessions.getSession();
    const track = trackMatcher.descriptor(input.track);
    const quality = ["lq", "sq", "hq", "lossless", "hi-res"].includes(
      input.quality,
    )
      ? input.quality
      : "hq";
    const key = JSON.stringify([
      input.source,
      String(input.id),
      quality,
      track,
    ]);
    const result = await sharePending(state, state.pending, key, async () => {
      const ctx = context(state);
      ctx.source = input.source;
      return bounded(ctx, async () => {
        const slots =
          routeTable === DEFAULT_ROUTES
            ? (sourceRoutes[input.source] ?? routeTable)
            : routeTable;
        for (const slot of slots) {
          if (
            slot.stage === "cross" &&
            (!state.config.crossPlatformFallback || !track.name)
          )
            continue;
          for (const provider of ordered(state.config, slot.tier)) {
            if (!provider.stages.includes(slot.stage)) continue;
            if (
              ctx.primaryError &&
              (provider.tier === "thirdParty" || slot.stage === "cross") &&
              ctx.primaryProvider?.canFallback?.(ctx.primaryError) === false
            )
              continue;
            const value = await attempt(
              provider,
              {
                ...input,
                id: slot.stage === "cross" ? "" : input.id,
                track,
                quality,
                stage: slot.stage,
                capability: "resolveUrl",
              },
              ctx,
            );
            if (value) return value;
          }
        }
        throw failure(ctx, track);
      });
    });
    sessions.assertCurrentSession(state);
    return { ...result };
  }
  async function metadata(capability, task) {
    const state = sessions.getSession(),
      ctx = context(state, 10_000);
    ctx.source = task.source;
    return bounded(ctx, async () => {
      for (const tier of ["primary", "thirdParty"])
        for (const provider of ordered(state.config, tier)) {
          const result = await attempt(
            provider,
            { ...task, stage: "same", capability },
            ctx,
          );
          if (result) return result;
        }
      if (ctx.attempts.some((a) => a.status === "error" || a.error))
        throw failure(ctx, { name: task.keyword ?? "" });
      return capability === "search"
        ? { list: [] }
        : capability === "cover"
          ? { url: "" }
          : { lyric: "", tlyric: "", rlyric: "", awlyric: "" };
    });
  }
  return {
    resolve,
    searchMetadata: (task) => metadata("search", task),
    getLyric: (task) => metadata("lyric", task),
    getCover: (task) => metadata("cover", task),
  };
}
