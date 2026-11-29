import assert from "node:assert/strict";
import { test } from "node:test";
import {
  trackMatcher,
  normaliseCandidate,
  parseDurationSeconds,
} from "../../src/core/matcher.js";

test("pure matcher preserves version, artist and duration negative controls", () => {
  const track = { name: "Song", singer: "Artist", interval: "04:00" };
  assert.equal(
    trackMatcher.score(track, {
      name: "Song",
      singer: "Artist",
      interval: 240,
    }),
    2,
  );
  for (const mismatch of [
    { name: "Song (Live)" },
    { singer: "Other" },
    { interval: 100 },
  ]) {
    assert.equal(trackMatcher.score(track, { ...track, ...mismatch }), 0);
  }
  assert.equal(trackMatcher.score({ ...track, name: "Song (Live)" }, track), 1);
  assert.equal(
    trackMatcher.keyword({ ...track, name: "Song - Live" }),
    "Song Artist",
  );
  assert.equal(
    trackMatcher.score(
      { ...track, name: "Song (Live)" },
      { ...track, interval: undefined },
      { requireDurationForRelaxed: true },
    ),
    0,
  );
  assert.equal(parseDurationSeconds(240000), 240);
  assert.equal(parseDurationSeconds("04:00"), 240);
  assert.equal(
    normaliseCandidate({ name: "Song", artist: "Artist" }).singer,
    "Artist",
  );
});
