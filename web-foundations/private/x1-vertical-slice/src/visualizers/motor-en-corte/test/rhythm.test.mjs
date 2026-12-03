// Validation of the onset rule in src/rhythm.js with synthetic attack sequences.
// Signals are relative bass levels (0–1) like the ones the host passes after the level follower.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createOnsetDetector } from '../src/rhythm.js';

/** Kick drum body in the bass band: instant attack, exponential release (τ = 0.2 s). */
const kick = (t, at) => (t >= at ? Math.exp(-(t - at) / 0.2) : 0);
const level = (scene, t) => {
  const drone = scene.drone?.(t) ?? 0;
  return Math.min(1, drone + (1 - drone) * Math.max(0, ...scene.kicks.map((k) => kick(t, k))));
};
/** Run a scene at `fps` (optionally with ±30 % frame jitter) and return detected onset times. */
function detect(scene, fps, { jitter = 0, detector = createOnsetDetector() } = {}) {
  const found = [];
  let n = 0;
  for (let t = 0; t < scene.end; n++) {
    if (detector.update({ bass: level(scene, t), time: t }).onset) found.push(t);
    t += (1 / fps) * (1 + jitter * Math.sin(n * 12.9898));
  }
  return { found, detector };
}
/** Greedy one-to-one matching: a detection counts if it is 0…(frame + 20 ms) after a true attack. */
function score(truth, found, fps) {
  const used = new Set();
  let hits = 0;
  for (const at of truth) {
    const index = found.findIndex((time, i) => !used.has(i) && time >= at && time - at <= 1.3 / fps + 0.02);
    if (index >= 0) { used.add(index); hits++; }
  }
  return { hits, misses: truth.length - hits, falsePositives: found.length - hits };
}
const FRAME_RATES = [24, 30, 60, 144];
const regular = { kicks: Array.from({ length: 12 }, (_, i) => 0.5 + i * 0.5), end: 6.5 };
const irregular = { kicks: [0.5, 0.8, 1.5, 1.95, 2.85, 3.2, 3.8, 4.6], end: 5.2 };
// Bass drone that fades in over 2 s, then attacks on top: the fade itself is not an attack.
const drone = { kicks: [3, 3.5, 4, 4.5, 5, 5.5], drone: (t) => 0.35 * Math.min(1, t / 2), end: 6 };

test('regular attacks: every attack found once at every frame rate, tempo 120 per minute', () => {
  for (const fps of FRAME_RATES) {
    const { found, detector } = detect(regular, fps);
    assert.deepEqual(score(regular.kicks, found, fps), { hits: 12, misses: 0, falsePositives: 0 }, `${fps} FPS`);
    assert.equal(detector.tempo(), 120, `${fps} FPS`);
  }
});

test('irregular attacks and jittered frames: no misses, no false positives', () => {
  for (const fps of FRAME_RATES) {
    const { found } = detect(irregular, fps, { jitter: 0.3 });
    assert.deepEqual(score(irregular.kicks, found, fps), { hits: 8, misses: 0, falsePositives: 0 }, `${fps} FPS`);
  }
});

test('sustained bass: a slow fade-in is not an attack; attacks on top of it are', () => {
  for (const fps of FRAME_RATES) {
    const { found } = detect(drone, fps);
    assert.deepEqual(score(drone.kicks, found, fps), { hits: 6, misses: 0, falsePositives: 0 }, `${fps} FPS`);
  }
});

test('frame-rate independence: 30 and 144 FPS find the same attacks within one frame', () => {
  const slow = detect(irregular, 30).found;
  const fast = detect(irregular, 144).found;
  assert.equal(slow.length, fast.length);
  slow.forEach((time, i) => assert.ok(Math.abs(time - fast[i]) <= 1 / 30 + 1e-9, `${time} vs ${fast[i]}`));
});

test('silence and the noise floor never produce onsets', () => {
  const quiet = { kicks: [], drone: (t) => 0.15 * (0.5 + 0.5 * Math.sin(t * 40)), end: 5 };
  assert.deepEqual(detect({ kicks: [], end: 5 }, 60).found, []);
  assert.deepEqual(detect(quiet, 60).found, []);
});

test('a held bass note is one attack, not a stream of onsets', () => {
  const held = { kicks: [], drone: (t) => (t >= 1 ? 0.8 : 0), end: 5 };
  for (const fps of FRAME_RATES) assert.equal(detect(held, fps).found.length, 1, `${fps} FPS`);
});

test('pause freezes the detector; seek and long gaps reset it with a warm-up', () => {
  const detector = createOnsetDetector();
  let last = 0;
  for (let t = 0; t < 1; t += 1 / 60) { detector.update({ bass: 0.05, time: t }); last = t; }
  // Paused: media time does not move, so even a loud reading changes nothing.
  assert.equal(detector.update({ bass: 1, time: last }).onset, false);
  assert.equal(detector.count, 0);
  assert.equal(detector.update({ bass: 1, time: 1.01 }).onset, true, 'attack after the pause');
  // A jump of more than 0.25 s is a discontinuity: reset, then 0.25 s of warm-up.
  assert.equal(detector.update({ bass: 1, time: 5 }).onset, false);
  assert.equal(detector.count, 0, 'reset clears the count');
  assert.equal(detector.update({ bass: 1, time: 5.1 }).onset, false, 'warming up');
  detector.update({ bass: 0, time: 5.2 });
  assert.equal(detector.update({ bass: 1, time: 5.3 }).onset, true, 'armed after warm-up');
  // Loop or backward seek: time goes back → reset and warm up again.
  assert.equal(detector.update({ bass: 0, time: 0.5 }).onset, false);
  assert.equal(detector.count, 0, 'time going back resets');
  assert.equal(detector.update({ bass: 1, time: 0.6 }).onset, false, 'warming up after the loop');
  detector.reset(2);
  assert.equal(detector.tempo(), 0);
});

test('hostile readings stay safe', () => {
  const detector = createOnsetDetector();
  for (const [bass, time] of [[NaN, 0.1], [Infinity, 0.2], [-3, 0.3], [0.5, NaN], [0.5, Infinity], [100, 0.4]]) {
    const result = detector.update({ bass, time });
    assert.equal(typeof result.onset, 'boolean');
    assert.ok(Number.isFinite(result.tempo) && result.tempo >= 0 && result.tempo <= 220);
  }
});
