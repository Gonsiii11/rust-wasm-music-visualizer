// Explicit onset (attack) rule for the bass band. Validated in test/rhythm.test.mjs and
// measured in the browser (docs/ONSETS.md). It finds attacks, not musical beats or bars.
//
// Rule (all constants Designed, all times in seconds of media time, never frames):
// - baseline: exponential average of the bass level with time constant `baselineTau`.
// - onset: the detector is armed, bass > max(floor, baseline · factor), bass has risen at
//   least `minRise` above its lowest value since re-arming (the valley), at least
//   `minInterval` has passed since the previous onset and `warmup` since the last reset.
// - re-arm: once bass has fallen below `release` × the attack's peak. One attack → one onset,
//   however many frames it lasts, so 30 FPS and 144 FPS find the same onsets; a held bass
//   note never re-arms, so it cannot fire again.
// - paused (no media time advance) changes nothing; time going back (loop, seek) or a gap
//   longer than `maxGap` resets it (discontinuity).
import { clamp } from './features.js';

export const ONSET_RULE = Object.freeze({
  baselineTau: 0.4,
  factor: 1.6,
  floor: 0.2,
  release: 0.6,
  minRise: 0.15,
  minInterval: 0.12,
  warmup: 0.25,
  maxGap: 0.25,
});

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

export function createOnsetDetector(rule = ONSET_RULE) {
  const state = {};
  const detector = {
    /** Discontinuity (seek, restart, track change, hidden tab): forget everything. */
    reset(time = 0) {
      Object.assign(state, {
        started: Number.isFinite(time) ? time : 0,
        lastTime: Number.isFinite(time) ? time : 0,
        baseline: 0,
        armed: true,
        peak: 0,
        valley: 0,
        lastOnset: -Infinity,
        intervals: [],
        count: 0,
      });
    },
    /**
     * One analysis frame. `bass` is the relative 0–1 bass level; `time` is media time.
     * Returns { onset, time, count, tempo } — tempo is onsets per minute from the median
     * interval of the last eight onsets (0 until there are two), not a beat-tracker BPM.
     */
    update({ bass = 0, time = 0 } = {}) {
      const result = () => ({ onset: false, time: state.lastOnset, count: state.count, tempo: detector.tempo() });
      if (!Number.isFinite(time)) return result();
      const delta = time - state.lastTime;
      if (delta === 0) return result(); // Paused or repeated frame: frozen.
      if (delta < 0 || delta > rule.maxGap) { detector.reset(time); return result(); }
      state.lastTime = time;
      const level = clamp(bass);
      const threshold = Math.max(rule.floor, state.baseline * rule.factor);
      const warm = time - state.started >= rule.warmup;
      const spaced = time - state.lastOnset >= rule.minInterval;
      const onset = warm && state.armed && spaced && level > threshold && level - state.valley >= rule.minRise;
      if (onset) {
        const interval = time - state.lastOnset;
        if (interval >= 0.25 && interval <= 2) {
          state.intervals.push(interval);
          if (state.intervals.length > 8) state.intervals.shift();
        }
        state.lastOnset = time;
        state.count++;
        state.armed = false;
        state.peak = level;
      } else if (!state.armed) {
        state.peak = Math.max(state.peak, level);
        if (level < state.peak * rule.release) { state.armed = true; state.valley = level; }
      } else {
        state.valley = Math.min(state.valley, level);
      }
      // Baseline updated after the decision, so an attack is compared with what came before it.
      state.baseline += (level - state.baseline) * (1 - Math.exp(-delta / rule.baselineTau));
      return { ...result(), onset };
    },
    tempo() {
      return state.intervals.length ? Math.round(clamp(60 / median(state.intervals), 40, 220)) : 0;
    },
    get count() { return state.count; },
  };
  detector.reset(0);
  return detector;
}
