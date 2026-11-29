import { pluginError } from "./errors.js";

export function spendBudget(budget, clock = Date.now) {
  if (!budget) return;
  if (budget.remaining <= 0 || clock() >= budget.deadline)
    throw pluginError(
      budget.code ?? "PROVIDER_BUDGET_EXHAUSTED",
      "请求或时间预算已用尽。",
    );
  budget.remaining--;
}

export async function requestWithTimeout(
  runtime,
  url,
  options,
  timeoutCode = "CHKSZ_REQUEST_TIMEOUT",
) {
  const timeout =
    Number(options?.timeout) > 0 ? Number(options.timeout) : 20_000;
  let timer;
  try {
    return await Promise.race([
      Promise.resolve().then(() => runtime.request(url, options)),
      new Promise((_, reject) => {
        timer = setTimeout(
          () =>
            reject(
              pluginError(
                timeoutCode,
                timeoutCode === "CHKSZ_RESOLUTION_TIMEOUT"
                  ? "SPlayer 播放地址解析已达到时间上限。"
                  : `请求超过 ${timeout} 毫秒。`,
              ),
            ),
          timeout,
        );
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export const createBudgetedRequester =
  ({ runtime, deadline = Infinity, budget, clock = Date.now }) =>
  async (url, options = {}) => {
    const remaining = deadline - clock();
    if (remaining <= 0)
      throw pluginError(
        "CHKSZ_RESOLUTION_TIMEOUT",
        "SPlayer 播放地址解析已达到时间上限。",
      );
    const stageRemaining = budget ? budget.deadline - clock() : Infinity;
    if (budget && (budget.remaining <= 0 || stageRemaining <= 0)) {
      throw pluginError(
        budget.code ?? "PROVIDER_BUDGET_EXHAUSTED",
        "渠道已达到请求或时间上限。",
      );
    }
    if (budget) budget.remaining--;
    const requested = options.timeout > 0 ? options.timeout : 20_000;
    const timeout = Math.max(1, Math.min(requested, remaining, stageRemaining));
    const code =
      remaining <= Math.min(requested, stageRemaining)
        ? "CHKSZ_RESOLUTION_TIMEOUT"
        : stageRemaining <= requested
          ? (budget.code ?? "PROVIDER_BUDGET_EXHAUSTED")
          : "CHKSZ_REQUEST_TIMEOUT";
    return requestWithTimeout(runtime, url, { ...options, timeout }, code);
  };
