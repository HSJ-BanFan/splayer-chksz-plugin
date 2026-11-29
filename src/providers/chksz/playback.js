import { pluginError } from "../../core/errors.js";
import {
  DELIVERY_UNUSABLE_ERROR,
  buildTrackParams,
  selectQualityCandidates,
} from "./policies.js";
import { readCache } from "../../core/utils.js";

export function createPlayback(runtime, sessions, { client, probe }) {
  const { probeDelivery } = probe;
  const {
    requestJson,
    extractUrl,
    readServedQuality,
    normalisePlaybackResponse,
    readUnavailableTrack,
    rememberUnavailableTrack,
    isUnavailableQualityError,
    isTierUnavailable,
  } = client;
  const cachedBody = (state, endpoint, params) =>
    state.config.smartCache &&
    readCache(
      state.providers.chksz.responses,
      client.requestKey(endpoint, params),
    )?.body;
  const hasCachedPlayback = (state, source, id, quality) => {
    const { policy, requestedQuality } = buildTrackParams(source, id, quality);
    return selectQualityCandidates(policy, requestedQuality, state.config).some(
      ({ candidateQuality, nativeQuality }) => {
        const { params } = buildTrackParams(
          source,
          id,
          candidateQuality,
          nativeQuality,
        );
        return Boolean(
          extractUrl(cachedBody(state, policy.playback.endpoint, params)),
        );
      },
    );
  };
  const resolveOnPlatform = async (
    source,
    quality,
    id,
    requestContext = {},
  ) => {
    const { policy, requestedQuality } = buildTrackParams(source, id, quality);
    const state = requestContext.state;
    const remembered = state
      ? readUnavailableTrack(state, source, id)
      : undefined;
    if (remembered) throw remembered;

    const economyMode = state?.config.economyMode;
    let qualityCandidates = selectQualityCandidates(
      policy,
      requestedQuality,
      state?.config,
    );
    if (requestContext.cacheOnly)
      qualityCandidates = qualityCandidates.filter(
        ({ candidateQuality, nativeQuality }) => {
          const { params } = buildTrackParams(
            source,
            id,
            candidateQuality,
            nativeQuality,
          );
          return Boolean(
            extractUrl(cachedBody(state, policy.playback.endpoint, params)),
          );
        },
      );
    let body;
    let resolvedQuality = requestedQuality;

    for (const [
      index,
      { candidateQuality, nativeQuality },
    ] of qualityCandidates.entries()) {
      const { params } = buildTrackParams(
        source,
        id,
        candidateQuality,
        nativeQuality,
      );

      try {
        body = await requestJson(
          policy.playback.endpoint,
          params,
          requestContext,
        );
        if (state?.config.verifyDelivery) {
          const candidateUrl = extractUrl(body);
          if (candidateUrl) {
            const unusable = await probeDelivery(
              candidateUrl,
              state,
              requestContext.deadline,
              { globalBudget: requestContext.globalBudget },
            );
            if (unusable) throw pluginError(DELIVERY_UNUSABLE_ERROR, unusable);
          }
        }
        resolvedQuality = candidateQuality;
        break;
      } catch (error) {
        const hasFallback = index < qualityCandidates.length - 1;
        // 完整阶梯全部不可用说明是版权问题，而非某一档抖动；省配额模式的阶梯不完整，不能据此下结论。
        if (
          !hasFallback &&
          state &&
          !economyMode &&
          isUnavailableQualityError(error)
        ) {
          rememberUnavailableTrack(state, source, id, error);
        }
        if (!hasFallback || !isTierUnavailable(error)) throw error;
      }
    }

    const result = normalisePlaybackResponse(body);
    // 上报服务端实际交付的档位；响应体没有档位字段时退回请求的逻辑档位。
    result.quality = readServedQuality(body) || resolvedQuality;
    return { result, body };
  };
  return { resolveOnPlatform, hasCachedPlayback };
}
