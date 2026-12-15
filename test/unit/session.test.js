import assert from "node:assert/strict";
import { test } from "node:test";
import { createSessions } from "../../src/core/session.js";

function host(saved = {}, notify = true) {
  const values = { ...saved }, listeners = new Map();
  const runtime = { getSetting: (key) => values[key], appVersion: "1.1.0", apiLevel: 2 };
  if (notify) runtime.onSettingChange = (key, listener) => { listeners.set(key, listener); };
  return { runtime, listeners,
    register() { if (!("thirdPartyFallback" in values)) values.thirdPartyFallback = true; },
    change(key, value) { values[key] = value; listeners.get(key)?.(value); } };
}

for (const value of [undefined, null, "", true, false]) {
  test(`third-party default and explicit setting ${String(value)} survive registration and reload`, () => {
    const h = host({ thirdPartyFallback: value });
    const sessions = createSessions(h.runtime, []);
    h.register();
    assert.equal(sessions.getSession().config.thirdPartyFallback, value !== false);
    h.change("thirdPartyFallback", false);
    assert.equal(sessions.getSession().config.thirdPartyFallback, false);
    assert.equal(createSessions(h.runtime, []).getSession().config.thirdPartyFallback, false);
  });
}

test("provider-private slots and pending work are isolated on configuration changes", () => {
  const h = host();
  const sessions = createSessions(h.runtime, [{ id: "custom", createState: () => ({ count: 0 }) }]);
  const first = sessions.getSession();
  first.providers.custom.count++;
  first.pending.set("held", Promise.resolve());
  h.change("apiKey", "chksz_example_next");
  const next = sessions.getSession();
  assert.equal(next.providers.custom.count, 0);
  assert.equal(next.pending.size, 0);
  assert.throws(() => sessions.assertCurrentSession(first), { code: "CHKSZ_CONFIG_CHANGED" });
});

test("every declared setting attaches without a version gate and invalidates identical-value notifications", () => {
  const h = host();
  const sessions = createSessions(h.runtime, []);
  assert.equal(h.listeners.size, 11);
  for (const key of h.listeners.keys()) {
    const first = sessions.getSession();
    h.change(key, h.runtime.getSetting(key));
    assert.notEqual(sessions.getSession(), first, key);
    assert.throws(() => sessions.assertCurrentSession(first), { code: "CHKSZ_CONFIG_CHANGED" });
  }
});

for (const mode of ["missing", "throwing", "nonattaching", "partial"]) {
  test(`configuration signatures remain effective with ${mode} notifications`, () => {
    const h = host({}, mode !== "missing");
    if (mode === "throwing") h.runtime.onSettingChange = () => { throw Error("attachment failed"); };
    if (mode === "nonattaching") h.runtime.onSettingChange = () => false;
    if (mode === "partial") {
      const attach = h.runtime.onSettingChange;
      h.runtime.onSettingChange = (key, listener) => {
        if (key === "apiKey") throw Error("unsupported");
        attach(key, listener);
      };
    }
    const sessions = createSessions(h.runtime, []);
    const first = sessions.getSession();
    assert.equal(first.config.thirdPartyFallback, true);
    h.change("thirdPartyFallback", false);
    assert.equal(sessions.getSession().config.thirdPartyFallback, false);
    assert.throws(() => sessions.assertCurrentSession(first), { code: "CHKSZ_CONFIG_CHANGED" });
    const next = sessions.getSession();
    h.change("apiKey", "chksz_test_new");
    assert.notEqual(sessions.getSession(), next);
  });
}
