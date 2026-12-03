// Engine simulation state, owned by the host and advanced by Rust one frame at a time.
// Rust keeps no state: every call receives the previous value and returns the next one.
// No DOM and no Three.js here, so the simulation can be tested in Node with any kernel.
import { createOnsetDetector } from './rhythm.js';

export const IDLE_RPM = 900;
/** Seconds the onset indicator stays lit after an onset (Designed). */
const ONSET_FLASH = 0.15;
/** Recent onsets kept for the ?test diagnostics. */
const ONSET_LOG_SIZE = 256;

const restState = () => ({ angle: 0, rpm: IDLE_RPM, heat: 0, flame: 0, combustion: [0, 0, 0, 0], spark: 0 });

export function createEngineSim() {
  const state = restState();
  const onsets = createOnsetDetector();
  const onsetLog = [];
  let previousMediaTime = 0;
  let onsetFlash = 0;

  return {
    /** Current engine state: angle (0–4π), rpm, heat, flame, combustion[4], spark. */
    state,
    onsets,
    onsetLog,
    /** True while the onset indicator should be lit. */
    get onsetLit() { return onsetFlash > 0; },

    /**
     * Discontinuity (seek, restart, track change, hidden tab): reseed, never replay.
     * Without a kernel yet, the crank starts at 0, which equals `crank_seed(0)`.
     */
    reset(kernel, time = 0) {
      Object.assign(state, restState(), { angle: kernel ? kernel.crank_seed(time) : 0 });
      previousMediaTime = time;
      onsets.reset(time);
      onsetFlash = 0;
      onsetLog.length = 0;
    },

    /**
     * One frame. `levels` are the smoothed relative levels; `relativeBass` is the bass level
     * before smoothing (onsets need the attack). `running` is false while paused or seeking:
     * then media time does not advance the crank and no onset can be detected.
     * Returns whether this frame was an onset.
     */
    step(kernel, { time, delta, running, levels, relativeBass, character, sync }) {
      const onset = running && onsets.update({ bass: relativeBass, time }).onset;
      // Media time drives the crank: paused audio → zero media delta → frozen crank.
      const mediaDelta = running ? time - previousMediaTime : 0;
      previousMediaTime = time;
      state.rpm = kernel.engine_rpm(state.rpm, levels.rms, delta, character);
      state.angle = kernel.crank_advance(state.angle, state.rpm, mediaDelta);
      // Onset sync: Rust moves the crank to the nearest power-stroke TDC, and that frame's
      // explosion uses the attack level, because the smoothed level has not risen yet.
      const synced = onset && sync;
      if (synced) state.angle = kernel.crank_sync(state.angle, 1);
      const fuel = synced ? Math.max(levels.bass, relativeBass) : levels.bass;
      state.heat = kernel.heat(state.heat, levels.rms, delta);
      state.flame = kernel.flame(state.flame, levels.bass, levels.rms, delta, character);
      for (let i = 0; i < 4; i++) state.combustion[i] = kernel.combustion(state.angle, i, fuel);
      state.spark = kernel.spark(levels.high);

      if (onset) {
        onsetFlash = ONSET_FLASH;
        onsetLog.push({ time, combustion: Math.max(...state.combustion) });
        if (onsetLog.length > ONSET_LOG_SIZE) onsetLog.shift();
      } else {
        onsetFlash = Math.max(0, onsetFlash - delta);
      }
      return onset;
    },

    /** Copy of the state for the module and diagnostics (the module never mutates ours). */
    snapshot() {
      return { ...state, combustion: [...state.combustion] };
    },
  };
}
