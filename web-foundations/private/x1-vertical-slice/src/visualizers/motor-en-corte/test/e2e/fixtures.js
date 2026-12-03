// Synthetic audio fixtures for the e2e tests and the onset score. Deterministic: the same
// bytes on every run, generated here so no recording has to be committed.

/** 16-bit mono PCM WAV at `rate` Hz; `sample(time)` returns −1…1 (clipped). */
function wav(name, seconds, sample, rate = 48000) {
  const count = Math.round(rate * seconds);
  const buffer = Buffer.alloc(44 + count * 2);
  buffer.write('RIFF', 0); buffer.writeUInt32LE(buffer.length - 8, 4); buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16); buffer.writeUInt16LE(1, 20); buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(rate, 24); buffer.writeUInt32LE(rate * 2, 28); buffer.writeUInt16LE(2, 32); buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36); buffer.writeUInt32LE(count * 2, 40);
  for (let i = 0; i < count; i++) {
    const value = Math.max(-1, Math.min(1, sample(i / rate)));
    buffer.writeInt16LE(Math.round(value * 32767), 44 + i * 2);
  }
  return { name, mimeType: 'audio/wav', buffer };
}

/** docs/PREDICCION.md: 0–6 s 100 Hz bass, 6–12 s 4.5 kHz high tone, 12–14 s silence. */
export function waveFile() {
  return wav('bass-high-silence.wav', 14, (time) => {
    const hz = time < 6 ? 100 : 4500;
    return time < 12 ? Math.sin(2 * Math.PI * hz * time) * 0.45 : 0;
  });
}

/** docs/ONSETS.md: true attack times per section of `onsetFile()`. */
export const ONSET_SECTIONS = {
  regular: Array.from({ length: 10 }, (_, i) => 1 + i * 0.5),
  irregular: [6.5, 6.8, 7.5, 7.95, 8.85, 9.2, 9.8, 10.6],
  silence: [], // 11.2–12.5 s
  drone: [15, 15.5, 16, 16.5], // 60 Hz drone fades in over 12.5–14.5 s; the fade is not an attack
};
/** Time range of each section in seconds, for scoring them separately. */
export const ONSET_RANGES = { regular: [0.5, 6.2], irregular: [6.2, 11.2], silence: [11.2, 12.5], drone: [12.5, 17.5] };
export const ONSET_TRUTH = Object.values(ONSET_SECTIONS).flat();

/**
 * Kicks at known times: 150→50 Hz sweep with a 0.2 s release. Hi-hats (7 kHz noise bursts)
 * sit between the regular kicks and must not count as bass onsets.
 */
export function onsetFile() {
  const hats = ONSET_SECTIONS.regular.map((t) => t + 0.25);
  const kick = (t) => { // Phase of an exponential 150→50 Hz sweep, integrated analytically.
    const f0 = 150, f1 = 50, k = 0.06;
    const phase = 2 * Math.PI * (f1 * t + (f0 - f1) * k * (1 - Math.exp(-t / k)));
    return Math.sin(phase) * Math.exp(-t / 0.2) * 0.8;
  };
  let seed = 7;
  const noise = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 1073741824 - 1; };
  return wav('onsets.wav', 17.5, (time) => {
    let value = 0;
    for (const at of ONSET_TRUTH) if (time >= at && time < at + 1) value += kick(time - at);
    for (const at of hats) if (time >= at && time < at + 0.05) value += Math.sin(2 * Math.PI * 7000 * time) * noise() * 0.25 * Math.exp(-(time - at) / 0.015);
    if (time >= 12.5) value += Math.sin(2 * Math.PI * 60 * time) * 0.2 * Math.min(1, (time - 12.5) / 2);
    return value;
  });
}

export const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
};

/** One-to-one matching: a detection counts if it is −50…+150 ms from an unused true attack. */
export function scoreOnsets(truth, detected) {
  const used = new Set();
  const latencies = [];
  for (const at of truth) {
    const index = detected.findIndex((d, i) => !used.has(i) && d.time - at >= -0.05 && d.time - at <= 0.15);
    if (index >= 0) { used.add(index); latencies.push(detected[index].time - at); }
  }
  const hits = latencies.length;
  return {
    truth: truth.length, detected: detected.length, hits, misses: truth.length - hits, falsePositives: detected.length - hits,
    precision: detected.length ? hits / detected.length : 1, recall: truth.length ? hits / truth.length : 1,
    medianLatencyMs: hits ? Math.round(median(latencies) * 1000) : null,
    maxLatencyMs: hits ? Math.round(Math.max(...latencies) * 1000) : null,
  };
}
