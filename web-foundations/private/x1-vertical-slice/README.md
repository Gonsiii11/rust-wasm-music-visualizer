# Motor en corte / X1

Un motor de cuatro cilindros en línea, abierto por un plano de corte, que la música
hace funcionar. La energía sube las revoluciones, la energía de graves alimenta la
explosión del cilindro que está en su carrera de explosión (orden 1‑3‑4‑2), los
agudos hacen saltar chispas en las bujías y la energía sostenida calienta el colector.
La escena cambia de color según la banda que domina (graves rojo anaranjado, medios
cian, agudos violeta) y las explosiones se vuelven blanco azuladas con graves muy
fuertes. Las barras son lecturas de **energía**. Aparte, una regla explícita detecta
**onsets** (ataques) de graves y, con la sincronía activada, ancla el cigüeñal para que
el cilindro que toca explote con el golpe (fase 8, medido en `docs/ONSETS.md`). No es un
seguidor de beats ni de compás.

Construido sobre la plantilla X1 / Tidal Orrery (Vite + JavaScript + Rust sin
dependencias compilado a Wasm + Three.js). La orrery se conserva como referencia en
`src/visualizers/tidal-orrery.js`, con sus tests.

## Motor en corte

| Archivo | Qué hace |
| --- | --- |
| `src/visualizers/engine-cutaway.js` | Módulo propio: bloque, culata, colector y bujías procedurales abiertos con `clippingPlanes`; el tren alternativo del GLB movido con un `AnimationMixer` en pausa; respaldo procedural con cinemática biela-manivela; efectos y `dispose()`. Cada parte tiene su función de construcción (`buildExterior`, `buildExhaust`, `buildModelRig`, `buildProceduralRig`, `buildEffects`, `buildStage`) |
| `src/engine-sim.js` | Estado del motor en el host (ángulo, rpm, calor, llama, combustión, chispas) y detector de onsets; avanza un frame con el kernel Rust. Sin DOM, probado en Node con el Wasm real |
| `src/camera.js` | Encuadre de la cámara: ángulo de órbita alrededor de la esfera que envuelve el modelo |
| `src/main.js` | Conecta las piezas: carga del GLB y del Wasm con avisos legibles, escena (`RoomEnvironment`, niebla, `localClippingEnabled`), controles, cuentavueltas, resolución dinámica y diagnóstico |
| `src/backdrop.js` | Fondo ambiental del host: un shader a pantalla completa con halo, humo lento y resplandor de calor, teñido con el color de la canción. El módulo del motor no toca el fondo. |
| `src/features.js` | Lecturas Computed y seguidor de nivel Designed (`createLevelFollower`) |
| `rust/src/lib.rs` | `smooth` y la simulación del motor, con 19 tests nativos |
| `public/models/engine.glb` | "Rigged 4-Cylinder Engine (FREE)", david.gnzlv, CC BY 4.0 |
| `docs/` | Concepto, flujo de datos, inspección del GLB, predicción, justificación técnica, defensa y evidencias |

### Funciones de Rust en lenguaje llano

| Función | Qué hace | Rango (Designed) |
| --- | --- | --- |
| `smooth(previous, input, delta, tau)` | Se acerca al valor nuevo un 63 % cada `tau` segundos; usa segundos, no frames | 0–1 |
| `engine_rpm(previous, rms, delta, character)` | Persigue `900 + rms·6600`; sube rápido (según el carácter), baja en ≈0,9 s; el limitador rebota ≈250 rpm al pasar de 7200 | 900–7500 rpm |
| `crank_advance(angle, rpm, media_delta)` | Avanza el ciclo de 720° con el tiempo del audio; si el tiempo salta (negativo, no finito, > 0,25 s) no avanza | 0–4π |
| `crank_seed(time)` | Ángulo de arranque tras seek o reinicio; `crank_seed(0) = 0` | 0–4π |
| `crank_sync(angle, onset)` | Con onset, salta al punto muerto superior de explosión más cercano + 2° (≤ 90°); sin onset, no cambia | 0–4π |
| `combustion(angle, cylinder, bass)` | Destello del cilindro tras su punto muerto superior, orden 1‑3‑4‑2, cae en ≈60°, escala con `bass^1.5` | 0–1 |
| `spark(high)` | 0 hasta 0,15 de agudos; después, curva cuadrática | 0–1 |
| `heat(previous, rms, delta)` | Se calienta en ≈4 s y se enfría en ≈8 s | 0–1 |
| `flame(previous, bass, rms, delta, character)` | Se enciende con graves y energía muy altos y se mantiene hasta que los graves bajan claramente (histéresis) | 0–1 |

Toda entrada `NaN`, infinita o negativa se trata como silencio. No hay estado global:
el host pasa el valor anterior en cada frame.

### Controles nuevos

| Control | Qué hace |
| --- | --- |
| Profundidad del corte / `C`, `Mayús+C` | Mueve el plano de recorte de cerrado (0 %) al centro de los cilindros (100 %) en pasos de 10 % |
| Carácter del motor | Tranquilo, Deportivo o Carreras: cambia en Rust la subida de rpm y los umbrales de la llama |

Reiniciar (`R`) vuelve al 70 % y a Deportivo, al ángulo 0 y a 900 rpm.

### Tests del motor

- `cargo test`: entradas hostiles, silencio, 30 frente a 144 Hz, repetibilidad bit a bit, discontinuidades, orden de encendido, limitador, histéresis y carácter.
- `test/wasm-boundary.mjs`: las mismas garantías sobre el binario Wasm.
- `test/engine-cutaway.test.mjs`: repetibilidad de la pose, movimiento reducido, punto muerto superior, silencio, chispas repetibles, plano de corte, GLB falso, GLB incompleto, GLB real con `AnimationMixer` y `dispose()`.
- e2e: rpm y ángulo con el tiempo del medio, pausa congelada, seek a `crank_seed(time)`, reinicio, la predicción de `docs/PREDICCION.md`, corte y carácter con teclado, GLB ausente o corrupto, consola limpia, móvil y movimiento reducido.

Evidencias: `CAPTURE_REVIEW=1 PW_GPU=1 npx playwright test` guarda capturas en
`docs/evidencia/` (`PW_GPU=1` usa la GPU real en macOS en lugar de SwiftShader).

**Rendimiento medido** (1440×1000, Apple M3 Pro): con GPU (Metal), 60 FPS tanto para
la orrery como para el motor, que es el tope de vsync. Con el rasterizado por software
del e2e (SwiftShader): orrery 44 FPS, motor 11–12 FPS con resolución dinámica al
50–62 %. Ver `docs/JUSTIFICACION-TECNICA.md`.

Atribución: modelo de david.gnzlv (CC BY 4.0), plantilla de Rubén Vega Balbás (UDIT),
Three.js (MIT). Ver `CREDITS.md` y `AI-USE.md`.

---

# Tidal Orrery / X1 (referencia original)

A complete audio-driven kinetic sculpture. This continues X1's Vite + JavaScript +
dependency-free Rust architecture. No Rust UI framework or audio synthesis engine
is implied. The browser decodes and measures sound; Rust transforms numbers;
Three.js owns depth-tested, lit 3D geometry.

## Run, test, build

These are complete shell commands from this directory, after installing Node
22.12+ and a current Rust toolchain with edition 2024 support:

```sh
rustup target add wasm32-unknown-unknown
npm ci
npm run dev -- --host 127.0.0.1
```

Open Vite's printed URL. Wasm builds automatically before the dev server starts.
No sound starts until a user gesture. **Play** runs a 12-second original synthetic
fixture: bass, middle, high, blend, silence. It is a test signal, not a music track.
The demo also includes “Thais Theme · Owls” (© 2024 Rubén Vega Balbás & Thais Vega
Egido; rights cleared for this demo). Choose local audio to see the response to your
own recording. The included WAV can be rebuilt with `python3 scripts/generate-fixture.py`.

```sh
npx playwright install chromium
npm test
cargo fmt --manifest-path rust/Cargo.toml --check
cargo clippy --manifest-path rust/Cargo.toml --all-targets -- -D warnings
npm run build
npm run preview -- --host 127.0.0.1
```

`npm test` includes Rust tests, JavaScript unit tests, a compiled Wasm ABI test and
Chromium integration tests against the production GitHub Pages subpath. The
historical `test:browser` script is the Node/Wasm ABI check; actual browser tests
are `test:e2e`. The final standalone build above serves at `/`; set
`GITHUB_ACTIONS=true npm run build` to build the Pages path explicitly.

## Controls and failure states

| Control | Meaning |
| --- | --- |
| Local file | Browser-local Blob URL; replacement pauses and releases the old URL |
| Play / Space | Start or pause; during async startup the same control cancels |
| Seek / left–right | Move through the file; shortcut step is five seconds |
| Gain / up–down | Audible attenuation 0–100%, default 70%; shortcut step is 5% |
| Loop / L | Sets the HTMLAudioElement's actual loop property |
| Mute / M | Ramps graph gain to zero without losing the gain setting |
| Response time | Rust smoothing time constant, 0.08–0.80 seconds |
| Reduce motion | Fixed spatial geometry/camera; slower lighting feedback remains |
| Drag / scroll | Orbit / zoom; deliberately disables automatic camera drift |
| View angle | Keyboard-accessible camera orbit; Center view restores the default |
| Reset / R | Pause, rewind current file, clear history, restore controls and camera |
| ? / How to play | Reveal help, move focus into it, restore focus when closing |

Focused sliders, file inputs, checkboxes and text controls retain native keys.
Space activates a focused button instead of also triggering the global shortcut.
Hold an arrow key to repeat; toggle keys ignore repeats.

Invalid/empty selections preserve the current track and show a message. A file
with an audio MIME type can still fail decoding; choose another file or use the
test tone. Supported codecs depend on the browser. Missing Wasm or unavailable
WebGL2 prevents disconnected playback and shows recovery instructions. Context
loss pauses audio; restoration makes Play available again. Background-tab returns
clear stale feature history and skip missed motion rather than replaying it.

## One frame through the architecture

```text
local file / original fixture
        ↓
HTMLAudioElement (browser decoding, seek, loop)
        ↓
MediaElementAudioSourceNode → GainNode → AnalyserNode → speakers
                                              ↓
                        Float32 waveform + dB spectrum
                                              ↓
                         normalized RMS / bass / highs
                                              ↓
            Rust smooth(previous, input, delta_seconds, tau_seconds)
                                              ↓
                   aperture / core_scale / radiance
                                              ↓
                createVisualizer → Three.js → WebGL2
```

| File | Responsibility |
| --- | --- |
| `src/audio.js` | One media element, one graph, startup cancellation, transport, URL/node disposal |
| `src/features.js` | Pure RMS/low-mid-high extraction and finite normalized readings |
| `src/rhythm.js` | Explicit bass onset rule on media time (validated in `docs/ONSETS.md`) |
| `rust/src/lib.rs` | Pure smoothing and bounded visual mappings; native tests |
| `src/main.js` | DOM, keyboard, Wasm loading, camera, renderer, scheduling and teardown |
| `src/visualizers/tidal-orrery.js` | Owned scene subtree: geometry, materials, lighting, motion, disposal |
| `public/architecture.html` | Student-facing explanation available in the deployed build |

The analyser uses a 2048-sample FFT with its internal smoothing set to zero. RMS is
`sqrt(mean(sample²))`, multiplied by a **Designed** factor of 2 and clamped to 0–1.
FFT bin `i` is `i * sampleRate / fftSize` Hz. Low uses 35–250 Hz, mids use
250–2000 Hz and highs use 2–10 kHz (bounded by Nyquist). Each band sums linear power `10^(dB/10)`, takes the
square root, multiplies by a Designed factor of 2, and clamps to 0–1. An RMS gate
below 0.002 suppresses residual FFT history. Values are **Computed relative
features**, not calibrated loudness or pitch detection. `src/rhythm.js` finds bass
onsets on media time: adaptive threshold `max(floor, baseline × factor)`, a minimum
rise from the last valley, re-arming after a 40 % fall from the attack peak, and a
minimum interval. It reports onsets and an onsets-per-minute estimate, not a
production-grade beat tracker. Its constants are Designed and tested in
`test/rhythm.test.mjs`; precision and latency are measured in `docs/ONSETS.md`.

Gain is before the analyser, so quieter output makes a quieter sculpture. The
slider only attenuates: it does not add clipping by amplifying above unity. The
20 ms gain-node ramp avoids abrupt parameter steps. This is separate from visual
smoothing. The browser analyser mixes its input to mono for analysis; unusual
out-of-phase stereo recordings may under-read relative to perceived loudness.

### Every Rust function in plain language

| Function | What it does and teaches |
| --- | --- |
| `unit(value)` (internal) | Reject NaN/infinity as zero; clamp finite values to 0–1. Protect every public boundary. |
| `smooth(previous, input, delta_seconds, tau_seconds)` | Move toward the input by `1 - exp(-delta / tau)`. After one tau, approximately 63% of a constant step has arrived. Supplying previous state avoids hidden globals. Cap delta at 0.1 s to skip long stalls; clamp tau to 0.08–0.80 s. |
| `aperture(rms)` | Linear mapping to hinge opening, 0.12–1.22 radians. |
| `core_scale(bass)` | Linear mapping to dimensionless core scale, 0.72–1.30. |
| `radiance(high)` | Linear mapping to Three.js emissive intensity, 0.15–1.25. |

These output ranges are **Designed**, not physical laws. The `#[unsafe(no_mangle)]`
attribute keeps each C ABI export's name stable so JavaScript can call it through
`instance.exports`. It does not introduce mutable global state or unsafe memory
operations. Arguments and results are scalar `f32`s: no pointers or allocator
protocol is needed. The test-only `replay(hz)` helper runs one second of a constant
input at a chosen refresh rate so 30/144 Hz responses can be compared.

JavaScript stores three previous values. Reset and seek clear them. A new track
cannot inherit the old one's energy. The sculpture uses an authored motion clock for
a gentle idle orbit and media time for audio-related phase, not cumulative
`rotation += step`. Silence still changes the form only through the authored idle
motion. Identical time and feature sequences reproduce the mappings; live analyser
snapshots vary with browser scheduling, decoding and FFT windows. We do not claim
bit-identical audiovisual replay or sample-accurate speaker/display alignment.

## Implemented student module contract

**Excerpt** — this shows the API shape; replace the imported module in `src/main.js`
with a complete module that constructs and disposes its own geometry:

```js
export function createVisualizer({ scene, THREE, features, options }) {
  const root = new THREE.Group();
  scene.add(root);
  return {
    update({ values, time, delta, reducedMotion }) {
      // features: stable rms/low-mid-high readings in 0..1, plus bpm/beatPulse.
      // values: aperture (radians), coreScale (multiplier), radiance (intensity).
      // time: media seconds. delta: bounded animation seconds.
      // Modify only your owned root and its resources.
    },
    resize({ width, height, pixelRatio }) {
      // CSS-pixel viewport and bounded drawing-buffer ratio.
      // Update module-specific resolution; host owns camera/renderer sizing.
    },
    dispose() {
      scene.remove(root);
      // Dispose every owned geometry, material, texture and listener once.
    },
  };
}
```

`features` is refreshed before `update`; do not mutate it or keep assumptions about
its previous contents. `options` holds construction-time configuration; no hidden
host handles are required. `scene` is shared; create and remove only your own
subtree. Do not change its background, remove other modules, replace the camera,
start a second animation loop or create another audio graph.

The shipped module reuses vane and ring geometry. Its disposer collects shared
resources in Sets so they are freed once; it releases shadow maps and removes its
root. It is safe to call `dispose()` twice. If a student adds textures, render
targets, custom listeners or controls, those must also be explicitly freed. The
host cancels its frame loop, disconnects ResizeObserver, aborts event listeners,
disposes controls/renderer and closes the audio graph on teardown/HMR.

This static import is a working extension seam. Runtime URL loading, sandboxing,
permissions, manifests, and plugin hot-swapping are **future extensions**, not
complete features. The old unrestricted module URL field has been removed.

## Performance, accessibility and evidence

Pixel ratio is capped at 1.5; geometry and materials are created once; no bloom or
postprocessing hides the mappings. DOM telemetry updates at 10 Hz and has live
announcements disabled; meaningful state/error messages use a separate status
region. Geometry is lit, depth-tested and cast into real shadow maps. Reduced
motion freezes spatial changes and clamps lighting smoothing to at least 0.6 s.

The browser suite checks local-file playback, gain, mute, seek, loop wraparound,
all shortcuts, invalid/decode failures, file replacement, rapid start/reset,
ended/restart, reduced motion, native range keys, mobile resizing, Wasm failure,
WebGL context recovery, and Pages asset/document links. The module test checks
repeatability, reduced-motion transforms and one-time resource disposal. Timing
measurements are recorded as test attachments, not universal hardware promises.

Before a public classroom release, also listen on the intended speaker path and
try a physical phone, target codecs and screen reader. Browser automation verifies
state and signal values; it cannot certify listening comfort or every device.

## Onset sync (phase 8)

`rhythm.js` is now connected: it receives the unsmoothed relative bass level and
media time, and `crank_sync` (Rust) anchors the crank to the nearest power stroke
on each detected onset. It is validated with synthetic regular, irregular, silent,
sustained-bass, pause/seek/loop and frame-rate scenarios (`test/rhythm.test.mjs`)
and measured in Chromium (`docs/ONSETS.md`). Students can replace it with
autocorrelation or a dedicated DSP crate only after they can explain the trade-off.

## References and provenance

- [Web Audio specification: AnalyserNode](https://www.w3.org/TR/webaudio/#AnalyserNode)
- [Three.js OrbitControls](https://threejs.org/docs/pages/OrbitControls.html)
- [Three.js resource disposal](https://threejs.org/manual/pages/how-to-dispose-of-objects.html)
- Author's Vibrasolids / First Light: audio-timeline discipline, explicit boundaries,
  source-vs-design labels, resource cleanup and invariant testing. No engine,
  private research data or formula tables were copied. See the root build notes.

Only added package: `@playwright/test` 1.65.1, Apache-2.0, **development only**, for
real browser acceptance tests. No new Rust crate or production package.

Author: Rubén Vega Balbás, PhD · ruvebal@crea-comm.net · UDIT
