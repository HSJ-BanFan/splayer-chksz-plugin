import { loadPlugin } from "./plugin-host.js";
import { createSessions } from "../src/core/session.js";
import { createProbe } from "../src/core/probe.js";
import { createRouter } from "../src/core/router.js";
import { createDefaultProviders } from "../src/providers/registry.js";
import { bindRouter } from "../src/core/runtime-adapter.js";

export function loadModulePlugin({ providers: injected, ...options } = {}) {
  const host = loadPlugin({ ...options, sourceText: "" });
  const providers = [];
  const sessions = createSessions(host.runtime, providers, options);
  const probe = createProbe(host.runtime, sessions);
  providers.push(...(injected ?? createDefaultProviders(host.runtime, sessions, { probe })));
  const router = createRouter({ runtime: host.runtime, sessions, providers, ...options });
  bindRouter(host.runtime, router);
  return { ...host, router, sessions, providers };
}
