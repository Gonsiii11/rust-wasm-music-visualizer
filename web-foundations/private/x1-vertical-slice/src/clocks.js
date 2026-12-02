/**
 * Web-space clock discipline for Tidal Orrery.
 *
 * Aligned with Vibrasolids / First Light control-clock practice and the studio
 * Web Audio monograph queries (Smus, Reiss, Turner): schedule and automate on
 * AudioContext time; never treat setTimeout / rAF as the audio clock; label
 * presentation estimates when getOutputTimestamp is missing.
 *
 * This visualizer is not a sequencer or AudioWorklet synth — it still keeps
 * the same boundaries so students learn the path used in the research harness.
 */

/**
 * @param {object} args
 * @param {AudioContext | null | undefined} args.context
 * @param {number} args.trackSeconds HTMLMediaElement.currentTime (transport)
 * @param {number} args.displayNowMs performance.now() at this display frame
 * @param {number} args.displayDeltaSeconds capped seconds since last rAF
 * @returns {object} labelled clock snapshot for UI / diagnostics / tests
 */
export function audioClockSnapshot({ context, trackSeconds, displayNowMs, displayDeltaSeconds }) {
  const trackTimeSeconds = Number.isFinite(trackSeconds) ? Math.max(0, trackSeconds) : 0;
  const displayDelta = Number.isFinite(displayDeltaSeconds)
    ? Math.max(0, Math.min(0.1, displayDeltaSeconds))
    : 0;

  if (!context) {
    return {
      ready: false,
      contextState: 'none',
      contextTimeSeconds: null,
      trackTimeSeconds,
      displayDeltaSeconds: displayDelta,
      presentationContextSeconds: null,
      presentationMode: 'No AudioContext yet',
      sampleRateHz: null,
      baseLatencySeconds: null,
      outputLatencySeconds: null,
    };
  }

  const contextTimeSeconds = context.currentTime;
  const stamp = typeof context.getOutputTimestamp === 'function' ? context.getOutputTimestamp() : null;
  const stampValid =
    stamp &&
    Number.isFinite(stamp.contextTime) &&
    Number.isFinite(stamp.performanceTime) &&
    stamp.performanceTime > 0;

  let presentationContextSeconds;
  let presentationMode;
  if (stampValid) {
    presentationContextSeconds = Math.min(
      contextTimeSeconds,
      stamp.contextTime + (displayNowMs - stamp.performanceTime) / 1000,
    );
    presentationMode = 'Output timestamp';
  } else {
    const base = Number.isFinite(context.baseLatency) ? context.baseLatency : 0;
    const output = Number.isFinite(context.outputLatency) ? context.outputLatency : 0;
    presentationContextSeconds = Math.max(0, contextTimeSeconds - base - output);
    presentationMode = 'Latency fallback';
  }

  return {
    ready: true,
    contextState: context.state,
    contextTimeSeconds,
    trackTimeSeconds,
    displayDeltaSeconds: displayDelta,
    presentationContextSeconds,
    presentationMode,
    sampleRateHz: context.sampleRate,
    baseLatencySeconds: Number.isFinite(context.baseLatency) ? context.baseLatency : null,
    outputLatencySeconds: Number.isFinite(context.outputLatency) ? context.outputLatency : null,
  };
}
