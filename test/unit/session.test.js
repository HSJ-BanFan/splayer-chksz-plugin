import assert from "node:assert/strict";
import { test } from "node:test";
import { createSessions } from "../../src/core/session.js";

function host(saved = {}, notify = true) {
  const values = { ...saved };
  const listeners = new Map();
  const runtime = {
    getSetting: (key) => values[key],
    appVersion: "1.2.1",
    apiLevel: 5,
  };
  if (notify)
    runtime.onSettingChange = (key, listener) => {
      listeners.set(key, listener);
    };
  return {
    runtime,
    register() {
      if (!("thirdPartyFallback" in values)) values.thirdPartyFallback = false;
    },
    change(key, value) {
      values[key] = value;
      listeners.get(key)?.(value);
    },
  };
}

test("legacy consent survives host default insertion while explicit false wins", () => {
  const old = host({ jianbinFallback: true });
  const sessions = createSessions(old.runtime, []);
  old.register();
  assert.equal(sessions.getSession().config.thirdPartyFallback, true);
  old.change("thirdPartyFallback", false);
  assert.equal(sessions.getSession().config.thirdPartyFallback, false);
  const explicit = host({ jianbinFallback: true, thirdPartyFallback: false });
  assert.equal(
    createSessions(explicit.runtime, []).getSession().config.thirdPartyFallback,
    false,
  );
});

test("hosts without change notification keep ambiguous migrated consent off", () => {
  const old = host({ jianbinFallback: true }, false);
  const sessions = createSessions(old.runtime, []);
  old.register();
  assert.equal(sessions.getSession().config.thirdPartyFallback, false);
  old.change("thirdPartyFallback", true);
  assert.equal(sessions.getSession().config.thirdPartyFallback, true);
});

test("provider-private slots and pending work are isolated on configuration changes", () => {
  const h = host();
  const sessions = createSessions(h.runtime, [
    { id: "custom", createState: () => ({ count: 0 }) },
  ]);
  const first = sessions.getSession();
  first.providers.custom.count++;
  h.change("apiKey", "chksz_example_next");
  const next = sessions.getSession();
  assert.equal(next.providers.custom.count, 0);
  assert.throws(() => sessions.assertCurrentSession(first), {
    code: "CHKSZ_CONFIG_CHANGED",
  });
});

for (const mode of ["throwing", "unreliable", "unverified-version"]) {
  test(`legacy migration fails closed with ${mode} listener but explicit new true works`, () => {
    const h = host({ jianbinFallback: true });
    if (mode === "throwing")
      h.runtime.onSettingChange = () => {
        throw Error("attachment failed");
      };
    if (mode === "unreliable") h.runtime.onSettingChange = () => false;
    if (mode === "unverified-version") h.runtime.appVersion = "1.1.0";
    const sessions = createSessions(h.runtime, []);
    h.register();
    assert.equal(sessions.getSession().config.thirdPartyFallback, false);
    h.change("thirdPartyFallback", true);
    assert.equal(sessions.getSession().config.thirdPartyFallback, true);
  });
}

test("new null and empty saved values migrate only with verified notifications", () => {
  for (const value of [null, ""]) {
    const h = host({ thirdPartyFallback: value, jianbinFallback: true });
    const sessions = createSessions(h.runtime, []);
    h.register();
    assert.equal(sessions.getSession().config.thirdPartyFallback, true);
    h.change("thirdPartyFallback", "");
    assert.equal(sessions.getSession().config.thirdPartyFallback, false);
    h.change("apiKey", "chksz_test_new");
    assert.equal(sessions.getSession().config.thirdPartyFallback, false);
  }
});
