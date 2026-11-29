/**
 * A provider owns its private state, availability, request policy and capabilities.
 * @typedef {Object} SourceProvider
 * @property {string} id
 * @property {string} name
 * @property {"primary"|"thirdParty"} tier
 * @property {string[]} stages
 * @property {string[]} supportedSources
 * @property {Object} capabilities resolveUrl, search, lyric and/or cover functions
 * @property {function():Object} createState
 * @property {function(Object,Object):Object} checkAvailability {ok, reason?, code?}
 * @property {function(Error):string} classifyError candidate, service or terminal
 * @property {function(Object,Error):void} [onServiceError]
 */
export function validateProviders(providers) {
  const ids = new Set();
  for (const provider of providers) {
    if (
      !provider.id ||
      ids.has(provider.id) ||
      !["primary", "thirdParty"].includes(provider.tier) ||
      !Array.isArray(provider.stages) ||
      !Array.isArray(provider.supportedSources) ||
      typeof provider.createState !== "function" ||
      typeof provider.checkAvailability !== "function" ||
      typeof provider.classifyError !== "function" ||
      !provider.capabilities
    )
      throw new Error("Invalid provider contract.");
    ids.add(provider.id);
  }
  return providers;
}
