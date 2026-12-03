# Flujo de datos

```mermaid
flowchart LR
  A[Archivo local / fixture / pista Thais] --> B[HTMLAudioElement<br/>currentTime = reloj del medio]
  B --> C[MediaElementSource]
  C --> D[GainNode<br/>ganancia y silencio]
  D --> E[AnalyserNode<br/>FFT 2048, sin suavizado]
  E --> F[features.js<br/>RMS, graves, medios, agudos 0–1<br/>Computed]
  F --> F2[Seguidor de nivel<br/>pico reciente, caída 8 s<br/>Designed]
  F2 --> G[Kernel Rust/Wasm<br/>smooth, engine_rpm, crank_advance,<br/>crank_sync, combustion, spark, heat, flame<br/>Designed]
  F2 -- graves relativos sin suavizar --> O[rhythm.js<br/>regla de onsets<br/>tiempo del medio]
  O -- onset + nivel del ataque --> G
  H[(Estado en el host<br/>angle, rpm, heat, flame)] <--> G
  B -. media_delta / seek / reinicio .-> H
  G --> I[values]
  I --> J[engine-cutaway.js<br/>subárbol propio]
  J --> K[Three.js / WebGL2<br/>depth test + clippingPlanes]
  D --> L[Altavoces]
```

- **Un solo grafo y un solo bucle:** `src/audio.js` es dueño del audio; `src/main.js` del bucle `requestAnimationFrame`. El estado del motor y el detector de onsets viven en `src/engine-sim.js`, que `main.js` avanza una vez por frame.
- **Dos lecturas:** `features` son las lecturas brutas (Computed); `levels` son los niveles relativos tras el seguidor de nivel y `smooth` (Designed), que son los que reciben Rust y el módulo.
- **Estado explícito:** Rust no guarda nada; el host le pasa el valor anterior (`previous`) en cada frame.
- **Onsets (fase 8):** `rhythm.js` recibe los graves relativos *antes* del suavizado y el tiempo del medio. En el frame de un onset, y si la sincronía está activada, `crank_sync` ancla el cigüeñal y la combustión usa el nivel del ataque. `clearHistory()` también reinicia el detector.
- **Tiempo:** el cigüeñal avanza con `media_delta = currentTime − tiempo anterior`. En pausa `media_delta = 0`; en seek, reinicio, cambio de pista o pestaña oculta el host llama a `clearHistory()` y reinicia con `crank_seed(time)`.
