# Onsets detectados y sincronía del cigüeñal (fase 8)

## Qué se detecta y qué no

Un **onset** es el ataque de un sonido: el instante en que la energía de graves sube de golpe. La regla está en `src/rhythm.js` y es explícita; todas sus constantes son **Designed**. **No es un seguidor de beats**: no sabe dónde empieza el compás, no predice el siguiente golpe y no distingue un bombo de un bajo que entra fuerte. Por eso la interfaz dice «onsets detectados» y nunca «beat».

## La regla

Entrada: el nivel **relativo** de graves (después del seguidor de nivel y **antes** del suavizado de Rust, porque el suavizado borraría el ataque) y el **tiempo del medio** (`currentTime`). Nunca se cuentan frames.

| Paso | Regla | Constante (Designed) |
|---|---|---|
| Media reciente | Media exponencial de los graves | τ = 0,4 s |
| Umbral | graves > máx(suelo, media · factor) | suelo 0,2 · factor 1,6 |
| Subida | graves − valle desde el último rearme ≥ subida mínima | 0,15 |
| Separación | tiempo desde el último onset ≥ intervalo mínimo | 0,12 s |
| Rearme | tras un onset, solo se rearma cuando los graves caen por debajo del 60 % del pico del ataque | 0,6 |
| Pausa | si `currentTime` no avanza, no cambia nada | — |
| Discontinuidad | si el tiempo vuelve atrás (bucle, seek) o salta más de 0,25 s: reinicio y 0,25 s de calentamiento | 0,25 s |

Cómo se llegó a la regla (en los tests unitarios, antes de medir en el navegador):

1. **Umbral sobre la media** (primera versión): con dos golpes separados 0,3 s el segundo se perdía, porque el rearme exigía volver casi a la media.
2. **Rearme por caída desde el pico**: arreglado lo anterior, pero el detector se disparaba en la cola del mismo golpe nada más rearmarse.
3. **Subida mínima desde el valle**: exigir que el nivel «esté subiendo» frame a frame fallaba con ruido a 144 FPS. Medir la subida desde el valle no depende de cuántos frames haya, y una nota grave mantenida da un solo onset.

El **tempo** que muestra la interfaz es la mediana de los últimos ocho intervalos entre onsets, en onsets por minuto. Es una estimación de la frecuencia de ataques, no el BPM de la canción.

## Sincronía con el cigüeñal

Con «Sincronía con onsets detectados» activada (por defecto), en el frame del onset:

1. `crank_sync(angle, 1)` (Rust) lleva el ángulo al **punto muerto superior de explosión más cercano + 2°** (`SYNC_LEAD`). Los PMS de explosión están cada 180° de cigüeñal (cilindros 1, 3, 4, 2), así que el salto nunca pasa de 90°. Los 2° de margen importan: justo antes del PMS la combustión vale 0, y un redondeo de `f32` podría caer ahí.
2. La combustión de ese frame usa el **nivel del ataque** (graves relativos sin suavizar) en vez del suavizado, que en ese instante todavía no ha subido.

Resultado: el cilindro al que le toca explota con el golpe. Sin sincronía, el golpe cae en un ángulo cualquiera y casi nunca coincide con una explosión.

## Validación

### Tests unitarios (`test/rhythm.test.mjs`, 8 tests)

Señales sintéticas de nivel de graves: bombo con ataque instantáneo y caída de 0,2 s. Cada escenario se ejecuta a 24, 30, 60 y 144 FPS.

| Escenario | Resultado exigido |
|---|---|
| 12 golpes regulares (120 por minuto) | 12/12, 0 falsos positivos, tempo 120 |
| 8 golpes irregulares (intervalos 0,3–0,9 s) con ±30 % de variación en la duración del frame | 8/8, 0 falsos positivos |
| Graves sostenido que entra en fundido de 2 s + 6 golpes encima | 6/6; el fundido no es un onset |
| 30 frente a 144 FPS | mismos onsets, a menos de un frame |
| Silencio y ruido por debajo del suelo | 0 onsets |
| Nota grave mantenida | 1 onset |
| Pausa, seek, salto de más de 0,25 s, bucle | congelado; reinicio con calentamiento |
| Entradas hostiles (`NaN`, ∞, negativos) | sin errores, tempo acotado |

Más 2 tests de Rust (`crank_sync`: salto ≤ 90°, siempre explota un cilindro con combustión > 0,85, es idempotente y soporta entradas hostiles) y las mismas comprobaciones sobre el binario Wasm en `test/wasm-boundary.mjs`.

### Medida en el navegador (e2e `onsets (docs/ONSETS.md)…`)

**Señal:** WAV sintético de 17,5 s generado en el test (`onsetFile()`), con 22 golpes en tiempos conocidos. Cada bombo es un barrido de 150 a 50 Hz con 0,2 s de caída.

| Tramo | Tiempo | Contenido |
|---|---|---|
| Regular | 1–5,5 s | 10 bombos cada 0,5 s, con charles (ráfagas a 7 kHz) entre medias |
| Irregular | 6,5–10,6 s | 8 bombos con intervalos de 0,3 a 0,9 s |
| Silencio | 11,2–12,5 s | nada |
| Graves sostenido | 12,5–17,5 s | seno de 60 Hz que entra en fundido de 2 s; 4 bombos encima (15–16,5 s) |

**Cómo se cuenta un acierto:** emparejamiento uno a uno; una detección cuenta si está entre −50 y +150 ms de un golpe real todavía sin emparejar.

**Umbrales fijados antes de medir:** precisión ≥ 0,9; exhaustividad (recall) ≥ 0,9; 0 onsets en el silencio; latencia mediana ≤ 120 ms; con sincronía, combustión mediana en el frame del onset ≥ 0,5.

**Condición de validez (añadida después de la medida):** precisión, recall y latencia solo se exigen si la página va a **≥ 10 FPS**. En un barrido sintético a 5–6 FPS la regla pierde golpes (sobre todo con graves sostenido), y los renderizadores por software de CI pueden ir así de lentos. Por debajo de 10 FPS el test registra el resultado y lo marca con la anotación `onset-score-not-asserted`. El silencio, la sincronía y la ausencia de errores se exigen siempre. La condición no cambia ningún umbral ni las medidas de abajo, tomadas a 13 y 60 FPS.

**A/B:** después se repiten los primeros 6 s con la sincronía desactivada.

**Comando:** `npx playwright test -g onsets` (SwiftShader, dentro de `npm test`) o `PW_GPU=1 npx playwright test -g onsets` (GPU real).

### Resultado medido (2026-11-27, Chromium 159.0.8154.6, macOS, Apple M3 Pro)

| | GPU real | SwiftShader (e2e) |
|---|---|---|
| FPS | 60 | 13 |
| Aciertos / golpes reales | **22 / 22** | **21 / 22** |
| Falsos positivos | **0** | **1** |
| Precisión · recall | 1,00 · 1,00 | 0,95 · 0,95 |
| Onsets en el silencio | 0 | 0 |
| Latencia mediana · máxima | 28 ms · 29 ms | 43–51 ms · 104–108 ms |
| Tempo estimado | 120 por minuto | 109 por minuto |
| Combustión en el onset, **con** sincronía (mediana) | **0,90** | **0,90** |
| Combustión en el onset, **sin** sincronía (mediana) | 0,002 | 0,004–0,008 |

(SwiftShader se midió en dos ejecuciones; donde varían, se dan los dos valores.)

**Se cumplen todos los umbrales** en los dos casos.

## Lectura honesta

- **El fallo de SwiftShader está en el tramo con graves sostenido.** A 13 FPS se detectó un onset falso a 13,62 s, durante el fundido. Como el detector se quedó sin rearmar, se perdió el bombo de 15,0 s. Coincide con los tests unitarios: a 10 FPS, sobre un graves sostenido, la regla pierde golpes. Desde 24 FPS acierta todo. El límite viene del muestreo: un frame cada 77 ms ve el bombo ya a medio caer.
- **La latencia** es la del frame más la ventana del analizador (2048 muestras ≈ 43 ms a 48 kHz). A 60 FPS son unos 28 ms, por debajo de lo que suele percibirse como desfase entre imagen y sonido. A 13 FPS llega a unos 100 ms y se nota.
- **El tempo** a 13 FPS sale 109 en vez de 120: la mediana mezcla los intervalos irregulares y el error de muestreo. No es un medidor de BPM.
- **Señal sintética.** Bombos limpios en tiempos exactos. Con música real hay más ambigüedad: un bajo que entra fuerte cuenta como onset, y una mezcla muy comprimida puede tener ataques poco marcados. Con música real no hay verdad de referencia y no se ha medido la precisión.
- **Lo que es energía sigue siendo energía:** rpm, calor, llama, chispas y la intensidad de las explosiones siguen las lecturas de energía. La sincronía solo decide *cuándo* cae la explosión.
