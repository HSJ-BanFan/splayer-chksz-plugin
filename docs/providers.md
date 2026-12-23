# Provider lifecycle

The runtime entry builds the provider registry, sessions, delivery probe and router, then registers SPlayer's four actions. scripts/build.mjs exports bundlePlugin() and bundles the ESM entry into a neutral ES2022 IIFE. esbuild is a locked development dependency; the installed artifact needs no npm package, Node builtin or polyfill. src/meta.js defines the banner with the package version supplied at build time.

## Add, replace or remove a channel

1. Implement src/providers/<channel>/index.js using src/providers/contract.js. Declare a unique ID, display name, privacy tier, supported stages and host sources. Supply createState(), checkAvailability(), classifyError() and only the capabilities implemented.
2. Add its factory to createDefaultProviders() in src/providers/registry.js. Removal means deleting the factory registration and directory; the router needs no channel-specific changes.
3. Test capabilities directly and the built artifact through test/plugin-host.js. Cover disabled/opt-out, mismatch, service failures, cancellation and deadlines before using a real service.

Host sources are wy, tx and kg. Host identity fields live in core/platforms.js; new host platforms require a verified SPlayer contract. Providers receive the runtime, session interface and shared probe. URL tasks contain source, id, logical quality, normalized track and stage. Context contains state, deadline, global request budget, redacted attempts, a generic requester and a private map. Durable session values belong in state.providers[id]; per-resolution retries and budgets belong in the private map. Bodian owns its device ID, unlock expiry/pending request and search/URL caches.

Provider redaction rules extend generic query-value redaction. ChKSz registers its key pattern. Optional service-error hooks run for service failures; candidate absence/mismatch does not open the breaker. Only host cancellation, configuration changes and the global deadline terminate unrelated eligible providers. ChKSz retains its pure-delivery and unrelated-404 fallback guards.

## Routing and settings

Default slots are same/primary → same/thirdParty → cross/primary → cross/thirdParty (`wy`), while `tx` and `kg` use `SOURCE_ROUTES` (`same/thirdParty → same/primary → cross/primary → cross/thirdParty`) so QQ and Kugou avoid chronic upstream 502/503 probes when Bodian is enabled. fallbackChannelOrder accepts comma/newline-separated IDs and reorders within a slot; unknown IDs are ignored. disabledChannels prevents every capability and initialization request for that provider.

Bodian has id bodian, name 波点, tier thirdParty, stages [same] and supportedSources [wy, tx, kg]. For NetEase (`wy`), its order is ChKSz original platform → Bodian → ChKSz cross-platform; for QQ (`tx`) and Kugou (`kg`), its order is Bodian → ChKSz original platform → ChKSz cross-platform, once per resolution. A hit avoids later traffic; a miss, cooldown or opt-out retains ChKSz. thirdPartyFallback defaults true. Missing/invalid keys and ChKSz 401/402/403/429 errors affect only ChKSz. Explicit false or disabledChannels: bodian sends zero Bodian requests. NetEase public artwork remains key-free unless ChKSz is disabled. The separate QQ public-search fallback belongs to ChKSz and is controlled by directSearchFallback; its results need ChKSz playback resolution.

Undefined, null and empty thirdPartyFallback values use the true default. Explicit false stays off through registration, reload and other setting changes. When runtime.onSettingChange exists, attach keyed listeners safely for all eleven settings without an app-version gate. Every notification invalidates the active session, including identical values and quick false/true toggles. Old requests cannot unlock, cache or return results in a replacement session. Missing or throwing hooks do not block startup; readConfig signatures remain the fallback detector.

## Bodian HTTPS protocol

Search uses https://search.kuwo.cn/r.s comprehensive search and the first content entry containing musicpage.abslist. Decode common HTML entities, extract numeric MUSICRID and match title, artist and supplied duration within twenty seconds. Live/Remix cannot replace an original. Prefer higher scores; preserve server order on ties; use at most three candidates, one in economy mode.

Unlock uses the verified POST to https://bd-api.kuwo.cn/api/service/advert/watch with its fixed query/payload and mobile headers. The eleven-digit device ID is stable within a session and shared by audio requests. Unlock expiry is clamped to 120–1800 seconds with a sixty-second margin. Concurrent callers share one actual request; after initiator cancellation a waiter can retry using its own remaining budget. Business code 20018 invalidates only the unlock generation used, re-unlocks and retries audio once. Repeated rejection is a service failure.

Playback uses /api/play/music/v2/audioUrl: strip non-alphanumerics from the unsigned query, sort its characters, and compute RFC 1321 UTF-8 MD5 over kuwotest + sorted + pathname. src/providers/bodian/md5.js implements UTF-8 internally, without host crypto or encoder helpers. Lossless/hi-res requests try 2000kflac then 320kmp3; other qualities use 320kmp3. Prefer valid HTTPS audioHttpsUrl, otherwise valid HTTP(S) audioUrl. FLAC or bitrate ≥1000 reports lossless; other supplied fields report hq, with the ladder quality used if absent. Never report hi-res or invent an expiry.

Strict delivery probes reject text or empty payloads. Candidate errors allow downgrade or another candidate. Network, invalid JSON, unlock failures, request timeouts and service HTTP errors cool only Bodian. Redact devid, qimei36, sign and token. Search and URL caches last at most five minutes, even for unknown-expiry Bodian URLs; valid empty search results last sixty seconds. Cache hits check session/deadlines and avoid network charges.

## Breakers and budgets

core/circuit-breaker.js owns closed/open/half-open state with 2m, 10m, 30m and up to 2h service backoff. Positive Retry-After can extend it, capped at 2h. One half-open ticket runs at a time. Success resets recovery; skips, misses and candidate failures preserve history. Racing successes cannot reset newer failures; concurrent failures cannot double-advance backoff, and longer Retry-After only extends active cooldowns.

ChKSz separates account, platform playback, search and QQ public-search channels. Bodian uses the router-managed bodian channel. ChKSz cross-platform gets eight API requests/ten seconds (four requests in economy mode). Bodian gets six actual requests/five seconds (four requests in economy mode), including probes. Search/unlock/audio timeouts are 3500/3000/3500ms, clamped to stage/global deadlines. ChKSz defaults are 8000ms for /api/qq_music and /api/kugou_music, 12000ms for other endpoints, also clamped. The router enforces an eighteen-second resolution deadline and global request cap, including probes.

With runtime.storage.get/set, breakers load asynchronously and coalesce writes under breaker:v1:<channelId>. hydrate(ids) waits for relevant entries together, up to 100ms per entry before admission; this counts toward resolution time. Fast storage restores cooldown before the first song. Registration does not wait. Missing, throwing, rejected, corrupt or mismatched storage uses memory. Hanging/slower storage uses memory after 100ms and ignores late loads; an unavailable persisted cooldown cannot be enforced.

Only failure history, deadlines and a configuration fingerprint persist; raw keys/settings never do. Configuration generations, mutation revisions and serialized writes stop stale loads/writes replacing new sessions. Acquire does not increment the mutation revision; callers bypassing hydration close pending loads before admission. Request/metadata caches remain in memory.

Every ChKSz account/platform/direct-search ticket joins the router context's shared ticket set. Total timeout releases tickets before rejecting, even while an inner request is pending. Cancellation/session disposal release tickets without resetting failures. A scope retains its original context: expired/invalidated work cannot classify late responses, cache or complete recovery, including early timer firing. A reserved playback probe is unavailable to concurrent callers; an availability/acquire race still allows eligible later providers and cross-platform stages.

## Evidence boundaries

Dependency installation, build, byte parity, artifact smoke, npm test, syntax and the Feature Map reference check are offline gates. VM traffic, clocks, settings and responses are synthetic. The plugin is listed in the SPlayer official plugin marketplace and also supports importing the script downloaded from GitHub. These gates do not install the artifact or modify SPlayer data. Real playback needs the separate SPlayer procedure and attribution to the installed artifact. API resolution, native decoding, progress/seek, full-track end and audible output remain distinct verdicts.
