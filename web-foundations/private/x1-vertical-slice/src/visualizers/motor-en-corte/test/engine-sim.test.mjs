// The host-side engine simulation, driven by the real Rust kernel compiled to Wasm
// (`npm run test:unit` builds it first).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createEngineSim, IDLE_RPM } from '../src/engine-sim.js';

const wasmPath = new URL('../public/wasm/visualizer_kernel.wasm', import.meta.url);
const { instance } = await WebAssembly.instantiate(await readFile(wasmPath));
const kernel = instance.exports;
const quiet = { rms: 0, bass: 0, mid: 0, high: 0 };
const frame = (sim, time, extra = {}) => sim.step(kernel, { time, delta: 1 / 60, running: true, levels: quiet, relativeBass: 0, character: 1, sync: true, ...extra });

test('reset seeds the crank from media time and returns to idle', () => {
  const sim = createEngineSim();
  sim.reset(kernel, 3);
  assert.equal(sim.state.angle, kernel.crank_seed(3));
  assert.equal(sim.state.rpm, IDLE_RPM);
  sim.reset(undefined, 3);
  assert.equal(sim.state.angle, 0, 'without a kernel yet the crank starts at 0');
});

test('paused audio freezes the crank; running audio advances it', () => {
  const sim = createEngineSim();
  sim.reset(kernel, 0);
  frame(sim, 0.5, { running: false });
  assert.equal(sim.state.angle, 0, 'paused');
  frame(sim, 0.5 + 1 / 60);
  assert.ok(sim.state.angle > 0, 'running');
});

test('an onset with sync on fires a cylinder; with sync off the crank keeps its phase', () => {
  const run = (sync) => {
    const sim = createEngineSim();
    sim.reset(kernel, 0);
    let t = 0;
    for (; t < 1.3; t += 1 / 60) frame(sim, t, { relativeBass: 0.02, sync });
    const onset = frame(sim, t, { relativeBass: 0.9, sync });
    return { sim, onset };
  };
  const synced = run(true);
  assert.equal(synced.onset, true);
  assert.ok(Math.max(...synced.sim.state.combustion) > 0.75, 'explosion on the attack');
  assert.equal(synced.sim.onsetLit, true);
  assert.equal(synced.sim.onsetLog.length, 1);
  const free = run(false);
  assert.equal(free.onset, true);
  const afterTdc = (angle) => angle % Math.PI;
  assert.ok(Math.abs(afterTdc(synced.sim.state.angle) - Math.PI / 90) < 1e-4, 'synced: 2° after a power-stroke TDC');
  assert.notEqual(free.sim.state.angle, synced.sim.state.angle, 'unsynced: the crank keeps its own phase');
});

test('snapshot is a copy: the module cannot change the host state', () => {
  const sim = createEngineSim();
  const copy = sim.snapshot();
  copy.combustion[0] = 1;
  copy.rpm = 0;
  assert.equal(sim.state.combustion[0], 0);
  assert.equal(sim.state.rpm, IDLE_RPM);
});
