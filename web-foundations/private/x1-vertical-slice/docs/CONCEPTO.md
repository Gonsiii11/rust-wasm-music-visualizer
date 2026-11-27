# Concepto — Motor en corte

## Declaración conceptual

<!-- TODO Iván: un párrafo propio (5–8 frases). Estructura sugerida:
1. Qué es: un motor de cuatro cilindros en línea, abierto por un plano de corte, que la música hace funcionar.
2. Por qué un motor: la escucha como trabajo mecánico; energía que se transforma en movimiento, calor y luz.
3. Qué debe sentir quien mira: que la canción "empuja" el cigüeñal y que las partes intensas dejan huella (calor).
4. Qué NO pretende: no es una simulación termodinámica ni un detector de beats; es un mapeo diseñado y honesto.
5. Por qué el corte: ver el interior sin romper la oclusión; la profundidad física es parte del significado. -->

## Característica → propiedad → percepción

Las lecturas de audio son **Computed** (`src/features.js`, normalizadas 0–1). Los rangos y curvas de Rust son **Designed**: decisiones de diseño, no física.

| Característica (Computed) | Transformación en Rust (Designed) | Propiedad visual | Percepción buscada |
|---|---|---|---|
| RMS | `engine_rpm`: inercia asimétrica (sube rápido, baja lento) y limitador | Velocidad del cigüeñal, aguja del cuentavueltas | "El motor acelera con la canción" |
| Graves (35–250 Hz) | `combustion`: curva no lineal según el ángulo del ciclo de cada cilindro | Destello y luz en la cámara del cilindro que está en combustión | "Cada golpe grave es una explosión" |
| Agudos (2–10 kHz) | `spark`: mapeo no lineal con umbral | Chispas en las bujías | "El brillo de la música salta como chispas" |
| Equilibrio graves / medios / agudos | `musicColor` (JS, Designed): media circular de tonos por banda (graves rojo anaranjado, medios cian, agudos violeta) ponderada por su nivel; saturación según la energía total | Color del contraluz, de la luz ambiente y de la tapa de balancines | "Color de la canción": la escena se tiñe según qué banda domina |
| Color de la canción + RMS + calor | `src/backdrop.js` (host, Designed): shader de fondo a pantalla completa | Halo y humo lento detrás del motor teñidos con el color de la canción, más intensos con la energía; resplandor cálido bajo cuando el colector está caliente | "El taller respira con la música" |
| Graves (intensidad) | Interpolación naranja → blanco azulado con `bass²` | Color del destello de combustión | "Explosión más caliente cuanto más fuerte el grave" |
| Agudos (intensidad) | Interpolación amarillo → blanco cian | Color de las chispas | "Chispas más frías y brillantes" |
| RMS sostenido | `heat`: envolvente lenta (≈4 s subida, ≈8 s bajada) | Color de cuerpo negro del colector de escape | "Memoria: el motor se calienta en las partes intensas" |
| Graves + RMS altos | `flame`: umbral con histéresis | Llama en la salida del escape | "Petardeo en los momentos de máxima energía" |
| Onsets de graves (regla explícita en `src/rhythm.js`, validada en `docs/ONSETS.md`) | `crank_sync`: el cigüeñal salta al punto muerto superior de explosión más cercano (≤ 90°) | El cilindro que toca explota en el instante del ataque; testigo de onset junto al cuentavueltas | "Cada golpe grave es una explosión", ahora también en el tiempo |

**Nivel relativo (Designed):** antes de Rust, cada lectura se divide por su propio pico reciente (cae con una constante de 8 s, con un suelo mínimo). Así una pista tranquila también mueve el motor y una muy fuerte no lo deja saturado. Las lecturas brutas siguen disponibles como `features` en el diagnóstico.

**Carácter del motor (Designed):** Tranquilo, Deportivo o Carreras cambian en Rust la subida de rpm (0,5 / 0,25 / 0,12 s) y los umbrales de la llama (±0,1).

**Lenguaje honesto:** RMS y bandas son *energía*. La interfaz nunca dice "beat". La intensidad de las explosiones sigue la energía de graves. Su *momento* lo decide la sincronía con **onsets detectados** (fase 8): una regla explícita de ataques, validada con señales sintéticas y medida en el navegador (`docs/ONSETS.md`). No es un seguidor de compás.

## Boceto

![Boceto conceptual](evidencia/boceto.png)

<!-- TODO Iván: aportar docs/evidencia/boceto.png -->
