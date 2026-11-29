import { createSessions } from "./core/session.js";
import { createProbe } from "./core/probe.js";
import { createRouter } from "./core/router.js";
import { bindRouter } from "./core/runtime-adapter.js";
import { createDefaultProviders } from "./providers/registry.js";

const providers = [];
const sessions = createSessions(splayer, providers);
const probe = createProbe(splayer, sessions);
providers.push(...createDefaultProviders(splayer, sessions, { probe }));
bindRouter(splayer, createRouter({ runtime: splayer, sessions, providers }));
