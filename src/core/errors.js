export const pluginError = (code, message, extra = {}) =>
  Object.assign(new Error(message), { code, ...extra });
export const isHostCancellationError = (error) =>
  ["PLUGIN_CANCELLED", "PLUGIN_ABORTED", "ABORT_ERR", "ERR_ABORTED"].includes(
    String(error?.code),
  ) || error?.name === "AbortError";
export const isResolutionTimeoutError = (error) =>
  error?.code === "CHKSZ_RESOLUTION_TIMEOUT";
export const isConfigChangedError = (error) =>
  error?.code === "CHKSZ_CONFIG_CHANGED";
export const isTerminalError = (error) =>
  isHostCancellationError(error) ||
  isResolutionTimeoutError(error) ||
  isConfigChangedError(error);
export const isRequestTimeoutError = (error) =>
  error?.code === "CHKSZ_REQUEST_TIMEOUT";
export const isHostRequestTimeoutError = (error) =>
  [
    "PLUGIN_REQUEST_TIMEOUT",
    "REQUEST_TIMEOUT",
    "ETIMEDOUT",
    "ESOCKETTIMEDOUT",
  ].includes(String(error?.code)) || error?.name === "TimeoutError";
