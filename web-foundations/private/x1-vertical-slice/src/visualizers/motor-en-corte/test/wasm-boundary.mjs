import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const bytes = await readFile(new URL('../public/wasm/visualizer_kernel.wasm', import.meta.url));
const { instance } = await WebAssembly.instantiate(bytes);
const { smooth, aperture, core_scale, radiance } = instance.exports;
const { engine_rpm, crank_advance, crank_seed, crank_sync, combustion, spark, heat, flame } = instance.exports;
for (const fn of [smooth, aperture, core_scale, radiance, engine_rpm, crank_advance, crank_seed, crank_sync, combustion, spark, heat, flame]) {
  assert.equal(typeof fn, 'function');
}
const hostile = [-Infinity, -100, 0, 0.5, 1, 100, Infinity, NaN];
for (const input of hostile) {
  for (const previous of hostile) {
    const value = smooth(previous, input, 1 / 60, 0.22);
    assert.ok(Number.isFinite(value) && value >= 0 && value <= 1);
  }
  for (const [fn, min, max] of [[aperture, 0.12, 1.22], [core_scale, 0.72, 1.3], [radiance, 0.15, 1.25]]) {
    const value = fn(input);
    assert.ok(Number.isFinite(value) && value >= min - 1e-6 && value <= max + 1e-6);
  }
}
const replay = (hz) => {
  let state = 0;
  for (let i = 0; i < hz; i++) state = smooth(state, 0.8, 1 / hz, 0.22);
  return state;
};
assert.ok(Math.abs(replay(30) - replay(144)) < 1e-5, 'smoothing must use seconds, not frames');
assert.equal(replay(60), replay(60), 'same inputs must replay identically');
assert.equal(smooth(0.4, 1, 0, 0.22), Math.fround(0.4));
assert.equal(aperture(0), aperture(NaN));

// Motor en corte: mismas garantías a través del binario Wasm (Designed ranges).
const CYCLE = Math.fround(4 * Math.PI);
const within = (value, min, max, label) => assert.ok(Number.isFinite(value) && value >= min && value <= max, `${label} → ${value}`);
for (const a of hostile) {
  within(spark(a), 0, 1, `spark(${a})`);
  within(crank_seed(a), 0, CYCLE, `crank_seed(${a})`);
  for (const b of hostile) {
    for (const c of hostile) {
      for (const character of hostile) within(engine_rpm(a, b, c, character), 900, 7500, `engine_rpm(${a}, ${b}, ${c}, ${character})`);
      within(heat(a, b, c), 0, 1, `heat(${a}, ${b}, ${c})`);
      within(combustion(a, b, c), 0, 1, `combustion(${a}, ${b}, ${c})`);
      within(crank_advance(a, b, c), 0, CYCLE, `crank_advance(${a}, ${b}, ${c})`);
      assert.ok(crank_advance(a, b, c) < CYCLE, 'crank angle stays below 4π');
      for (const d of hostile) for (const e of hostile) within(flame(a, b, c, d, e), 0, 1, `flame(${a}, ${b}, ${c}, ${d}, ${e})`);
    }
  }
}
assert.equal(crank_seed(0), 0, 'restart seeds the crank at 0');
for (const a of hostile) for (const b of hostile) within(crank_sync(a, b), 0, CYCLE, `crank_sync(${a}, ${b})`);
for (let degrees = 0; degrees < 720; degrees += 7) {
  const synced = crank_sync(degrees * Math.PI / 180, 1);
  const strongest = Math.max(...[0, 1, 2, 3].map((cylinder) => combustion(synced, cylinder, 1)));
  assert.ok(strongest > 0.85, `onset at ${degrees}° fires a cylinder (${strongest})`);
}
assert.equal(crank_sync(1.25, 0), Math.fround(1.25), 'no onset, no change');
assert.equal(crank_seed(7.3), crank_seed(7.3), 'seek seeds are repeatable');
for (const bad of [-0.01, NaN, Infinity, 5]) assert.equal(crank_advance(2, 5000, bad), Math.fround(2), `discontinuity ${bad}`);
const replayEngine = (hz) => {
  let rpm = 900, hot = 0;
  for (let i = 0; i < hz; i++) { rpm = engine_rpm(rpm, 0.6, 1 / hz, 1); hot = heat(hot, 0.6, 1 / hz); }
  return [rpm, hot];
};
assert.ok(Math.abs(replayEngine(30)[0] - replayEngine(144)[0]) < 1, 'rpm uses seconds, not frames');
assert.ok(Math.abs(replayEngine(30)[1] - replayEngine(144)[1]) < 1e-3, 'heat uses seconds, not frames');
assert.equal(combustion(0, 4, 1), 0, 'cylinder index is validated in Rust');
assert.equal(engine_rpm(900, 0.6, 0.1, NaN), engine_rpm(900, 0.6, 0.1, 1), 'character is validated in Rust');
assert.ok(engine_rpm(900, 0.6, 0.1, 2) > engine_rpm(900, 0.6, 0.1, 0), 'Carreras rises faster than Tranquilo');
console.log('Wasm ABI: finite bounds, explicit state, replay and frame-rate invariance passed (kernel + engine)');
