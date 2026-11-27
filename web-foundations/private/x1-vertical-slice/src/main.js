import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { AudioTransport } from './audio.js';
import { clamp, createLevelFollower, formatTime, silence } from './features.js';
import { createVisualizer, musicColor } from './visualizers/engine-cutaway.js';
import { createBackdrop } from './backdrop.js';
import { createOnsetDetector } from './rhythm.js';
import './style.css';

const $ = (id) => document.getElementById(id);
const canvas = $('scene');
const params = new URLSearchParams(location.search);
const events = new AbortController();
const listen = (target, type, callback) => target.addEventListener(type, callback, { signal: events.signal });
const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
$('motion').checked = motionPreference.matches;
const KERNEL_EXPORTS = ['smooth', 'engine_rpm', 'crank_advance', 'crank_seed', 'combustion', 'spark', 'heat', 'flame', 'crank_sync'];
const CHARACTERS = ['Tranquilo', 'Deportivo', 'Carreras'];
const DEFAULT_CUT = 70;
const DEFAULT_CHARACTER = 1;
const IDLE_RPM = 900;
let kernel, renderer, orbit, visualizer, environment, backdrop, fatalError;
let modelSource = 'pending', modelNotice = 'Cargando modelo del motor…', modelNoticeIsError = false;
let disposed = false;
let contextLost = false;
let smoothed = silence();
// features: raw Computed readings. levels: Designed relative levels (follower + Rust smoothing).
const features = silence();
const levels = silence();
const follower = createLevelFollower();
// Explicit onset rule (src/rhythm.js, validated in docs/ONSETS.md). Runs on media time.
const onsets = createOnsetDetector();
const onsetLog = []; // Media times of recent onsets, for the ?test diagnostics.
let onsetFlash = 0;
// Engine state lives in the host; Rust receives it as `previous` every frame.
const engine = { angle: 0, rpm: IDLE_RPM, heat: 0, flame: 0, combustion: [0, 0, 0, 0], spark: 0 };
let previousMediaTime = 0;
let values = engineValues();
let lastFrame = performance.now();
let motionTime = 0;
let frameCount = 0, fpsStart = lastFrame, lastReadout = 0, fps = 0, frameId;
let cameraAngle = 24 * Math.PI / 180;
// Dynamic resolution (Designed): slow devices render fewer pixels instead of dropping frames.
let renderScale = 1, slowFrames = 0, fastFrames = 0;
const cameraTarget = new THREE.Vector3(0.6, 1.05, -0.2);
let cameraRadius = 3.2;
const scene = new THREE.Scene();
scene.background = new THREE.Color('#0b0d0f');
scene.fog = new THREE.Fog('#0b0d0f', 14, 32);
const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 60);

function engineValues() {
  return {
    angle: engine.angle, rpm: engine.rpm, heat: engine.heat, flame: engine.flame,
    combustion: [...engine.combustion], spark: engine.spark,
    cut: Number($('cut').value) / 100, character: Number($('character').value),
  };
}
/** Seek, restart, track change and hidden tabs are discontinuities: reseed, never replay. */
function clearHistory() {
  smoothed = silence();
  follower.reset();
  onsets.reset(transport?.audio.currentTime || 0);
  onsetFlash = 0;
  onsetLog.length = 0;
  Object.assign(features, silence());
  Object.assign(levels, silence());
  const time = transport?.audio.currentTime || 0;
  previousMediaTime = time;
  Object.assign(engine, { angle: kernel ? kernel.crank_seed(time) : 0, rpm: IDLE_RPM, heat: 0, flame: 0, combustion: [0, 0, 0, 0], spark: 0 });
  values = engineValues();
}
const transport = new AudioTransport({
  fixtureUrl: `${import.meta.env.BASE_URL}audio/fixture-tone.wav`,
  onChange: renderTransport,
  onDiscontinuity: clearHistory,
});

function renderTransport() {
  $('track-name').textContent = transport.name;
  $('status').textContent = fatalError || (!kernel ? 'Cargando Rust/Wasm…' : transport.message);
  $('status').classList.toggle('error', Boolean(fatalError) || transport.state === 'error');
  $('model-status').textContent = modelNotice;
  $('model-status').classList.toggle('error', modelNoticeIsError);
  $('play').disabled = !kernel || !renderer || !visualizer || contextLost || Boolean(fatalError);
  $('play').textContent = transport.pending ? 'Cancelar' : transport.playing ? 'Pausa' : 'Reproducir';
  $('stage-play').textContent = $('play').textContent;
  $('stage-play').disabled = $('play').disabled;
  $('mute').setAttribute('aria-pressed', String(transport.muted));
  $('mute').textContent = transport.muted ? 'Activar sonido' : 'Silenciar';
  $('gain').value = String(transport.gain);
  $('gain-output').textContent = `${Math.round(transport.gain * 100)}%`;
  $('loop').checked = transport.audio.loop;
  $('seek').max = String(transport.duration || 1);
  $('seek').disabled = !transport.duration;
  $('seek').value = String(transport.audio.currentTime);
  $('seek-output').textContent = `${formatTime(transport.audio.currentTime)} / ${formatTime(transport.duration)}`;
  $('seek').setAttribute('aria-valuetext', `${formatTime(transport.audio.currentTime)} de ${formatTime(transport.duration)}`);
}

function renderCut() {
  $('cut-output').textContent = `${$('cut').value}%`;
  $('cut').setAttribute('aria-valuetext', `Corte abierto al ${$('cut').value}%`);
}
function renderCharacter() { $('character-output').textContent = CHARACTERS[Number($('character').value)]; }
function setCut(percent) {
  $('cut').value = String(clamp(Math.round(percent / 10) * 10, 0, 100));
  renderCut();
}

function centerCamera() {
  cameraAngle = 24 * Math.PI / 180;
  $('angle').value = '24';
  $('angle-output').textContent = '24°';
  if (orbit) orbit.target.copy(cameraTarget);
  placeCamera(0);
  orbit?.update();
}
/** Frame the model's bounding sphere in whichever field of view is narrower. */
function cameraDistance() {
  const vertical = THREE.MathUtils.degToRad(camera.fov) / 2;
  const horizontal = Math.atan(Math.tan(vertical) * camera.aspect);
  return cameraRadius / Math.sin(Math.min(vertical, horizontal)) * 1.08;
}
function placeCamera(offset) {
  const distance = cameraDistance();
  const angle = cameraAngle + offset;
  camera.position.set(cameraTarget.x + Math.sin(angle) * distance * 0.94, cameraTarget.y + distance * 0.34, cameraTarget.z + Math.cos(angle) * distance * 0.94);
  camera.lookAt(cameraTarget);
  if (orbit) { orbit.minDistance = distance * 0.45; orbit.maxDistance = distance * 1.6; }
}
function resize() {
  if (!renderer || disposed) return;
  const { width, height } = canvas.getBoundingClientRect();
  if (!width || !height) return;
  const pixelRatio = Math.min(devicePixelRatio, 1.5) * renderScale;
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  if ($('drift').checked) placeCamera(0);
  visualizer?.resize({ width, height, pixelRatio });
}

try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.localClippingEnabled = true; // The cutaway uses per-material clipping planes.
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  environment = pmrem.fromScene(room, 0.04);
  scene.environment = environment.texture;
  scene.environmentIntensity = 0.55;
  room.dispose();
  pmrem.dispose();
  backdrop = createBackdrop(THREE);
  scene.add(backdrop.mesh);
  $('fps-readout').textContent = 'WebGL2 listo';
  orbit = new OrbitControls(camera, canvas);
  orbit.enablePan = false;
  orbit.enableDamping = false; // Deliberate input stops immediately; no frame-based inertia.
  orbit.minPolarAngle = 0.25;
  orbit.maxPolarAngle = Math.PI / 2 - 0.04;
  orbit.addEventListener('start', () => { $('drift').checked = false; });
  centerCamera();
} catch {
  fatalError = 'WebGL2 no está disponible. Prueba un navegador con aceleración por hardware y recarga.';
  $('render-error').hidden = false;
  $('render-error').textContent = fatalError;
}

/** The GLB is optional: any failure falls back to the procedural rig with a readable notice. */
async function loadModel() {
  const url = params.get('model') ?? `${import.meta.env.BASE_URL}models/engine.glb`;
  let model;
  try {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    model = await loader.loadAsync(url);
    modelNotice = 'Modelo del motor: david.gnzlv, CC BY 4.0.';
  } catch {
    model = undefined;
    modelNoticeIsError = true;
    modelNotice = 'No se pudo cargar el modelo; se muestra la versión procedural.';
  }
  if (disposed || !renderer) return;
  try {
    visualizer = createVisualizer({ scene, THREE, features: levels, options: { model, cut: DEFAULT_CUT / 100 } });
    // Warm-up frame: show every effect once so its geometry uploads and its shader compiles now,
    // not as a stall on the first explosion (and so GPU memory counts are stable from the start).
    visualizer.update({ values: { ...engineValues(), combustion: [1, 1, 1, 1], spark: 1, flame: 1, heat: 1 }, time: 0, motionTime: 0, delta: 0, reducedMotion: false });
    renderer.render(scene, camera);
    visualizer.update({ values: engineValues(), time: 0, motionTime: 0, delta: 0, reducedMotion: $('motion').checked });
    const root = scene.getObjectByName('Engine Cutaway');
    modelSource = root?.userData.source ?? 'procedural';
    if (model && modelSource !== 'glb') {
      modelNoticeIsError = true;
      modelNotice = 'El modelo no tiene las piezas esperadas; se muestra la versión procedural.';
    }
    const bounds = root?.userData.bounds;
    if (bounds) { cameraTarget.fromArray(bounds.center); cameraRadius = bounds.radius; }
    centerCamera();
    resize();
  } catch (error) {
    fatalError = `No se pudo construir la escena (${error.message}). Recarga la página.`;
  }
  renderTransport();
}

const observer = new ResizeObserver(resize);
observer.observe(canvas);
listen(canvas, 'webglcontextlost', (event) => {
  event.preventDefault();
  contextLost = true;
  if (transport.playing || transport.pending) void transport.toggle();
  $('render-error').hidden = false;
  $('render-error').textContent = 'Los gráficos se han interrumpido. Esperando a que WebGL2 se recupere…';
  renderTransport();
});
listen(canvas, 'webglcontextrestored', () => {
  contextLost = false;
  $('render-error').hidden = true;
  lastFrame = performance.now();
  resize();
  renderTransport();
});

listen($('play'), 'click', () => void transport.toggle());
listen($('stage-play'), 'click', () => void transport.toggle());
listen($('file'), 'change', () => { transport.loadFile($('file').files?.[0]); $('file').value = ''; });
listen($('fixture'), 'click', () => transport.useFixture());
listen($('thais'), 'click', () => transport.useThaisTheme(`${import.meta.env.BASE_URL}audio/thais_theme_owls_v2.mp3`));
listen($('seek'), 'input', () => transport.seek(Number($('seek').value)));
listen($('gain'), 'input', () => transport.setGain(Number($('gain').value)));
listen($('loop'), 'change', () => transport.setLoop($('loop').checked));
listen($('mute'), 'click', () => transport.setMuted(!transport.muted));
listen($('smoothing'), 'input', () => { $('smoothing-output').textContent = `${Number($('smoothing').value).toFixed(2)} s`; });
listen($('cut'), 'input', renderCut);
listen($('character'), 'input', renderCharacter);
listen($('view-reset'), 'click', centerCamera);
listen($('angle'), 'input', () => {
  cameraAngle = Number($('angle').value) * Math.PI / 180;
  $('angle-output').textContent = `${$('angle').value}°`;
  $('drift').checked = false;
  placeCamera(0);
  orbit?.update();
});
function motionChanged() {
  $('motion-note').textContent = $('motion').checked ? 'Motor quieto en pose de referencia. El sonido cambia la luz.' : 'Arrastra para orbitar. Rueda para acercar.';
  if ($('motion').checked) centerCamera();
}
listen($('motion'), 'change', motionChanged);
listen(motionPreference, 'change', () => { $('motion').checked = motionPreference.matches; motionChanged(); });
function reset() {
  $('smoothing').value = '0.22';
  $('smoothing-output').textContent = '0.22 s';
  $('motion').checked = motionPreference.matches;
  $('drift').checked = true;
  setCut(DEFAULT_CUT);
  $('character').value = String(DEFAULT_CHARACTER);
  renderCharacter();
  $('sync').checked = true;
  transport.reset();
  clearHistory();
  motionChanged();
  centerCamera();
}
listen($('reset'), 'click', reset);
let helpReturnFocus;
function toggleHelp() {
  const opening = $('help').hidden;
  if (opening) helpReturnFocus = document.activeElement;
  $('help').hidden = !opening;
  $('help-toggle').setAttribute('aria-expanded', String(opening));
  if (opening) {
    $('help-heading').focus({ preventScroll: true });
    $('help-heading').scrollIntoView({ block: 'start', behavior: 'instant' });
  } else {
    helpReturnFocus?.focus();
  }
}
listen($('help-toggle'), 'click', toggleHelp);
listen(document, 'keydown', (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
  const element = event.target;
  if (element.closest('input, select, textarea, [contenteditable="true"]')) return;
  if ((event.code === 'Space' || event.key === ' ') && element.closest('button, summary, a')) return;
  const key = event.key.toLowerCase();
  const actions = {
    ' ': () => { if (!$('play').disabled) void transport.toggle(); },
    l: () => transport.setLoop(!transport.audio.loop),
    m: () => transport.setMuted(!transport.muted),
    c: () => setCut(Number($('cut').value) + (event.shiftKey ? -10 : 10)),
    arrowleft: () => transport.seek(transport.audio.currentTime - 5),
    arrowright: () => transport.seek(transport.audio.currentTime + 5),
    arrowup: () => transport.setGain(transport.gain + 0.05),
    arrowdown: () => transport.setGain(transport.gain - 0.05),
    r: reset,
    '?': toggleHelp,
  };
  if (!actions[key]) return;
  event.preventDefault();
  if (event.repeat && !key.startsWith('arrow') && key !== 'c') return;
  actions[key]();
});
listen(document, 'visibilitychange', () => { lastFrame = performance.now(); clearHistory(); });

async function loadKernel() {
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}wasm/visualizer_kernel.wasm`);
    if (!response.ok) throw Error(`HTTP ${response.status}`);
    // ArrayBuffer also works on simple static hosts with an incorrect Wasm MIME type.
    const { instance } = await WebAssembly.instantiate(await response.arrayBuffer());
    if (disposed) return;
    for (const name of KERNEL_EXPORTS) {
      if (typeof instance.exports[name] !== 'function') throw Error(`falta la exportación ${name}`);
    }
    kernel = instance.exports;
    clearHistory();
  } catch (error) {
    fatalError = `Rust/Wasm no se pudo cargar (${error.message}). Ejecuta npm run build, sirve por HTTP y recarga.`;
  }
  renderTransport();
}

/** One frame of the engine simulation. All state goes in and out through Rust. */
function stepEngine(time, delta, onset = 0) {
  // Media time drives the crank: paused audio → zero media delta → frozen crank.
  const mediaDelta = transport.playing && !transport.audio.seeking ? time - previousMediaTime : 0;
  previousMediaTime = time;
  const character = Number($('character').value);
  engine.rpm = kernel.engine_rpm(engine.rpm, levels.rms, delta, character);
  engine.angle = kernel.crank_advance(engine.angle, engine.rpm, mediaDelta);
  // Onset sync: on a detected attack Rust moves the crank to the nearest power-stroke TDC,
  // and that frame's explosion uses the attack level (`onset`, unsmoothed relative bass):
  // the smoothed level has not risen yet at the instant of the attack.
  const sync = onset > 0 && $('sync').checked;
  if (sync) engine.angle = kernel.crank_sync(engine.angle, 1);
  const fuel = sync ? Math.max(levels.bass, onset) : levels.bass;
  engine.heat = kernel.heat(engine.heat, levels.rms, delta);
  engine.flame = kernel.flame(engine.flame, levels.bass, levels.rms, delta, character);
  for (let i = 0; i < 4; i++) engine.combustion[i] = kernel.combustion(engine.angle, i, fuel);
  engine.spark = kernel.spark(levels.high);
}

function renderReadouts() {
  for (const name of ['rms', 'bass', 'mid', 'high']) {
    $(`${name}-meter`).value = levels[name];
    $(`${name}-output`).textContent = `${Math.round(levels[name] * 100)}%`;
  }
  const rpm = Math.round(engine.rpm / 10) * 10;
  $('rpm-output').textContent = `${rpm.toLocaleString('es-ES')} rpm`;
  // Tachometer: 0–8000 rpm over a 240° sweep starting at −120°.
  $('tach-needle').style.transform = `rotate(${-120 + clamp(engine.rpm / 8000) * 240}deg)`;
  $('onset-output').textContent = onsets.tempo() ? `${onsets.count} · ≈${onsets.tempo()} por minuto` : String(onsets.count);
  $('onset-pulse').classList.toggle('on', onsetFlash > 0);
  document.querySelectorAll('.shift-lights span').forEach((light, i) => light.classList.toggle('on', engine.rpm >= 6000 + i * 300));
}

/** Two slow seconds lower the resolution one step (down to 50 %); four fast seconds raise it. */
function adaptResolution() {
  if (!transport.playing) return;
  slowFrames = fps < 40 ? slowFrames + 1 : 0;
  fastFrames = fps >= 57 ? fastFrames + 1 : 0;
  const next = slowFrames >= 2 ? renderScale - 0.125 : fastFrames >= 4 ? renderScale + 0.125 : renderScale;
  if (next >= 0.5 && next <= 1 && next !== renderScale) {
    renderScale = next;
    slowFrames = fastFrames = 0;
    resize();
  }
}

function animate(now) {
  if (disposed) return;
  frameId = requestAnimationFrame(animate);
  const delta = clamp((now - lastFrame) / 1000, 0, 0.1);
  lastFrame = now;
  motionTime += delta;
  if (document.hidden || contextLost) return;
  const time = transport.audio.currentTime || 0;
  Object.assign(features, transport.features());
  const relative = follower.update(features, delta);
  if (kernel) {
    const tau = Math.max(Number($('smoothing').value), $('motion').checked ? 0.6 : 0.08);
    for (const name of ['rms', 'bass', 'mid', 'high']) smoothed[name] = kernel.smooth(smoothed[name], relative[name], delta, tau);
    // The module receives only smoothed relative levels and bounded engine values.
    Object.assign(levels, smoothed);
    // Onsets use the unsmoothed relative bass: smoothing would blunt the attacks.
    const onset = transport.playing && !transport.audio.seeking && onsets.update({ bass: relative.bass, time }).onset;
    stepEngine(time, delta, onset ? relative.bass : 0);
    if (onset) {
      onsetFlash = 0.15;
      onsetLog.push({ time, combustion: Math.max(...engine.combustion) });
      if (onsetLog.length > 256) onsetLog.shift();
    } else {
      onsetFlash = Math.max(0, onsetFlash - delta);
    }
  }
  values = engineValues();
  const reducedMotion = $('motion').checked;
  visualizer?.update({ values, time, motionTime, delta, reducedMotion });
  // Ambient backdrop: smoke drifts on the motion clock (still for reduced motion); light follows the song.
  backdrop?.update({ time: reducedMotion ? 0 : motionTime, ...musicColor(levels), energy: levels.rms, heat: engine.heat, aspect: camera.aspect, fog: scene.fog.color });
  if ($('drift').checked && !$('motion').checked) {
    // Authored drift on the motion clock: keeps the camera alive while audio is paused.
    placeCamera(Math.sin(motionTime * 0.05) * 0.12);
    orbit?.update();
  }
  if (renderer && visualizer) renderer.render(scene, camera);
  frameCount++;
  if (now - fpsStart >= 1000) {
    fps = Math.round(frameCount * 1000 / (now - fpsStart));
    adaptResolution();
    $('fps-readout').textContent = `${fps} FPS · WebGL2${renderScale < 1 ? ` · resolución ${Math.round(renderScale * 100)} %` : ''}`;
    frameCount = 0; fpsStart = now;
  }
  if (now - lastReadout > 100) {
    renderReadouts();
    lastReadout = now;
  }
}
function dispose() {
  if (disposed) return;
  disposed = true;
  cancelAnimationFrame(frameId);
  events.abort();
  observer.disconnect();
  orbit?.dispose();
  visualizer?.dispose();
  environment?.dispose();
  backdrop?.dispose();
  renderer?.dispose();
  transport.dispose();
  delete window.orreryTest;
  delete window.engineSeed;
  delete window.engineCombustion;
}
listen(window, 'pagehide', (event) => { if (!event.persisted) dispose(); });
if (import.meta.hot) import.meta.hot.dispose(dispose);
// Opt-in read-only diagnostics (?test). The name is kept so existing e2e helpers still work.
if (params.has('test')) {
  window.orreryTest = () => ({
    ready: Boolean(kernel && renderer && visualizer), state: transport.state, playing: transport.playing,
    time: transport.audio.currentTime, motionTime, duration: transport.duration, gain: transport.gain,
    loop: transport.audio.loop, muted: transport.muted, features: { ...features }, levels: { ...levels }, values: engineValues(),
    engine: { angle: engine.angle, rpm: engine.rpm, heat: engine.heat, flame: engine.flame, combustion: [...engine.combustion], spark: engine.spark },
    modelSource, renderScale,
    onsets: { count: onsets.count, tempo: onsets.tempo(), log: onsetLog.map((entry) => ({ ...entry })), sync: $('sync').checked },
    reducedMotion: $('motion').checked, camera: camera.position.toArray(),
    drawCalls: renderer?.info.render.calls, geometries: renderer?.info.memory.geometries, fps,
    contextState: transport.context?.state, graphGain: transport.volume?.gain.value,
  });
  // Read-only access to the deterministic seed so tests can check seek behaviour.
  window.engineSeed = (time) => kernel?.crank_seed(time);
  window.engineCombustion = (angle, cylinder, bass) => kernel?.combustion(angle, cylinder, bass);
}
renderCut();
renderCharacter();
resize();
motionChanged();
renderTransport();
void loadKernel();
void loadModel();
frameId = requestAnimationFrame(animate);
