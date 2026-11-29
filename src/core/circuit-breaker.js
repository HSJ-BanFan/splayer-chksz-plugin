const BACKOFF = [120_000, 600_000, 1_800_000, 7_200_000];
const MAX_BACKOFF = BACKOFF.at(-1);
const HYDRATION_TIMEOUT = 100;

// Session fingerprint only; never persist raw settings or account credentials.
const fingerprint = (scope) =>
  [17, 31, 71, 127]
    .map((seed) => {
      let hash = seed;
      for (const char of scope)
        hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
      return (hash >>> 0).toString(16).padStart(8, "0");
    })
    .join("");

export function createPersistence(storage) {
  const supported =
    typeof storage?.get === "function" && typeof storage?.set === "function";
  const queues = new Map();
  return {
    load(key) {
      return supported
        ? Promise.resolve()
            .then(() => storage.get(key))
            .catch(() => undefined)
        : Promise.resolve();
    },
    save(key, snapshot, valid) {
      if (!supported) return;
      const previous = queues.get(key) ?? Promise.resolve();
      const pending = previous
        .catch(() => {})
        .then(() => (valid() ? storage.set(key, snapshot) : undefined))
        .catch(() => {});
      queues.set(key, pending);
      pending.then(() => {
        if (queues.get(key) === pending) queues.delete(key);
      });
    },
  };
}

export function createCircuitBreaker({
  clock = Date.now,
  persistence = createPersistence(),
  scope = "",
} = {}) {
  const scopeId = fingerprint(scope);
  const entries = new Map();
  const tickets = new Set();
  let active = true;
  const snapshotOf = (entry) => ({
    scope: scopeId,
    failures: entry.failures,
    openUntil: entry.openUntil,
  });
  function entryFor(id) {
    if (!entries.has(id)) {
      const entry = {
        failures: 0,
        openUntil: 0,
        epoch: 0,
        revision: 0,
        halfProbe: null,
        scheduled: false,
        hydrated: false,
      };
      entries.set(id, entry);
      let finish;
      entry.ready = new Promise((resolve) => {
        finish = resolve;
      });
      const timer = setTimeout(() => entry.finish(), HYDRATION_TIMEOUT);
      entry.finish = () => {
        entry.hydrated = true;
        clearTimeout(timer);
        finish();
      };
      Promise.resolve()
        .then(() => persistence.load(`breaker:v1:${id}`))
        .then((saved) => {
          if (
            !active || entry.hydrated || entry.revision || saved?.scope !== scopeId
          ) return;
          if (
            !Number.isInteger(saved.failures) ||
            saved.failures < 1 ||
            saved.failures > BACKOFF.length ||
            !Number.isFinite(saved.openUntil) ||
            saved.openUntil < 0 ||
            saved.openUntil > clock() + MAX_BACKOFF
          )
            return;
          entry.failures = saved.failures;
          entry.openUntil = saved.openUntil;
        })
        .catch(() => {})
        .finally(entry.finish);
    }
    return entries.get(id);
  }
  function persist(id, entry) {
    if (entry.scheduled || !active) return;
    entry.scheduled = true;
    Promise.resolve()
      .then(() => {
        entry.scheduled = false;
        if (!active) return;
        const revision = entry.revision;
        persistence.save(
          `breaker:v1:${id}`,
          snapshotOf(entry),
          () => active && entry.revision === revision,
        );
      })
      .catch(() => {});
  }
  function acquire(id) {
    if (!active) return null;
    const entry = entryFor(id);
    if (entry.openUntil > clock() || entry.halfProbe) return null;
    // Synchronous callers opt out of pending storage; admitted traffic must never
    // be reclassified by a late snapshot. Router callers hydrate before admission.
    entry.finish();
    const token = {
      id,
      epoch: entry.epoch,
      halfOpen: entry.failures > 0,
      settled: false,
    };
    if (token.halfOpen) entry.halfProbe = token;
    tickets.add(token);
    return token;
  }
  function complete(token, outcome, retryAfterSeconds = 0) {
    if (!token || token.settled || !active) return;
    token.settled = true;
    tickets.delete(token);
    const entry = entryFor(token.id);
    if (entry.halfProbe === token) entry.halfProbe = null;
    if (entry.epoch !== token.epoch) {
      if (
        outcome === "service" &&
        entry.failures > 0 &&
        Number.isFinite(retryAfterSeconds)
      ) {
        const until =
          clock() +
          Math.min(MAX_BACKOFF, Math.max(0, retryAfterSeconds * 1000));
        if (until > entry.openUntil) {
          entry.openUntil = until;
          entry.revision++;
          persist(token.id, entry);
        }
      }
      return;
    }
    entry.revision++;
    if (outcome === "service") {
      entry.failures = Math.min(entry.failures + 1, BACKOFF.length);
      const retry = Number.isFinite(retryAfterSeconds)
        ? Math.max(0, retryAfterSeconds * 1000)
        : 0;
      entry.openUntil =
        clock() +
        Math.min(MAX_BACKOFF, Math.max(BACKOFF[entry.failures - 1], retry));
      entry.epoch++;
      persist(token.id, entry);
    } else if (outcome === "success") {
      if (entry.failures > 0) entry.epoch++;
      entry.failures = 0;
      entry.openUntil = 0;
      persist(token.id, entry);
    }
  }
  return {
    acquire,
    complete,
    hydrate(ids) {
      return Promise.all(ids.map((id) => entryFor(id).ready));
    },
    inspect(id) {
      const e = entryFor(id);
      return {
        failures: e.failures,
        openUntil: e.openUntil,
        state: e.halfProbe ? "half-open" : e.failures ? "open" : "closed",
      };
    },
    snapshot(id) {
      return snapshotOf(entryFor(id));
    },
    dispose() {
      for (const ticket of tickets) complete(ticket, "candidate");
      active = false;
      for (const entry of entries.values()) entry.finish();
    },
  };
}
