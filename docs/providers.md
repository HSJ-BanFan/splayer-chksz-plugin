# Provider lifecycle

The runtime entry builds the provider registry, sessions, delivery probe and router, then registers SPlayer's four actions. `scripts/build.mjs` exports `bundlePlugin()` and bundles the ESM entry into a neutral ES2022 IIFE. esbuild is a locked development dependency; the installed artifact needs no npm package, Node builtin or polyfill. The metadata banner is defined in `src/meta.js` with the package version supplied at build time.

## Add, replace or remove a channel

1. Implement `src/providers/<channel>/index.js` using `src/providers/contract.js`. Declare a unique ID, display name, privacy tier, supported stages and host sources. Supply `createState()`, `checkAvailability()`, `classifyError()` and only the capabilities the channel actually implements.
2. Add its factory to `createDefaultProviders()` in `src/providers/registry.js`. Removing a provider means removing that factory registration and its directory. The router, settings and session modules require no channel-specific changes.
3. Test its capabilities directly and test the built artifact in `test/plugin-host.js`. Validate disabled, opt-out, candidate mismatch, service failure, cancellation and deadline cases before using a real service.

The existing host sources are `wy`, `tx`, `kg`. Host identity fields live in `core/platforms.js`; a provider declares which of those it supports. Supporting a new host platform also requires a verified SPlayer source contract.

Providers receive the runtime, session interface and shared probe. URL capabilities receive a task (`source`, `id`, logical `quality`, normalized `track`, `stage`) and context (`state`, `deadline`, global request budget, redacted attempt trace, generic requester and a private map). Store durable in-session values in `state.providers[id]`. Use the per-resolution private map for provider-only retry flags and budgets. Jianbin owns its cookie, pending bootstrap, forbidden retry and six-request budget; none of these fields belong to the router.

Provider-supplied redaction rules extend generic query-value redaction. ChKSz registers its own key pattern. Service errors may invoke an optional provider hook; candidate absence or mismatch does not open the service breaker. Only host cancellation, configuration changes and the global resolution deadline terminate unrelated eligible providers. Primary providers may retain a documented candidate fallback eligibility policy; ChKSz preserves the existing pure-delivery and unrelated-404 guards.

## Routing and privacy

Default slots are `same/primary` → `same/thirdParty` → `cross/primary` → `cross/thirdParty`. `fallbackChannelOrder` accepts comma or newline-separated IDs and reorders providers inside a slot. It cannot move a free provider ahead of the primary tier or move cross-platform work ahead of same-platform work. Unknown IDs are ignored. `disabledChannels` prevents all capability requests and bootstrap for that provider, including metadata.

`thirdPartyFallback` defaults false. Its explicit opt-in authorizes free providers to send song IDs or titles to their services. Missing or invalid ChKSz keys and ChKSz 401/402/403/429 failures affect ChKSz only; an eligible opted-in free provider may continue. NetEase public cover details remain available without a key, unless ChKSz is disabled. The separately configured QQ public-search fallback remains inside the primary ChKSz provider and is governed by `directSearchFallback`; its results still require ChKSz playback resolution.

## Settings migration

Capture `thirdPartyFallback` and legacy `jianbinFallback` before registering defaults. SPlayer 1.2.1's inspected host initializes missing keys with each setting's declared default, without saving that default or emitting a user-change notification. Its verified `onSettingChange(key, handler)` attaches synchronously and returns nothing; `settingsUpdate` stores a value before invoking the handler, including false equal to the cached default. Its settings setter persists and broadcasts explicit false without suppressing equal values.

Legacy true migrates only when the new saved value was undefined, null or empty and the verified 1.2.1/API level 5 notification hook attaches successfully. Any explicit new setting update revokes the migration snapshot; startup false and later false always win. Configuration changes invalidate pending work before it can send further provider requests. Reload reads the saved explicit value again.

Missing, throwing, failed or unverified hooks keep legacy migration off and log a manual re-opt-in instruction. They do not prevent startup. Explicit new true works on these hosts. Additional host versions can be admitted after reproducing their notification and persistence contract; function presence alone does not establish reliable migration.

## Breakers and budgets

`core/circuit-breaker.js` owns closed/open/half-open state, increasing service backoff of 2m, 10m, 30m and up to 2h. Positive Retry-After can extend that period, bounded at 2h. Only one half-open ticket can run concurrently; success resets recovery, while skipped/missed/candidate outcomes keep failure history. Racing successes cannot reset a newer failure; concurrent failures cannot double-advance a stage, and a longer Retry-After can only extend an active cooldown.

ChKSz keeps account-wide failures separate from platform playback, search and QQ public-search channels. Jianbin uses its own service channel. Budgets are independent: ChKSz cross-platform uses eight API requests/10 seconds (four in economy mode); Jianbin uses six requests with 4-second same-type and 6-second cross-type windows (three requests in economy mode). The router imposes an 18-second resolution deadline and global request cap, including probes. Cache hits avoid request charges but respect deadlines.

When `runtime.storage.get/set` exists, breakers load asynchronously and coalesce persistence writes under `breaker:v1:<channelId>`. Before admitting requests, `hydrate(ids)` waits for the relevant entries together, up to 100ms per entry. Fast storage restores an active cooldown before the first song's request. Registration does not wait for storage. Missing, throwing, rejecting, corrupt or wrong-scope storage uses in-memory state. A hanging or slower store also uses in-memory state after 100ms; its eventual result is ignored. This explicit fail-open limit preserves responsiveness but cannot enforce an unavailable persisted cooldown. The wait counts toward the existing resolution deadline.

Only failures, deadlines and a configuration fingerprint are stored; raw keys and settings are never stored. Configuration generations, local mutation revisions and serialized writes prevent stale loads/writes from overwriting replacement sessions. Acquiring a ticket does not increment the mutation revision; a synchronous caller that bypasses hydration closes its pending load before admission. Request/metadata caches remain in memory.

Every ChKSz account, platform and direct-search ticket joins the router context's shared ticket set. Total timeout releases these tickets before rejecting the caller, even if an inner request is still pending. Cancellation and session disposal also release tickets without resetting failure history. A scope retains its original context by reference: an expired or invalidated request cannot classify a late response, update caches or complete recovery, even if the timer fired before the injected clock reached its deadline. A reserved platform playback probe is unavailable to concurrent callers; an availability/acquire race still permits eligible later providers and cross-platform stages.

## Evidence boundaries

`npm ci`, build, in-memory byte parity, artifact smoke test, `npm test`, syntax and the Feature Map reference check are offline gates. VM requests, clocks, settings and responses are synthetic. The installed SPlayer 1.2.1 host functions were inspected and executed read-only with synthetic records to verify migration; this did not install the new artifact or change live settings. Real playback requires the repository's separate SPlayer procedure and attribution to the installed artifact. API resolution, native decoding, progress/seek, full-track end and audible output are distinct verdicts.
