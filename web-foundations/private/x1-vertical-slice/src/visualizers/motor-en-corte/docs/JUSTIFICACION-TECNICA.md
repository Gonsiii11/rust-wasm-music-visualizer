# Justificación técnica (A2)

## 1. Simulación en Rust/Wasm con estado en el host frente a todo en JavaScript

| | Rust/Wasm, estado en el host (elegido) | Todo en JavaScript |
|---|---|---|
| Tests | 19 tests nativos (`cargo test`) en milisegundos, más los mismos contratos sobre el binario Wasm (`test/wasm-boundary.mjs`) | Posibles con `node --test`, pero sin tipos `f32` ni garantía de que lo probado sea lo que corre |
| Contrato | Siete funciones `f32 → f32` sin punteros ni memoria compartida. Rust valida `NaN`, infinitos, cilindro y carácter. | Fácil que un `undefined` se cuele como `NaN` y envenene la escena |
| Estado | Explícito: el host pasa `previous`. Pausa, seek y reinicio son asignaciones visibles en `clearHistory()`. | Tentación de esconder estado en closures o módulos |
| Coste | ≈12 llamadas a la frontera por frame (4 `smooth` + 8 del motor). Escalares, sin copias: despreciable frente al render. | Ninguna frontera |
| Riesgo | Hay que recompilar el Wasm y mantener la lista de exportaciones de `loadKernel()` | Menos piezas |

**Decisión:** Rust/Wasm. El motor es la parte con más casos límite (limitador, histéresis, envoltura del ángulo a 720°, discontinuidades) y la que más se beneficia de tests nativos rápidos y de un contrato numérico estrecho. El coste de la frontera es de unas decenas de llamadas escalares por frame.

## 2. GLB con `AnimationMixer` frente a cinemática propia

| | `AnimationMixer` en pausa (elegido para el GLB) | Cinemática biela-manivela propia |
|---|---|---|
| Fidelidad | Usa la animación del autor: bielas, bulones y pistones encajan sin reconstruir la jerarquía del rig | Exige conocer pivotes y orientaciones de cada nodo; el rig de Sketchfab tiene 5 niveles anidados con escalas no uniformes |
| Sincronía | `action.time = (θ mod 2π)/2π · 1,3333 s`. El clip es exactamente una vuelta (medido en `docs/GLB-INSPECCION.md`), así que la pose es función pura del ángulo. | Exacta por construcción |
| Control | Limitado a lo que trae el clip | Total |
| Tests | Comprobado en Node con el GLB real: el pistón 3 está arriba media vuelta después que el 1 | `y = r·cos θ + √(L² − r²·sin² θ)`, comprobado al 1e-4 |

**Decisión:** las dos, cada una donde encaja. Con el GLB se usa el mixer en pausa, nunca `mixer.update(delta)` acumulado. La cinemática propia mueve la versión procedural (respaldo si el GLB falta o está corrupto) y un GLB que tenga las piezas pero no la animación. La geometría procedural usa las mismas medidas que el GLB (separación 1, carrera 0,81, biela 1,49), así que el cambio de una a otra no mueve el encuadre.

## 3. Decisiones menores registradas

- **Seguidor de nivel (Designed).** La normalización fija de `features.js` deja la música real en niveles muy bajos (Thais: RMS ≈ 0,08, graves ≈ 0,03). Cada banda se divide por su pico reciente, que cae con una constante de 8 s, con un suelo que evita amplificar ruido. Alternativa descartada: multiplicadores fijos. Con ellos o se satura el tono de prueba o la música ambiental no mueve el motor.
- **Resolución dinámica.** En equipos lentos se baja la resolución en pasos de 12,5 % (mínimo 50 %) en lugar de perder frames. Con GPU (Apple M3 Pro, Metal) el motor va a 60 FPS, igual que la orrery, con la resolución al 100 %. En el e2e (SwiftShader, rasterizado por CPU) la orrery da 44 FPS y el motor 11–12 FPS con la resolución al 50–62 %. **El criterio de la fase 5 («no empeorar más de un 30 %») no se cumple en SwiftShader.** El coste es por píxel: entorno PBR, cuatro luces, sombras y planos de recorte sobre un motor que llena la pantalla.
