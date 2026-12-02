import { test } from 'node:test';
import assert from 'node:assert/strict';
import { audioClockSnapshot } from '../src/clocks.js';

test('without AudioContext, snapshot stays labelled and track-safe', () => {
  const snap = audioClockSnapshot({
    context: null,
    trackSeconds: 12.5,
    displayNowMs: 1000,
    displayDeltaSeconds: 0.016,
  });
  assert.equal(snap.ready, false);
  assert.equal(snap.contextState, 'none');
  assert.equal(snap.trackTimeSeconds, 12.5);
  assert.equal(snap.presentationMode, 'No AudioContext yet');
  assert.equal(snap.contextTimeSeconds, null);
});

test('latency fallback labels presentation when getOutputTimestamp is missing', () => {
  const context = {
    state: 'running',
    currentTime: 2.5,
    sampleRate: 48000,
    baseLatency: 0.01,
    outputLatency: 0.02,
  };
  const snap = audioClockSnapshot({
    context,
    trackSeconds: 1.25,
    displayNowMs: 5000,
    displayDeltaSeconds: 0.05,
  });
  assert.equal(snap.ready, true);
  assert.equal(snap.presentationMode, 'Latency fallback');
  assert.equal(snap.presentationContextSeconds, 2.47);
  assert.equal(snap.contextTimeSeconds, 2.5);
  assert.equal(snap.trackTimeSeconds, 1.25);
});

test('output timestamp mode uses performance↔context bridge when stamp is valid', () => {
  const context = {
    state: 'running',
    currentTime: 10,
    sampleRate: 44100,
    baseLatency: 0,
    outputLatency: 0,
    getOutputTimestamp() {
      return { contextTime: 9.5, performanceTime: 1000 };
    },
  };
  const snap = audioClockSnapshot({
    context,
    trackSeconds: 3,
    displayNowMs: 1250,
    displayDeltaSeconds: 1, // capped to 0.1
  });
  assert.equal(snap.presentationMode, 'Output timestamp');
  assert.equal(snap.presentationContextSeconds, 9.75);
  assert.equal(snap.displayDeltaSeconds, 0.1);
});

test('invalid track or delta values stay finite and non-negative', () => {
  const snap = audioClockSnapshot({
    context: null,
    trackSeconds: Number.NaN,
    displayNowMs: 0,
    displayDeltaSeconds: -2,
  });
  assert.equal(snap.trackTimeSeconds, 0);
  assert.equal(snap.displayDeltaSeconds, 0);
});
