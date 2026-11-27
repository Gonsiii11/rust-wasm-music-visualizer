# Declaración de uso de IA

## Herramientas
- Claude (claude.ai): ideación del concepto, boceto interactivo, búsqueda del modelo 3D, plan de implementación.
- Claude Code: andamiaje de archivos, tests, revisión de código, documentación.

## Qué hizo la IA
- Fase 0: rama `feat/engine-cutaway`, `docs/CONCEPTO.md` (tabla, hueco para la declaración), `docs/FLUJO-DATOS.md`, `CREDITS.md`, esta plantilla, `scripts/inspect-glb.mjs` y `docs/GLB-INSPECCION.md`.
- Fase 1: firmas, constantes **Designed**, comentarios `///` y 14 tests nativos de las siete funciones del motor en `rust/src/lib.rs` (con stubs que devuelven `NaN`); comprobaciones del motor en `test/wasm-boundary.mjs`; lista de exportaciones en `loadKernel()`. Para asegurar que los tests se pueden cumplir, Claude Code escribió una implementación de referencia **desechable fuera del repositorio**, la usó para corregir dos tests mal planteados (el ángulo daba una vuelta exacta) y la borró; no se ha copiado al proyecto.
- Fase 1 (cuerpos): a petición expresa de Iván ("ejecuta tú los TODO"), Claude Code implementó también los cuerpos de `engine_rpm`, `crank_advance`, `crank_seed`, `combustion`, `spark`, `heat` y `flame`, y extrajo los helpers `seconds`, `approach` y `wrap_cycle` (`smooth` sigue haciendo lo mismo). La regla 9 del plan pedía que esto lo hiciera el estudiante; ver «Qué hice yo».
- Fase 2: estado del motor en el host, `clearHistory()` con `crank_seed`, carga del GLB con aviso y respaldo procedural, escena (`RoomEnvironment`, niebla, recorte local), diagnóstico `orreryTest()` ampliado, interfaz traducida al español.
- Fase 3: módulo `src/visualizers/engine-cutaway.js` (geometría procedural, tapa de sección, mapeo `PARTS`, `AnimationMixer` en pausa, combustión, chispas con hash, llama, calor, `dispose()`).
- Fase 4: `test/engine-cutaway.test.mjs` (11 tests), e2e reescritos (11 tests), `docs/PREDICCION.md` con la medida.
- Fase 5: materiales, luces, cuentavueltas, ajustes de cámara para móvil, resolución dinámica y medidas de rendimiento.
- Fase 6: argumento `character` validado en Rust (y su test), controles de corte y carácter, test e2e de determinismo, `docs/JUSTIFICACION-TECNICA.md`.
- Fase 7: README, `public/architecture.html`, notas de construcción, capturas en `docs/evidencia/` y estructura de `docs/DEFENSA.md`.
- Propuestas de diseño de la IA no pedidas en el plan: seguidor de nivel adaptativo (`createLevelFollower`), resolución dinámica y frame de precalentamiento.
- Color según la música (a petición de Iván): `musicColor` y `BAND_HUES` en el módulo, color de la combustión y de las chispas, y su test.
- Fondo ambiental (a petición de Iván): `src/backdrop.js` con su test, suelo que se funde a transparente y conexión en el host.
- Fase 8 (a petición de Iván, «haz la fase 8»): regla de onsets reescrita en `src/rhythm.js` (por tiempo del medio, no por frames), `test/rhythm.test.mjs` (8 tests), función Rust `crank_sync` **con su cuerpo** y 2 tests nativos, comprobaciones en `test/wasm-boundary.mjs`, conexión en el host (casilla de sincronía, testigo y contador de onsets, diagnóstico), e2e con WAV sintético de tiempos conocidos y A/B con y sin sincronía, `docs/ONSETS.md`. Se borró el test del antiguo `BeatTracker`. Como en la fase 1, el cuerpo de `crank_sync` lo escribió la IA, no el estudiante (regla 9).
- Revisión de modularidad (a petición de Iván): se extrajeron `src/engine-sim.js` (estado del motor y onsets, con `test/engine-sim.test.mjs`) y `src/camera.js` de `main.js`; `createVisualizer` se dividió en funciones de construcción con nombre; los generadores de audio de los e2e pasaron a `test/e2e/fixtures.js`. Sin cambios de comportamiento: la escena generada es idéntica objeto a objeto y los WAV, byte a byte.
- <!-- lista concreta por fase -->

## Qué hice yo
- Implementé las funciones de Rust: ninguna; las escribió Claude Code a petición mía. <!-- Iván: indica aquí si las has revisado, modificado o reescrito tú, y cuáles. -->
- Decisiones de diseño: <!-- lista -->
- Validé en el navegador: <!-- qué y cómo -->

## Qué revisé o rechacé de la IA
- <!-- ejemplos concretos -->

## Verificación
- Todo el código generado se ha ejecutado con `npm test` y revisado línea a línea.
