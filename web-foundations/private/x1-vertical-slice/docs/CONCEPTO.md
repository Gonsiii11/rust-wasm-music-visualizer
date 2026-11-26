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
| Medios (250–2000 Hz) | Mapeo lineal acotado (en JS) | Tinte de la luz de contorno | "Color de la canción" |
| RMS sostenido | `heat`: envolvente lenta (≈4 s subida, ≈8 s bajada) | Color de cuerpo negro del colector de escape | "Memoria: el motor se calienta en las partes intensas" |
| Graves + RMS altos | `flame`: umbral con histéresis | Llama en la salida del escape | "Petardeo en los momentos de máxima energía" |

**Nivel relativo (Designed):** antes de Rust, cada lectura se divide por su propio pico reciente (cae con una constante de 8 s, con un suelo mínimo). Así una pista tranquila también mueve el motor y una muy fuerte no lo deja saturado. Las lecturas brutas siguen disponibles como `features` en el diagnóstico.

**Carácter del motor (Designed):** Tranquilo, Deportivo o Carreras cambian en Rust la subida de rpm (0,5 / 0,25 / 0,12 s) y los umbrales de la llama (±0,1).

**Lenguaje honesto:** RMS y bandas son *energía*. La interfaz nunca dice "beat". Las explosiones siguen la energía de graves en el momento en que cada cilindro pasa por su carrera de explosión; no están sincronizadas con golpes detectados (eso sería la fase 8, opcional).

## Boceto

![Boceto conceptual](evidencia/boceto.png)

<!-- TODO Iván: aportar docs/evidencia/boceto.png -->
