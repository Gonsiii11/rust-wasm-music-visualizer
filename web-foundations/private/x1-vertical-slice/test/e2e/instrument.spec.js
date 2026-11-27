import { test, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

// Optional evidence for docs/evidencia: CAPTURE_REVIEW=1 npx playwright test
async function capture(page, name, selector = 'main') {
  if (!process.env.CAPTURE_REVIEW) return;
  const directory = resolve('docs/evidencia');
  await mkdir(directory, { recursive: true });
  await page.locator(selector).evaluate((node) => node.scrollIntoView({ block: 'start', behavior: 'instant' }));
  await page.waitForTimeout(150);
  await page.screenshot({ path: resolve(directory, name) });
}

// Synthetic, deterministic local file: 100 Hz bass, then a 4.5 kHz high tone, then silence.
function waveFile() {
  const rate = 48000, seconds = 14, count = rate * seconds;
  const buffer = Buffer.alloc(44 + count * 2);
  buffer.write('RIFF', 0); buffer.writeUInt32LE(buffer.length - 8, 4); buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16); buffer.writeUInt16LE(1, 20); buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(rate, 24); buffer.writeUInt32LE(rate * 2, 28); buffer.writeUInt16LE(2, 32); buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36); buffer.writeUInt32LE(count * 2, 40);
  for (let i = 0; i < count; i++) {
    const time = i / rate;
    const hz = time < 6 ? 100 : 4500;
    const value = time < 12 ? Math.sin(2 * Math.PI * hz * time) * 0.45 : 0;
    buffer.writeInt16LE(Math.round(value * 32767), 44 + i * 2);
  }
  return { name: 'bass-high-silence.wav', mimeType: 'audio/wav', buffer };
}
// Onset fixture (docs/ONSETS.md): synthetic kicks at known times. Kick = 150→50 Hz sweep with
// a 0.2 s release. Hi-hats (7 kHz bursts) sit between the regular kicks and must not count.
const ONSET_SECTIONS = {
  regular: Array.from({ length: 10 }, (_, i) => 1 + i * 0.5),
  irregular: [6.5, 6.8, 7.5, 7.95, 8.85, 9.2, 9.8, 10.6],
  silence: [], // 11.2–12.5 s
  drone: [15, 15.5, 16, 16.5], // 60 Hz drone fades in over 12.5–14.5 s; the fade is not an attack
};
const ONSET_TRUTH = Object.values(ONSET_SECTIONS).flat();
function onsetFile() {
  const rate = 48000, seconds = 17.5, count = rate * seconds;
  const buffer = Buffer.alloc(44 + count * 2);
  buffer.write('RIFF', 0); buffer.writeUInt32LE(buffer.length - 8, 4); buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16); buffer.writeUInt16LE(1, 20); buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(rate, 24); buffer.writeUInt32LE(rate * 2, 28); buffer.writeUInt16LE(2, 32); buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36); buffer.writeUInt32LE(count * 2, 40);
  const hats = ONSET_SECTIONS.regular.map((t) => t + 0.25);
  const kick = (t) => { // Phase of an exponential 150→50 Hz sweep, integrated analytically.
    const f0 = 150, f1 = 50, k = 0.06;
    const phase = 2 * Math.PI * (f1 * t + (f0 - f1) * k * (1 - Math.exp(-t / k)));
    return Math.sin(phase) * Math.exp(-t / 0.2) * 0.8;
  };
  let seed = 7;
  const noise = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 1073741824 - 1; };
  for (let i = 0; i < count; i++) {
    const time = i / rate;
    let value = 0;
    for (const at of ONSET_TRUTH) if (time >= at && time < at + 1) value += kick(time - at);
    for (const at of hats) if (time >= at && time < at + 0.05) value += Math.sin(2 * Math.PI * 7000 * time) * noise() * 0.25 * Math.exp(-(time - at) / 0.015);
    if (time >= 12.5) value += Math.sin(2 * Math.PI * 60 * time) * 0.2 * Math.min(1, (time - 12.5) / 2);
    buffer.writeInt16LE(Math.round(Math.max(-1, Math.min(1, value)) * 32767), 44 + i * 2);
  }
  return { name: 'onsets.wav', mimeType: 'audio/wav', buffer };
}
/** One-to-one matching: a detection counts if it is −50…+150 ms from an unused true attack. */
function scoreOnsets(truth, detected) {
  const used = new Set();
  const latencies = [];
  for (const at of truth) {
    const index = detected.findIndex((d, i) => !used.has(i) && d.time - at >= -0.05 && d.time - at <= 0.15);
    if (index >= 0) { used.add(index); latencies.push(detected[index].time - at); }
  }
  const hits = latencies.length;
  const sorted = [...latencies].sort((a, b) => a - b);
  return {
    truth: truth.length, detected: detected.length, hits, misses: truth.length - hits, falsePositives: detected.length - hits,
    precision: detected.length ? hits / detected.length : 1, recall: truth.length ? hits / truth.length : 1,
    medianLatencyMs: hits ? Math.round(sorted[Math.floor(hits / 2)] * 1000) : null,
    maxLatencyMs: hits ? Math.round(sorted.at(-1) * 1000) : null,
  };
}
const median = (values) => { const sorted = [...values].sort((a, b) => a - b); return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0; };
const diagnostic = (page) => page.evaluate(() => window.orreryTest());
const seed = (page, time) => page.evaluate((t) => window.engineSeed(t), time);
async function ready(page, query = '') {
  await page.goto(`?test${query}`);
  await expect(page.locator('#play')).toBeEnabled();
  await expect.poll(async () => (await diagnostic(page)).duration).toBeGreaterThan(0);
}
async function setRange(page, id, value) {
  await page.locator(`#${id}`).fill(String(value));
  await page.locator(`#${id}`).dispatchEvent('input');
}
/**
 * Sample the engine every frame inside the page for `ms` and keep the peaks. Combustion flashes
 * last ≈20° of the cycle and a slow frame can skip ≈170°, so for combustion the sampler also
 * evaluates Rust's combustion over the whole arc the crank swept since the previous frame
 * (2° steps, at that frame's bass level): what the engine did, independent of frame rate.
 */
function peaks(page, ms) {
  return page.evaluate((duration) => new Promise((done) => {
    const out = { combustion: 0, flame: 0, spark: 0, rpm: 0, bass: 0, high: 0, frames: 0 };
    const end = performance.now() + duration;
    const CYCLE = 4 * Math.PI, STEP = Math.PI / 90;
    let previousAngle;
    (function tick() {
      const d = window.orreryTest();
      out.combustion = Math.max(out.combustion, ...d.engine.combustion);
      if (previousAngle !== undefined) {
        const swept = (d.engine.angle - previousAngle + CYCLE) % CYCLE;
        for (let a = 0; a <= swept; a += STEP) {
          for (let cylinder = 0; cylinder < 4; cylinder++) {
            out.combustion = Math.max(out.combustion, window.engineCombustion(previousAngle + a, cylinder, d.levels.bass));
          }
        }
      }
      previousAngle = d.engine.angle;
      out.flame = Math.max(out.flame, d.engine.flame);
      out.spark = Math.max(out.spark, d.engine.spark);
      out.rpm = Math.max(out.rpm, d.engine.rpm);
      out.bass = Math.max(out.bass, d.levels.bass);
      out.high = Math.max(out.high, d.levels.high);
      out.frames++;
      if (performance.now() < end) requestAnimationFrame(tick); else done(out);
    })();
  }), ms);
}
function watchConsole(page) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  return errors;
}

test('engine runs on media time: rpm rises with energy, pause freezes the crank, seek and reset reseed it', async ({ page }) => {
  const errors = watchConsole(page);
  await ready(page);
  await expect(page.getByRole('heading', { name: 'Motor en corte', exact: true })).toBeVisible();
  const fresh = await diagnostic(page);
  expect(fresh.playing).toBe(false);
  expect(fresh.modelSource).toBe('glb');
  expect(fresh.engine.rpm).toBe(900);
  await page.locator('#file').setInputFiles(waveFile());
  await expect.poll(async () => (await diagnostic(page)).duration).toBe(14);
  await page.locator('#scene').focus();
  await page.keyboard.press('Space');
  await expect.poll(async () => (await diagnostic(page)).engine.rpm).toBeGreaterThan(4000);
  const turning = (await diagnostic(page)).engine.angle;
  await expect.poll(async () => (await diagnostic(page)).engine.angle).not.toBe(turning);
  await expect(page.locator('#rpm-output')).not.toHaveText('900 rpm');
  await capture(page, 'escritorio-reproduciendo.png');
  // Pause: media time stops, so the crank angle must not change for a full second.
  await page.keyboard.press('Space');
  await expect.poll(async () => (await diagnostic(page)).playing).toBe(false);
  const paused = (await diagnostic(page)).engine.angle;
  await page.waitForTimeout(1000);
  expect((await diagnostic(page)).engine.angle).toBe(paused);
  await capture(page, 'escritorio-pausa.png');
  // Seek: the crank restarts from the deterministic seed of the new time.
  await setRange(page, 'seek', 7);
  const afterSeek = await diagnostic(page);
  expect(afterSeek.engine.angle).toBe(await seed(page, afterSeek.time));
  expect(afterSeek.engine.rpm).toBeLessThan(1000);
  // Gain, mute and shortcuts still drive the single audio graph.
  await page.locator('#scene').focus();
  await page.keyboard.press('ArrowUp');
  expect((await diagnostic(page)).gain).toBeCloseTo(0.75);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('m');
  await expect(page.locator('#mute')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('m');
  await page.keyboard.press('l');
  expect((await diagnostic(page)).loop).toBe(true);
  const pausedTime = (await diagnostic(page)).time;
  await page.keyboard.press('ArrowLeft');
  expect((await diagnostic(page)).time).toBeCloseTo(Math.max(0, pausedTime - 5), 1);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Space');
  await expect.poll(async () => (await diagnostic(page)).features.high).toBeGreaterThan(0.1);
  await page.keyboard.press('?');
  await expect(page.locator('#help')).toBeVisible();
  await expect(page.locator('#help-heading')).toBeFocused();
  await capture(page, 'escritorio-ayuda.png', '#help');
  await page.keyboard.press('?');
  await expect(page.locator('#scene')).toBeFocused();
  // Reset: angle 0, idle rpm, cold engine, default controls.
  await page.keyboard.press('r');
  const reset = await diagnostic(page);
  expect(reset.playing).toBe(false); expect(reset.time).toBe(0);
  expect(reset.engine.angle).toBe(0); expect(reset.engine.rpm).toBe(900);
  expect(reset.engine.heat).toBe(0); expect(reset.engine.flame).toBe(0);
  expect(reset.gain).toBe(0.7); expect(reset.loop).toBe(false); expect(reset.muted).toBe(false);
  expect(reset.drawCalls).toBeLessThan(150);
  expect(errors).toEqual([]);
});

test('prediction (docs/PREDICCION.md): highs give sparks without explosions; bass gives explosions and flame without sparks', async ({ page }, testInfo) => {
  const errors = watchConsole(page);
  await ready(page);
  await page.locator('#file').setInputFiles(waveFile());
  await expect.poll(async () => (await diagnostic(page)).duration).toBe(14);
  await page.locator('#play').click();
  await expect.poll(async () => (await diagnostic(page)).time).toBeGreaterThan(1.5);
  const bass = await peaks(page, 3000); // ≈1.5–4.5 s: 100 Hz only
  await expect.poll(async () => (await diagnostic(page)).time, { timeout: 15000 }).toBeGreaterThan(7.5);
  const high = await peaks(page, 3000); // ≈7.5–10.5 s: 4.5 kHz only
  const result = { bass, high, date: new Date().toISOString(), browser: `${testInfo.project.use.browserName ?? 'chromium'} ${page.context().browser()?.version()}` };
  await testInfo.attach('prediction', { body: JSON.stringify(result, null, 2), contentType: 'application/json' });
  console.log('Prediction result:', JSON.stringify(result));
  expect(high.spark).toBeGreaterThan(0.5);
  expect(high.combustion).toBeLessThan(0.1);
  expect(high.flame).toBeLessThan(0.1);
  expect(bass.combustion).toBeGreaterThan(0.5);
  expect(bass.flame).toBeGreaterThan(0.5);
  expect(bass.spark).toBeLessThan(0.1);
  expect(errors).toEqual([]);
});

test('onsets (docs/ONSETS.md): attacks found at known times, none in silence, and sync fires a cylinder on each one', async ({ page }, testInfo) => {
  test.setTimeout(150000);
  const errors = watchConsole(page);
  await ready(page);
  await page.locator('#file').setInputFiles(onsetFile());
  await expect.poll(async () => (await diagnostic(page)).duration).toBe(17.5);
  const fps = page.evaluate(() => new Promise((done) => {
    let frames = 0; const start = performance.now();
    (function tick() { frames++; if (performance.now() - start < 16000) requestAnimationFrame(tick); else done(Math.round(frames * 1000 / (performance.now() - start))); })();
  }));
  await page.locator('#play').click();
  await expect.poll(async () => (await diagnostic(page)).playing).toBe(true);
  await expect.poll(async () => (await diagnostic(page)).time, { timeout: 30000, intervals: [250] }).toBeGreaterThan(17.2);
  const synced = (await diagnostic(page)).onsets;
  await expect.poll(async () => (await diagnostic(page)).playing, { timeout: 5000 }).toBe(false); // ended
  const sections = Object.fromEntries(Object.entries({ regular: [0.5, 6.2], irregular: [6.2, 11.2], silence: [11.2, 12.5], drone: [12.5, 17.5] })
    .map(([name, [from, to]]) => [name, scoreOnsets(ONSET_SECTIONS[name], synced.log.filter((d) => d.time >= from && d.time < to))]));
  const overall = scoreOnsets(ONSET_TRUTH, synced.log);
  const firedWithSync = median(synced.log.map((d) => d.combustion));
  // A/B: same file with sync off, first 6 s (regular section) only.
  await page.locator('#sync').uncheck();
  await setRange(page, 'seek', 0);
  await page.locator('#play').click();
  await expect.poll(async () => (await diagnostic(page)).playing).toBe(true);
  await expect.poll(async () => (await diagnostic(page)).time, { timeout: 20000, intervals: [250] }).toBeGreaterThan(6.2);
  const unsynced = (await diagnostic(page)).onsets;
  const firedWithoutSync = median(unsynced.log.map((d) => d.combustion));
  const droneTimes = synced.log.filter((d) => d.time >= 12.5).map((d) => Math.round(d.time * 1000) / 1000);
  const result = { overall, sections, droneTimes, tempo: synced.tempo, fps: await fps, firedWithSync, firedWithoutSync,
    date: new Date().toISOString(), browser: `chromium ${page.context().browser()?.version()}`, gpu: Boolean(process.env.PW_GPU) };
  await testInfo.attach('onsets', { body: JSON.stringify(result, null, 2), contentType: 'application/json' });
  console.log('Onset result:', JSON.stringify(result));
  // Thresholds fixed before measuring (docs/ONSETS.md).
  expect(overall.precision).toBeGreaterThanOrEqual(0.9);
  expect(overall.recall).toBeGreaterThanOrEqual(0.9);
  expect(sections.silence.detected).toBe(0);
  expect(overall.medianLatencyMs).toBeLessThanOrEqual(120);
  expect(firedWithSync).toBeGreaterThanOrEqual(0.5);
  expect(errors).toEqual([]);
});

test('cut and character: mouse and keyboard, sent to Rust, restored by reset and deterministic across pause/seek', async ({ page }) => {
  await ready(page);
  await page.locator('#scene').focus();
  await page.keyboard.press('c');
  await expect(page.locator('#cut-output')).toHaveText('80%');
  await page.keyboard.press('Shift+C');
  await page.keyboard.press('Shift+C');
  await expect(page.locator('#cut-output')).toHaveText('60%');
  await setRange(page, 'cut', 30);
  await expect(page.locator('#cut-output')).toHaveText('30%');
  expect((await diagnostic(page)).values.cut).toBeCloseTo(0.3);
  await page.locator('#character').selectOption('2');
  await expect(page.locator('#character-output')).toHaveText('Carreras');
  expect((await diagnostic(page)).values.character).toBe(2);
  // Same cut and character: pause → seek to the same time twice gives the same engine state.
  await page.locator('#file').setInputFiles(waveFile());
  await expect.poll(async () => (await diagnostic(page)).duration).toBe(14);
  const stateAt = async (time) => {
    await page.locator('#play').click();
    await expect.poll(async () => (await diagnostic(page)).engine.rpm).toBeGreaterThan(2000);
    await page.locator('#play').click();
    await expect.poll(async () => (await diagnostic(page)).playing).toBe(false);
    await setRange(page, 'seek', time);
    const { engine, values } = await diagnostic(page);
    return { angle: engine.angle, rpm: engine.rpm, heat: engine.heat, flame: engine.flame, cut: values.cut, character: values.character };
  };
  const first = await stateAt(3);
  const second = await stateAt(3);
  expect(second).toEqual(first);
  expect(first.angle).toBe(await seed(page, 3));
  await page.locator('#reset').click();
  await expect(page.locator('#cut-output')).toHaveText('70%');
  await expect(page.locator('#character')).toHaveValue('1');
  const reset = await diagnostic(page);
  expect(reset.values.cut).toBeCloseTo(0.7);
  expect(reset.engine.angle).toBe(0);
});

test('file replacement, invalid files, decode failure, rapid start/reset and ended state recover', async ({ page }) => {
  await ready(page);
  await page.locator('#file').setInputFiles(waveFile());
  await page.locator('#play').click();
  await expect.poll(async () => (await diagnostic(page)).playing).toBe(true);
  // Wait for the media 'playing' event too, so its status message cannot overwrite the next one.
  await expect(page.locator('#status')).toContainText('Sonando');
  const geometryCount = (await diagnostic(page)).geometries;
  await page.locator('#file').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('not audio') });
  await expect(page.locator('#status')).toContainText('no vacío');
  expect((await diagnostic(page)).playing).toBe(true);
  await page.locator('#file').setInputFiles({ name: 'broken.wav', mimeType: 'audio/wav', buffer: Buffer.from('broken header') });
  await expect(page.locator('#status')).toContainText('No se puede decodificar');
  await page.locator('#fixture').click();
  await page.locator('#play').click();
  await expect.poll(async () => (await diagnostic(page)).playing).toBe(true);
  for (let i = 0; i < 4; i++) {
    await page.locator('#file').setInputFiles(waveFile());
    await page.locator('#play').click();
    await page.locator('#reset').click();
  }
  await page.waitForTimeout(250);
  expect((await diagnostic(page)).playing).toBe(false);
  expect((await diagnostic(page)).geometries).toBe(geometryCount);
  await setRange(page, 'seek', 13.5);
  await page.locator('#play').click();
  await expect.poll(async () => (await diagnostic(page)).state).toBe('ended');
  expect((await diagnostic(page)).playing).toBe(false);
  await page.locator('#play').click();
  await expect.poll(async () => (await diagnostic(page)).time).toBeLessThan(3);
});

test('missing or corrupt GLB falls back to the procedural engine with a readable notice', async ({ page }) => {
  await ready(page, '&model=./models/missing.glb');
  expect((await diagnostic(page)).modelSource).toBe('procedural');
  await expect(page.locator('#model-status')).toContainText('No se pudo cargar el modelo; se muestra la versión procedural.');
  await expect(page.locator('#model-status')).toBeVisible();
  await capture(page, 'escritorio-error-modelo.png');
  await page.route('**/models/engine.glb', (route) => route.fulfill({ status: 200, contentType: 'model/gltf-binary', body: Buffer.from('glTF but not really') }));
  await ready(page);
  expect((await diagnostic(page)).modelSource).toBe('procedural');
  await expect(page.locator('#model-status')).toContainText('versión procedural');
  await page.locator('#play').click();
  await expect.poll(async () => (await diagnostic(page)).engine.rpm).toBeGreaterThan(1500);
});

test('reduced motion, native range keys and mobile resizing preserve a usable interface', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await ready(page);
  await expect(page.locator('#motion')).toBeChecked();
  await page.locator('#file').setInputFiles(waveFile());
  await page.locator('#play').click();
  await expect.poll(async () => (await diagnostic(page)).levels.rms).toBeGreaterThan(0.1);
  const camera = (await diagnostic(page)).camera;
  await page.waitForTimeout(350);
  expect((await diagnostic(page)).camera).toEqual(camera);
  await capture(page, 'escritorio-movimiento-reducido.png');
  await page.locator('#gain').focus();
  await page.keyboard.press('ArrowRight');
  expect((await diagnostic(page)).gain).toBeCloseTo(0.75);
  await page.getByText('Controles de cámara', { exact: true }).click();
  await setRange(page, 'angle', -45);
  expect((await diagnostic(page)).camera).not.toEqual(camera);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#stage-play').scrollIntoViewIfNeeded();
  await expect(page.locator('#stage-play')).toBeInViewport();
  await capture(page, 'movil-reproduciendo.png', '.stage');
  await page.locator('#help-toggle').click();
  await expect(page.locator('#help-heading')).toBeFocused();
  await expect(page.locator('#help-heading')).toBeInViewport();
  await capture(page, 'movil-ayuda.png', '#help');
  await page.keyboard.press('?');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await page.locator('#scene').evaluate((node) => node.width > 0 && node.height > 0)).toBe(true);
  await page.locator('#cut').focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#cut-output')).toHaveText('60%');
  await page.locator('#play').click();
  await expect.poll(async () => (await diagnostic(page)).features.rms).toBeLessThan(0.01);
});

test('missing Wasm has an actionable message and prevents disconnected playback', async ({ page }) => {
  await page.route('**/wasm/*.wasm', (route) => route.fulfill({ status: 404, body: '' }));
  await page.goto('?test');
  await expect(page.locator('#status')).toContainText('Rust/Wasm no se pudo cargar');
  await expect(page.locator('#play')).toBeDisabled();
});

test('production Pages subpath includes architecture and local assets', async ({ page }) => {
  await ready(page);
  await page.getByRole('link', { name: 'Ver cómo funciona por dentro' }).click();
  await expect(page.getByRole('heading', { name: 'Del sonido al motor' })).toBeVisible();
  await page.getByRole('link', { name: 'Volver al instrumento' }).click();
  await expect(page.getByRole('heading', { name: 'Motor en corte', exact: true })).toBeVisible();
});

test('professor track is credited and selectable', async ({ page }) => {
  await ready(page);
  await expect(page.getByText('© 2024 Rubén Vega Balbás & Thais Vega Egido')).toBeVisible();
  await page.locator('#thais').click();
  await expect(page.locator('#track-name')).toHaveText('Thais Theme · Owls');
  await expect(page.locator('#status')).toContainText('Listo: Thais Theme');
});

test('WebGL context loss pauses audio and recovers without a new graph', async ({ page }) => {
  await ready(page);
  await page.locator('#play').click();
  await expect.poll(async () => (await diagnostic(page)).playing).toBe(true);
  await page.locator('#scene').evaluate((canvas) => {
    const extension = canvas.getContext('webgl2').getExtension('WEBGL_lose_context');
    if (!extension) throw Error('Context-loss test extension unavailable');
    extension.loseContext();
    setTimeout(() => extension.restoreContext(), 500);
  });
  await expect(page.locator('#render-error')).toBeVisible();
  expect((await diagnostic(page)).playing).toBe(false);
  await expect(page.locator('#render-error')).toBeHidden();
  await expect(page.locator('#play')).toBeEnabled();
  await page.locator('#play').click();
  await expect.poll(async () => (await diagnostic(page)).features.rms).toBeGreaterThan(0.05);
});

test('record local playback frame timing without a hardware-independent performance claim', async ({ page }, testInfo) => {
  await ready(page);
  await page.locator('#loop').check();
  await page.locator('#play').click();
  const measurement = await page.evaluate(async () => {
    const intervals = [];
    let previous;
    await new Promise((resolve) => {
      function tick(now) {
        if (previous !== undefined) intervals.push(now - previous);
        previous = now;
        if (intervals.length < 120) requestAnimationFrame(tick); else resolve();
      }
      requestAnimationFrame(tick);
    });
    const sorted = [...intervals].sort((a, b) => a - b);
    const gl = document.createElement('canvas').getContext('webgl2');
    const info = gl?.getExtension('WEBGL_debug_renderer_info');
    return {
      averageFps: 1000 / (intervals.reduce((a, b) => a + b, 0) / intervals.length), p95FrameMs: sorted[Math.floor(sorted.length * .95)],
      gpu: info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'unknown', renderer: window.orreryTest(),
    };
  });
  await testInfo.attach('frame-timing', { body: JSON.stringify(measurement, null, 2), contentType: 'application/json' });
  console.log('Local Chromium frame timing:', JSON.stringify({ averageFps: measurement.averageFps, p95FrameMs: measurement.p95FrameMs, gpu: measurement.gpu, renderScale: measurement.renderer.renderScale }));
  expect(measurement.renderer.drawCalls).toBeLessThan(150);
});
