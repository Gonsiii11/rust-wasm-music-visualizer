# Plan de implementación — Motor en corte (visualizador musical)

> **Para Claude Code.** Este documento es la fuente de verdad del proyecto. Léelo entero antes de tocar nada.
> Trabaja **una fase cada vez**, en orden, y no empieces la siguiente hasta que se cumplan los criterios de "Listo cuando" de la actual y `npm test` pase.
> Al terminar cada fase: resume lo hecho, lista los archivos tocados y propón el mensaje de commit. **No hagas push.**

---

## 0. Contexto

**Proyecto:** visualizador musical 3D cuya composición es un **motor de cuatro cilindros en línea en corte**. La música "hace funcionar" el motor: la energía sube las revoluciones, los graves alimentan las explosiones de combustión, los agudos son las chispas de las bujías y la energía sostenida calienta el colector de escape.

**Base:** el repo `rust-wasm-music-visualizer` (Tidal Orrery / X1). Toda la app vive en:

```
web-foundations/private/x1-vertical-slice/
```

Todas las rutas de este documento son relativas a ese directorio salvo que se diga otra cosa.

**Stack (no cambiar):**
- Vite 7 + JavaScript (sin TypeScript, sin frameworks) + Three.js 0.180.
- Rust **sin dependencias**, compilado a `wasm32-unknown-unknown`, exportando funciones escalares `f32` con `#[unsafe(no_mangle)] pub extern "C"`. Sin `wasm-bindgen`. Se carga a mano con `WebAssembly.instantiate` en `src/main.js`.
- Web Audio: `src/audio.js` (grafo y transporte) y `src/features.js` (RMS, graves, medios, agudos normalizados 0–1).
- Tests: `cargo test`, `node --test`, `test/wasm-boundary.mjs` y Playwright (Chromium).

**Comandos (desde el directorio de la app):**

```sh
npm ci
npm run dev -- --host 127.0.0.1   # predev compila el Wasm
npm test                          # Rust + unit + Wasm ABI + e2e
cargo fmt --manifest-path rust/Cargo.toml --check
cargo clippy --manifest-path rust/Cargo.toml --all-targets -- -D warnings
npm run build
```

---

## 1. Reglas del proyecto (obligatorias)

Estas reglas vienen del enunciado y de la arquitectura de X1. Si una tarea parece exigir romperlas, **para y pregunta**.

1. **Contrato del módulo:** `createVisualizer({ scene, THREE, features, options })` → `{ update, resize, dispose }`. El módulo solo crea y elimina **su propio subárbol**; no cambia el fondo de la escena, no sustituye la cámara, no crea un segundo bucle de animación ni un segundo grafo de audio.
2. **Rust puro y acotado:** sin dependencias, sin estado global mutable, sin asignación de memoria. El estado lo guarda el host y se pasa como argumento (`previous`). Todas las salidas finitas y dentro de rango, también ante `NaN`, infinitos, negativos, silencio y discontinuidades.
3. **Tiempo:** la fase que depende del audio se deriva del tiempo del medio (`HTMLAudioElement.currentTime`), nunca de contar frames. Pausa = movimiento audio-dependiente congelado. Seek y reinicio = discontinuidad tratada explícitamente.
4. **Sin dependencias de producción nuevas.** `three/addons` (GLTFLoader, RoomEnvironment…) ya viene con `three` y está permitido. Herramientas de desarrollo solo con `npx`, sin añadirlas al `package.json` salvo que se pida.
5. **Lenguaje honesto:** RMS y energía por bandas son *energía*, no "beats". Solo se puede hablar de "detección de onsets/beats" si se implementa y valida una regla de ataques (fase 8, opcional). Etiqueta los rangos como **Designed** y las lecturas como **Computed**, como hace el repo.
6. **Profundidad real:** todo lo visible es geometría 3D con depth test. El "corte" del motor se hace con planos de recorte (`clippingPlanes`), no con transparencias que rompan la oclusión.
7. **Accesibilidad:** todo control nuevo es usable con teclado, tiene etiqueta y no rompe los atajos existentes (Espacio, L, M, flechas, R, ?).
8. **Recursos:** todo lo que se cree (geometrías, materiales, texturas, luces con sombra, mixers, listeners) se libera exactamente una vez en `dispose()`.
9. **Autoría del Rust:** el enunciado exige que el código Rust lo escriba el estudiante. En las tareas de Rust, Claude Code **escribe primero los tests y explica la función**; Iván implementa el cuerpo. Claude Code revisa, propone correcciones y ejecuta los tests. Registra en `AI-USE.md` qué hizo cada uno.
10. **No borrar la Tidal Orrery.** Se queda como referencia, con sus tests.

---

## 2. Mapa: requisitos → dónde se cumplen

| Requisito del enunciado | Dónde se cumple |
|---|---|
| 1. Módulo propio con composición espacial y oclusión real | Fase 3 (`src/visualizers/engine-cutaway.js`) |
| 2. Rust → Wasm con transformación significativa y acotada | Fase 1 (simulación con estado del motor) |
| 3. Web Audio con métricas normalizadas, sin llamar "beat" a la energía | Fase 2 (reutiliza `features.js`; HUD y docs dicen "energía") |
| 4. Three.js/WebGL2 con escena, cámara, materiales y depth test | Fases 2, 3 y 5 |
| 5. Play/pausa, seek, ganancia, bucle, reinicio, teclado, movimiento reducido, estados y errores | Ya existe en X1; fase 2 lo extiende (carga del modelo, nuevos controles) |
| 6. Pruebas repetibles: mapeo, silencio, fallo, interacción principal | Fase 4 |
| 7. Declaración conceptual, tabla característica → propiedad → percepción, créditos, defensa, AI-USE.md | Fases 0 y 7 |
| A1 · De la señal a la forma | Fases 0, 1, 3 (mínimo) y 4 (predicción) |
| A2 · Composición interactiva | Fases 3, 5 y 6 |
| A3 · Versión para exhibición | Fases 4 y 7 |

---

## 3. Diseño técnico

### 3.1 Mapeo característica → propiedad → percepción

Esta tabla es el corazón del proyecto. Va también en `docs/CONCEPTO.md`.

| Característica (Computed) | Transformación en Rust (Designed) | Propiedad visual | Percepción buscada |
|---|---|---|---|
| RMS | `engine_rpm`: inercia asimétrica (sube rápido, baja lento) y limitador | Velocidad del cigüeñal, aguja del cuentavueltas | "El motor acelera con la canción" |
| Graves (35–250 Hz) | `combustion`: curva no lineal según el ángulo del ciclo de cada cilindro | Destello y luz en la cámara del cilindro que está en combustión | "Cada golpe grave es una explosión" |
| Agudos (2–10 kHz) | `spark`: mapeo no lineal con umbral | Chispas en las bujías | "El brillo de la música salta como chispas" |
| Medios (250–2000 Hz) | Mapeo lineal acotado (puede quedarse en JS o en Rust) | Tinte de la luz de contorno | "Color de la canción" |
| RMS sostenido | `heat`: envolvente lenta (≈4 s subida, ≈8 s bajada) | Color de cuerpo negro del colector de escape | "Memoria: el motor se calienta en las partes intensas" |
| Graves + RMS altos | `flame`: umbral con histéresis | Llama en la salida del escape | "Petardeo en los momentos de máxima energía" |

### 3.2 Simulación en Rust (estado explícito)

Funciones nuevas en `rust/src/lib.rs`. Todas `extern "C"`, `f32` → `f32`, sin estado global. El host guarda los `previous`.

| Función | Firma | Comportamiento | Rango de salida |
|---|---|---|---|
| `engine_rpm` | `(previous, rms, delta) -> f32` | Objetivo `900 + rms·6600`. Constante de tiempo ≈0.25 s al subir y ≈0.9 s al bajar. Si supera 7200, rebote de limitador: cae ≈250 rpm y vuelve a subir. | 900–7500 |
| `crank_advance` | `(previous_angle, rpm, media_delta) -> f32` | Avanza el ángulo del ciclo de 4 tiempos: `rpm/60 · 2π · media_delta · VISUAL_SCALE` (**Designed**, p. ej. 0.04, para que sea legible). Devuelve el ángulo en `[0, 4π)` (720°, un ciclo completo). Si `media_delta` es negativo, no finito o > 0.25 s (**discontinuidad**), devuelve `previous_angle` sin avanzar. | 0–4π |
| `crank_seed` | `(time) -> f32` | Ángulo determinista para reiniciar tras seek o reinicio: `(time · IDLE_TURNS_PER_S · 2π) mod 4π`. | 0–4π |
| `combustion` | `(cycle_angle, cylinder, bass) -> f32` | Cada cilindro tiene su desfase en el ciclo (orden de encendido 1‑3‑4‑2: 0°, 180°, 360°, 540° para los cilindros 1, 3, 4, 2). Intensidad máxima justo tras el punto muerto superior de su carrera de explosión y caída exponencial en ≈60°. Escalado por `bass` con curva no lineal (p. ej. `smoothstep` o `bass^1.5`). `cylinder` fuera de 0–3 → 0. | 0–1 |
| `spark` | `(high) -> f32` | 0 por debajo de un umbral (p. ej. 0.15); por encima, curva no lineal. | 0–1 |
| `heat` | `(previous, rms, delta) -> f32` | Envolvente asimétrica lenta. Independiente de la tasa de refresco. | 0–1 |
| `flame` | `(previous, bass, rms, delta) -> f32` | Se enciende si `bass > 0.75 && rms > 0.45`, se apaga si `bass < 0.55` (histéresis). Ataque rápido, caída ≈0.3 s. | 0–1 |

**Silencio:** con todas las entradas a 0, `engine_rpm` tiende a 900 (ralentí), `combustion`, `spark` y `flame` dan 0, y `heat` se enfría hasta 0.

**Discontinuidades:**
- `delta` y `media_delta` saneados igual que en `smooth` (no finitos → 0, máximo 0.1 s; en `crank_advance`, fuera de rango → sin avance).
- El host, en `clearHistory()` (seek, reinicio, cambio de pista, volver de una pestaña oculta), pone `angle = crank_seed(time)`, `rpm = 900`, `heat = 0`, `flame = 0`.
- Resultado: pausar congela el cigüeñal (el tiempo del medio no avanza), reiniciar lo devuelve a `crank_seed(0) = 0` y saltar a un tiempo produce siempre el mismo ángulo inicial.

### 3.3 Composición 3D

- **Bloque motor** opaco con un **plano de recorte** que abre el lateral y muestra el interior. El plano lo controla un slider (fase 6). Requiere `renderer.localClippingEnabled = true` en el host. Las caras de corte se tapan con un material de sección (técnica de stencil o, más simple, un `BackSide` de color sólido) para que el corte se lea como metal seccionado.
- **Interior:** cigüeñal, cuatro bielas, cuatro pistones, cámaras de combustión, bujías.
- **Exterior:** culata, tapa de balancines, colector de escape con salida.
- **Suelo** con sombras.
- **Oclusión real:** pistones, bielas y bloque se tapan entre sí según la cámara; nada de esto depende de transparencias.

**Dos fuentes de geometría:**

1. **GLB** (`public/models/engine.glb`, "Rigged 4-Cylinder Engine (FREE)" de david.gnzlv, CC BY). Iván lo descarga a mano; **Claude Code no descarga modelos**.
   - Si el GLB trae animación del cigüeñal: `AnimationMixer` con la acción en pausa y `action.time` calculado a partir del ángulo del ciclo.
   - Si trae piezas separadas sin animación útil: cinemática biela-manivela propia (ver procedural) y una tabla `PARTS` que relaciona nombres del GLB con cilindro y función.
2. **Procedural** (respaldo y base de los tests): primitivas de Three.js con la cinemática `y = r·cos θ + √(L² − r²·sin² θ)` y la rotación de la biela correspondiente.

El host decide: si el GLB carga, lo pasa en `options.model`; si no existe o falla, el módulo usa el procedural y el host muestra un aviso legible en la región de estado.

---

## 4. Fases

### Fase 0 · Preparación y documentos de concepto (A1)

**Tareas**
1. Crear la rama `feat/engine-cutaway`.
2. Crear `docs/CONCEPTO.md` con:
   - Declaración conceptual (un párrafo, **la escribe Iván**; Claude Code deja un hueco marcado `<!-- TODO Iván -->` y un ejemplo de estructura).
   - La tabla característica → propiedad → percepción de la sección 3.1.
   - Enlace al boceto conceptual (`docs/evidencia/boceto.png`, lo aporta Iván).
3. Crear `docs/FLUJO-DATOS.md` con un diagrama Mermaid del flujo: archivo/fixture → `HTMLAudioElement` → `GainNode` → `AnalyserNode` → `features.js` → kernel Rust (estado en el host) → `values` → `engine-cutaway.js` → WebGL2.
4. Crear `CREDITS.md` (raíz de la app) con: plantilla X1/Tidal Orrery (autor original), Three.js (MIT), modelo del motor (david.gnzlv, CC BY, enlace), audios incluidos y sus derechos.
5. Crear `AI-USE.md` (raíz de la app) con la plantilla de la sección 6.
6. Si existe `public/models/engine.glb`: escribir un script `scripts/inspect-glb.mjs` (Node, sin dependencias nuevas; puede usar `three` y su `GLTFLoader` con `parse` sobre el ArrayBuffer) que liste nodos, huesos, mallas, materiales, clips de animación con su duración, y la caja envolvente. Guardar la salida en `docs/GLB-INSPECCION.md`. Si no existe, anotar que se usa el procedural.

**Listo cuando** existen los cinco documentos y está decidida la estrategia de movimiento (animación del GLB, cinemática propia o procedural).

---

### Fase 1 · Kernel Rust del motor (requisito 2, A1)

**Recordatorio:** regla 9. Claude Code escribe los tests y la explicación de cada función; Iván implementa.

**Tareas**
1. En `rust/src/lib.rs`, añadir las funciones de la sección 3.2 con comentarios `///` que digan qué hacen, sus unidades y que los rangos son **Designed**.
2. Reutilizar `unit()` y el mismo saneado de `delta` que `smooth`. Añadir un helper privado para `smoothstep` si se usa.
3. Tests nativos nuevos en el módulo `tests`:
   - **Hostiles:** todas las funciones con `NaN`, `±∞`, negativos, 0, 0.5, 1, 100 → salida finita y dentro de rango.
   - **Silencio:** 10 s simulados con entradas a 0 → `rpm` converge a 900, `heat` y `flame` a 0, `combustion` y `spark` dan 0.
   - **Independencia de la tasa de refresco:** `engine_rpm`, `heat` y `flame` dan lo mismo (tolerancia 1e-3) a 30 y 144 Hz durante el mismo tiempo, como el test de `smooth`.
   - **Repetibilidad:** misma secuencia de entradas → mismos resultados bit a bit.
   - **Discontinuidad:** `crank_advance` con `media_delta` negativo, `NaN` o 5 s devuelve el ángulo anterior. `crank_seed(0) == 0` y `crank_seed(t)` es igual en dos llamadas.
   - **Orden de encendido:** recorriendo el ciclo de 0 a 4π, el máximo de `combustion` de cada cilindro aparece en orden 1‑3‑4‑2, separado 180°, y nunca hay dos cilindros con intensidad > 0.5 a la vez.
   - **Limitador:** con `rms = 1` sostenido, `rpm` nunca supera 7500 y oscila cerca de 7200.
   - **Histéresis de la llama:** con `bass` subiendo y bajando entre 0.6 y 0.7 la llama no parpadea.
4. Actualizar `test/wasm-boundary.mjs`: comprobar que se exportan las funciones nuevas y repetir las comprobaciones de rango con entradas hostiles a través del binario Wasm.
5. Actualizar la lista de exportaciones obligatorias en `loadKernel()` de `src/main.js`.

**Listo cuando** `npm run test:rust`, `npm run test:browser`, `cargo fmt --check` y `cargo clippy -D warnings` pasan.

---

### Fase 2 · Host: estado del motor, carga del modelo y escena (requisitos 3, 4 y 5)

**Tareas en `src/main.js`**
1. **Estado del motor en el host:** `engineState = { angle, rpm, heat, flame }`. En cada frame:
   - `mediaDelta = time - previousMediaTime` (si está en pausa, 0).
   - `rpm = kernel.engine_rpm(rpm, features.rms, delta)`
   - `angle = kernel.crank_advance(angle, rpm, mediaDelta)`
   - `heat`, `flame` con sus funciones.
   - `combustion` de los cuatro cilindros y `spark`.
   - Pasar todo en `values` al visualizador.
2. **Discontinuidades:** ampliar `clearHistory()` para reiniciar `engineState` con `crank_seed(time)`. Comprobar que ya se llama en seek, reinicio, cambio de pista y `visibilitychange`.
3. **Pausa:** con el audio en pausa, `mediaDelta = 0`, así que el cigüeñal queda congelado. La cámara puede seguir con su deriva autoral (`motionTime`), como en la orrery.
4. **Carga del GLB:** con `GLTFLoader` de `three/addons/loaders/GLTFLoader.js`, antes de crear el visualizador. Mientras carga, la región de estado dice "Cargando modelo del motor…". Si falla o no existe, mensaje legible ("No se pudo cargar el modelo; se muestra la versión procedural.") y se crea el visualizador sin `options.model`. Nunca un error en consola sin capturar.
5. **Escena (es del host):**
   - Fondo y niebla oscuros de estudio.
   - `scene.environment` con `RoomEnvironment` + `PMREMGenerator` (liberar el render target en `dispose`).
   - `renderer.localClippingEnabled = true`.
   - Distancia de cámara ajustada a la caja envolvente del modelo.
6. **Import:** cambiar a `./visualizers/engine-cutaway.js`.
7. **Diagnóstico:** añadir `engine: { angle, rpm, heat, flame, combustion: [...] }` y `modelSource: 'glb' | 'procedural'` a `window.orreryTest()` (mantener el nombre para no romper los e2e existentes).
8. **Textos:** título y subtítulo de la app, y readouts. Los readouts dicen "Energía graves", "Energía agudos", nunca "beat". Añadir lectura de RPM.

**Tareas en `index.html` / `src/style.css`**
- Actualizar textos, ayuda (?) y la sección "Cómo funciona" para describir el motor.

**Listo cuando** la app arranca, muestra el motor (GLB o procedural), los readouts reaccionan y pausa, seek y reinicio se comportan como en 3.2.

---

### Fase 3 · Módulo `src/visualizers/engine-cutaway.js` (requisito 1, A1/A2)

**Tareas**
1. Implementar `createVisualizer({ scene, THREE, features, options })` con el mismo esqueleto que `tidal-orrery.js`: grupo raíz con nombre (`'Engine Cutaway'`), helper `addMesh` con sombras, y `update`, `resize`, `dispose`.
2. **Construcción:**
   - Si `options.model` existe: clonar su escena, aplicar la tabla `PARTS` (basada en `docs/GLB-INSPECCION.md`), escalar y centrar.
   - Si no: geometría procedural (bloque, cilindros, pistones, bielas, cigüeñal con muñequillas a 0°, 180°, 180°, 0°, culata, colector y salida de escape).
   - Nombres estables en los objetos clave (`'Crankshaft'`, `'Piston 1'`…`'Piston 4'`, `'Exhaust'`) para los tests.
3. **Corte:** un `THREE.Plane` compartido en los materiales del bloque y la culata (`clippingPlanes`), con su posición en `options.cut` o en `values.cut` (fase 6). Materiales del interior sin recorte.
4. **Movimiento en `update({ values, time, motionTime, delta, reducedMotion })`:**
   - Ángulo del cigüeñal = `values.angle mod 2π`. *(Corregido: `angle` ya está en grados de cigüeñal sobre un ciclo de 720°; con `/2` el cilindro 3 explotaría a mitad de carrera. Ver sección 8.)*
   - Pistones y bielas por cinemática (procedural o piezas del GLB) o `action.time` del mixer (GLB animado). **Nada de acumular rotaciones por frame.**
   - Movimiento reducido: ángulo fijo (pose de referencia), solo cambian las luces, con el suavizado mínimo de 0.6 s que ya aplica el host.
5. **Efectos:**
   - Combustión: una esfera emisiva por cámara con opacidad = `values.combustion[i]`, y **una sola** `PointLight` que se coloca en el cilindro con mayor combustión.
   - Chispas: `THREE.Points` con búfer reservado (≈300 puntos). La "aleatoriedad" sale de una función hash de `(time, índice)` para que el resultado sea repetible.
   - Llama del escape: cono con mezcla aditiva escalado por `values.flame`.
   - Calor: color emisivo del colector en una rampa de cuerpo negro según `values.heat`.
   - Medios: tinte de la luz de contorno según `features.mid`.
6. **`dispose()`:** recorrer el subárbol y liberar en `Set` geometrías, materiales y **texturas** (todas las propiedades `*Map` de los materiales), parar el mixer (`stopAllAction`, `uncacheRoot`), liberar el mapa de sombras de las luces y quitar la raíz. Idempotente.

**Listo cuando** con el fixture se ve: en la fase de graves, explosiones; en la de agudos, chispas sin explosiones fuertes; en silencio, ralentí y enfriamiento; y la cámara muestra el interior a través del corte con oclusión correcta.

---

### Fase 4 · Pruebas y predicción comprobada (requisito 6, A1 y A3)

**Tareas**
1. **`test/engine-cutaway.test.mjs`** (patrón de `test/visualizer.test.mjs`):
   - **Mapeo / repetibilidad:** mismos `values` y `time` → mismas `matrixWorld` en todo el subárbol; `values` distintos → distintas.
   - **Movimiento reducido:** la pose no cambia aunque cambien `values` y `features`.
   - **Cinemática:** con el ángulo en el punto muerto superior del cilindro 1, `Piston 1` está a su altura máxima (tolerancia 1e-4).
   - **Silencio:** con `values` de silencio, opacidad de combustión 0, llama 0, sin chispas visibles.
   - **GLB falso:** un `Group` con hijos nombrados como en `PARTS` se mapea bien y los pistones se mueven.
   - **Recursos:** `dispose()` dos veces; cada geometría, material y textura recibe un único evento `dispose`; la escena queda vacía.
2. **Mantener** `test/visualizer.test.mjs` (la orrery no se borra).
3. **e2e (`test/e2e/instrument.spec.js`):**
   - Actualizar el encabezado esperado.
   - **Interacción principal:** cargar el fixture, reproducir, y comprobar con `orreryTest()` que `engine.rpm` sube en la fase de graves y que `engine.angle` cambia; pausar y comprobar que el ángulo no cambia en 1 s; hacer seek y comprobar que el ángulo es `crank_seed(time)`; reiniciar y comprobar ángulo 0 y rpm 900.
   - **Fallo:** simular un GLB inexistente (ruta mala vía parámetro de prueba) → `modelSource === 'procedural'` y mensaje de estado visible; archivo de audio inválido → mensaje legible (ya existe, verificar que sigue).
   - **Consola limpia:** ningún `console.error` ni excepción no capturada durante la reproducción normal.
   - **Movimiento reducido** y **móvil** (ya existen; adaptarlos).
4. **Predicción comprobada en el navegador (A1):** en `docs/PREDICCION.md`, escribir antes de medir: *"En la fase de solo agudos del fixture, `spark` será alto, mientras que `combustion` y `flame` se mantendrán bajos; en la fase de solo graves ocurrirá lo contrario."* Añadir un test e2e que lo compruebe con `orreryTest()` y pegar el resultado (valores medidos, fecha, navegador) en el documento, incluido si la predicción falla.

**Listo cuando** `npm test` pasa entero con cero reintentos y `docs/PREDICCION.md` tiene predicción y resultado.

---

### Fase 5 · Dirección de arte y diseño adaptable (A2)

**Tareas**
1. Materiales: aluminio para el bloque (`metalness` alta, `roughness` media), acero pulido para el cigüeñal, tapa de balancines pintada (`MeshPhysicalMaterial` con `clearcoat`), material de sección para las caras cortadas.
2. Luz: principal cálida con sombras suaves, contraluz frío, entorno `RoomEnvironment`.
3. **Cuentavueltas** en el DOM: aguja con `transform: rotate()` y *shift lights* cerca del limitador. Lectura textual equivalente para lectores de pantalla (con `aria-live="off"`, como los readouts actuales).
4. **Responsive:** comprobar a 1440×1000 y 390×844 que el motor entra en encuadre, los controles son usables y no hay scroll horizontal. Ajustar `placeCamera` según el aspecto.
5. Si el GLB pesa mucho: `npx @gltf-transform/cli optimize public/models/engine.glb public/models/engine.glb --compress meshopt` (o sin compresión si el loader necesitaría un decodificador extra). Medir el tamaño antes y después.

**Listo cuando** las capturas en ambos tamaños se ven bien y los FPS medidos en el e2e no empeoran más de un 30 % respecto a la orrery.

---

### Fase 6 · Controles significativos y justificación técnica (A2)

**Dos controles nuevos**, con teclado, etiqueta y valor legible:

1. **Profundidad del corte** (slider 0–100 %): mueve el plano de recorte desde el motor cerrado hasta el interior completamente visible. Atajo sugerido: `C` / `Shift+C` para abrir y cerrar en pasos de 10 %.
2. **Carácter del motor** (selector: *Tranquilo*, *Deportivo*, *Carreras*): cambia parámetros **Designed** que se pasan a Rust (p. ej. constante de subida de rpm y umbral de la llama). Para eso, `engine_rpm` y `flame` reciben un argumento extra `character` (0, 1 o 2) **validado en Rust**; actualizar sus tests.

Ambos se restablecen con Reiniciar (R) y se documentan en la ayuda (?).

**Determinismo (A2):** añadir a los e2e que, para la misma posición de corte y el mismo carácter, pausa, seek y reinicio producen el mismo estado (`orreryTest()`), tal como en la fase 4.

**Justificación técnica:** `docs/JUSTIFICACION-TECNICA.md` comparando dos enfoques plausibles, por ejemplo:
- Simulación del motor en **Rust/Wasm con estado en el host** frente a **todo en JavaScript**: testabilidad nativa, contrato numérico estrecho, coste de la frontera Wasm por frame.
- **GLB con `AnimationMixer`** frente a **cinemática propia**: fidelidad visual frente a control y sincronía con el ciclo.

Media página, con la decisión tomada y por qué.

**Listo cuando** los dos controles funcionan con ratón y teclado, tienen tests y la justificación está escrita.

---

### Fase 7 · Versión para exhibición (A3)

**Tareas**
1. **Consola limpia:** pasar el e2e de consola en `npm run build && npm run preview`. Cero warnings de runtime propios.
2. **Recuperación de errores:** verificar y documentar los casos: Wasm ausente, WebGL no disponible, pérdida de contexto WebGL (ya existe), GLB ausente o corrupto (procedural), audio no decodificable.
3. **Evidencias:** guardar en `docs/evidencia/` capturas a 1440×1000 y 390×844 (reproduciendo, en pausa, con movimiento reducido, con ayuda abierta, con error de modelo) y, si es posible, una grabación corta. Se pueden generar con Playwright (`page.screenshot`) desde un test marcado como opcional (`CAPTURE_REVIEW=1`, como ya hace el repo).
4. **Documentación:**
   - README de la app: nueva sección sobre el motor, tabla de funciones de Rust en lenguaje llano (como la existente), comandos y atribución.
   - `public/architecture.html`: actualizar la tabla de funciones de Rust y el diagrama.
   - `docs/BUILD-NOTES.md`: añadir pasos con el mismo formato (archivos, concepto, test, qué puede fallar).
5. **`CREDITS.md`** y **`AI-USE.md`** completos.
6. **Defensa de dos minutos:** `docs/DEFENSA.md` con un **guion esquemático** (problema → idea → una característica seguida de principio a fin → una decisión técnica y su alternativa → una prueba que lo demuestra → límites honestos). **La redacción final y la defensa son de Iván**; Claude Code solo deja la estructura y las preguntas que debería saber responder.

**Listo cuando** `npm test`, `npm run build`, `cargo fmt --check` y `cargo clippy -D warnings` pasan, las evidencias están en `docs/evidencia/` y todos los documentos de la sección 5 existen.

---

### Fase 8 · Opcional: detección de onsets y sincronía con el ritmo

Solo después de cumplir el núcleo. No sustituye a nada de lo anterior.

1. Usar o mejorar `src/rhythm.js` como regla de ataques explícita (umbral adaptativo `baseline × factor`, intervalo mínimo entre eventos).
2. **Validarla:** tests con secuencias sintéticas de onsets (regulares, irregulares, silencio, seek) y una medida de aciertos sobre el fixture documentada en `docs/ONSETS.md`.
3. Solo entonces: anclar la fase del cigüeñal a los onsets para que cada ataque coincida con un punto muerto superior, y llamarlo "sincronía con onsets detectados" en la interfaz y la documentación.

---

## 5. Entregables (checklist final)

- [ ] `src/visualizers/engine-cutaway.js` — módulo propio con oclusión real
- [ ] `rust/src/lib.rs` — simulación del motor, con tests nativos
- [ ] `test/wasm-boundary.mjs`, `test/engine-cutaway.test.mjs`, e2e actualizados
- [ ] Controles: play/pausa, seek, ganancia, bucle, reinicio, teclado, movimiento reducido (existentes) + corte y carácter (nuevos)
- [ ] `docs/CONCEPTO.md` — declaración conceptual, tabla característica → propiedad → percepción, boceto
- [ ] `docs/FLUJO-DATOS.md` — diagrama de flujo de datos
- [ ] `docs/PREDICCION.md` — predicción y resultado medido en el navegador
- [ ] `docs/JUSTIFICACION-TECNICA.md` — comparación de dos enfoques
- [ ] `docs/DEFENSA.md` — guion de dos minutos (redacción de Iván)
- [ ] `docs/evidencia/` — capturas y grabación
- [ ] `CREDITS.md` — plantilla X1, Three.js, modelo CC BY, audios
- [ ] `AI-USE.md` — declaración de uso de IA
- [ ] README, `public/architecture.html` y `docs/BUILD-NOTES.md` actualizados

---

## 6. Plantilla de `AI-USE.md`

```markdown
# Declaración de uso de IA

## Herramientas
- Claude (claude.ai): ideación del concepto, boceto interactivo, búsqueda del modelo 3D, plan de implementación.
- Claude Code: andamiaje de archivos, tests, revisión de código, documentación.

## Qué hizo la IA
- <!-- lista concreta por fase -->

## Qué hice yo
- Implementé las funciones de Rust: <!-- lista -->
- Decisiones de diseño: <!-- lista -->
- Validé en el navegador: <!-- qué y cómo -->

## Qué revisé o rechacé de la IA
- <!-- ejemplos concretos -->

## Verificación
- Todo el código generado se ha ejecutado con `npm test` y revisado línea a línea.
```

---

## 7. Cómo trabajar con este plan

- Empieza cada sesión con: *"Lee PLAN-MOTOR.md y continúa con la fase N."*
- Antes de editar, inspecciona los archivos afectados; no asumas su contenido.
- Si algo del plan choca con el código real del repo, **el código manda**: adapta el plan, explica el cambio y actualiza este documento.
- Ejecuta los tests al final de cada tarea, no solo al final de la fase.
- No cambies la configuración de CI, de Pages ni del repositorio remoto.

---

## 8. Ajustes del plan tras inspeccionar el código (registro)

- **Ángulo del cigüeñal.** `crank_advance` devuelve el ángulo del ciclo en radianes de cigüeñal (0–4π = dos vueltas). El cigüeñal visible gira `angle mod 2π`, no `angle / 2`: así los cilindros 1 y 4 están en el punto muerto superior en 0° y 360°, y los cilindros 3 y 2 en 180° y 540°, que es justo donde `combustion` coloca sus explosiones (1‑3‑4‑2).
- **GLB.** Solo trae el tren alternativo (cigüeñal, bielas, pistones, bulones) con un clip `ArmatureAction` de 1.3333 s que es una vuelta exacta. Se usa `AnimationMixer` en pausa con `action.time = (angle mod 2π)/2π · duración`. El bloque, la culata, el colector y las bujías son procedurales. Los nombres llegan con los acentos dañados: `PARTS` usa expresiones regulares. Detalle en `docs/GLB-INSPECCION.md`.
- **`combustion(cycle_angle, cylinder, bass)`.** `cylinder` es `f32` (índice 0–3 = cilindros 1–4) para que Rust pueda rechazar `NaN` y los valores no enteros; un `i32` convertiría `NaN` en el cilindro 0 sin avisar.
- **`heat`.** "≈4 s subida, ≈8 s bajada" se interpreta como constantes de tiempo. Por eso el test de silencio comprueba que el calor parte de 0 y se queda en 0, y que desde 1 baja de 0.5 en 10 s y de 0.001 en 60 s.
- **Stubs de Rust.** Mientras Iván implementa, cada función devuelve `f32::NAN`, no `todo!()`: un panic dentro de `extern "C"` aborta todo el proceso de tests y solo se vería el primer fallo.
- **Autoría del Rust (regla 9).** A petición de Iván, Claude Code implementó también los cuerpos de la fase 1. Queda registrado en `AI-USE.md`. Si el enunciado exige que sea código del estudiante, Iván debe revisarlos o reescribirlos antes de entregar; los tests siguen siendo la especificación.
- **Carácter adelantado.** El argumento `character` de `engine_rpm` y `flame` (fase 6) se añadió antes de la fase 2 para no reescribir el host dos veces. Un valor no válido cuenta como Deportivo.
- **Seguidor de nivel (Designed).** Con la normalización fija de `features.js`, la música real apenas movía el motor (Thais: RMS ≈ 0,08, graves ≈ 0,03, máximo 1500 rpm). `createLevelFollower` divide cada lectura por su pico reciente (caída de 8 s, con suelo). `features` del diagnóstico sigue siendo la lectura bruta; `levels` es lo que reciben Rust y el módulo.
- **Interfaz en español.** Textos, mensajes de error y página de arquitectura; los e2e se actualizaron en consecuencia. Se retira la lectura de BPM porque el host ya no usa `rhythm.js`; el archivo y su test se conservan para la fase 8.
- **`docs/BUILD-NOTES.md`.** El existente está en la raíz del repositorio, no en la app; se amplió ese.
- **Rendimiento (fase 5).** Con GPU real, 60 FPS para la orrery y para el motor. Con SwiftShader (e2e), orrery 44 FPS y motor 11–12 FPS con resolución dinámica. El criterio del 30 % no se cumple en SwiftShader; se documenta en `docs/JUSTIFICACION-TECNICA.md`.
- **Optimización del GLB.** `npx @gltf-transform/cli` fue bloqueado por los permisos del entorno, así que Iván lo ejecutó a mano con `--compress meshopt`: de 3,4 MB a 0,47 MB. El host ya registraba `MeshoptDecoder`; `scripts/inspect-glb.mjs` y `test/engine-cutaway.test.mjs` también lo registran ahora. `npm test` pasa entero.
- **Grabación de vídeo (fase 7).** No se hizo; solo capturas.
- **Fase 8 (onsets).** `BeatTracker` contaba la media en frames (43) y no se reiniciaba al saltar, así que se sustituyó por `createOnsetDetector` (tiempo del medio, rearme por caída desde el pico, subida mínima desde el valle, reinicio si el tiempo vuelve atrás). Entrada: graves relativos **antes** del suavizado. El anclaje va en Rust (`crank_sync`, al PMS de explosión más cercano + 2°, salto ≤ 90°). En el frame del onset la combustión usa el nivel del ataque, porque el suavizado aún no ha subido. A 60 FPS: 22/22 sin falsos positivos y 28 ms de latencia. A 13 FPS (SwiftShader): 21/22 con 1 falso positivo, en el tramo de graves sostenido. Ver `docs/ONSETS.md`. El cuerpo de `crank_sync` lo escribió Claude Code a petición de Iván (regla 9, registrado en `AI-USE.md`).

