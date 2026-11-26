# Predicción comprobada en el navegador (A1)

## Predicción (escrita antes de medir)

> En la fase de solo agudos del fixture, `spark` será alto, mientras que `combustion` y `flame` se mantendrán bajos; en la fase de solo graves ocurrirá lo contrario.

Umbrales con los que se da por cumplida (fijados antes de medir):

| Fase | `spark` | `combustion` (máximo de los 4 cilindros) | `flame` |
|---|---|---|---|
| Solo agudos (4,5 kHz) | > 0,5 | < 0,1 | < 0,1 |
| Solo graves (100 Hz) | < 0,1 | > 0,5 | > 0,5 |

## Método

- **Señal:** el WAV sintético del e2e (`waveFile()` en `test/e2e/instrument.spec.js`): 0–6 s seno de 100 Hz, 6–12 s seno de 4,5 kHz, 12–14 s silencio. Amplitud 0,45 y 48 kHz.
- **Medida:** el test `prediction (docs/PREDICCION.md)…` reproduce el archivo y, dentro de la página, muestrea `window.orreryTest()` en cada frame durante 3 s de cada fase. Guarda el máximo de cada valor. Los valores son las salidas de Rust/Wasm que recibe el visualizador.
- **Ventanas:** graves ≈1,5–4,5 s; agudos ≈7,5–10,5 s. Se deja 1,5 s de margen tras el cambio de fase para que el suavizado, el seguidor de nivel y la caída de la llama (≈0,3 s) se asienten.
- **Comando:** `npx playwright test -g prediction` (también corre dentro de `npm test`).

## Resultado medido

- **Fecha:** 2026-11-26 18:13 UTC
- **Navegador:** Chromium 159.0.8154.6, headless, renderizado por software SwiftShader
- **Sistema:** macOS, Apple M3 Pro

| Fase | Frames muestreados | `spark` | `combustion` | `flame` | rpm máx. | nivel graves | nivel agudos |
|---|---|---|---|---|---|---|---|
| Solo graves | 36 | **0,000** | **0,9997** | **1,000** | 7166 | 1,000 | 0,0001 |
| Solo agudos | 50 | **1,000** | **0,00000002** | **0,0004** | 7199 | 0,00002 | 1,000 |

**La predicción se cumple** en las dos fases y con margen amplio en todos los umbrales.

## Lectura honesta

- Las rpm están altas en las dos fases porque dependen de la energía total (RMS), y los dos tonos tienen la misma amplitud. Es lo esperado: el giro sigue a la energía y las bandas deciden *qué* pasa dentro del motor.
- Con tonos puros, el seguidor de nivel (Designed, `createLevelFollower` en `src/features.js`) lleva cada banda a 1. Con música real los niveles son intermedios y las fases no se separan tan limpio. Con la pista de Thais, por ejemplo, el nivel relativo de graves ronda 0,16 de media y 0,3 de pico.
- El muestreo va por frames. A 12–20 FPS (SwiftShader) un destello de combustión puede caer entre dos frames; el máximo sigue siendo representativo porque hay unos nueve destellos por segundo a esas rpm.
- No es detección de beats: las explosiones siguen a la **energía** de graves en el ángulo de cada cilindro.
