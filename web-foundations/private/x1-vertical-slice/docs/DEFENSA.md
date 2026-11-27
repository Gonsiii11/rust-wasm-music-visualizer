# Defensa de dos minutos — guion esquemático

> Estructura de Claude Code. **La redacción final y la defensa son de Iván.**

| Tiempo | Bloque | Qué contar (notas) |
|---|---|---|
| 0:00–0:15 | **Problema** | <!-- TODO Iván: ¿qué falta en los visualizadores típicos? (formas abstractas que “bailan” sin relación clara con el sonido) --> |
| 0:15–0:35 | **Idea** | <!-- TODO Iván: el motor como metáfora de escucha: energía → trabajo, movimiento, calor y luz. El corte enseña el interior sin romper la oclusión. --> |
| 0:35–1:05 | **Una característica de principio a fin** | Sugerido: graves → `features.js` (35–250 Hz) → seguidor de nivel → `smooth` → `combustion(angle, cylinder, bass)` → opacidad del destello y `PointLight` del cilindro que explota. Enseñar la tabla de `docs/CONCEPTO.md`. |
| 1:05–1:25 | **Una decisión técnica y su alternativa** | Sugerido: `AnimationMixer` en pausa frente a acumular `mixer.update(delta)` o la cinemática propia (`docs/JUSTIFICACION-TECNICA.md`). |
| 1:25–1:45 | **Una prueba que lo demuestra** | Sugerido: la predicción de `docs/PREDICCION.md` (agudos → chispas sin explosiones; graves → explosiones y llama sin chispas) o el e2e de pausa (el ángulo no cambia en 1 s) y seek (`angle == crank_seed(time)`). |
| 1:45–2:00 | **Límites honestos** | Las barras son energía. Los onsets son una regla de ataques medida con señal sintética (`docs/ONSETS.md`), no un seguidor de compás, y a menos de 10 FPS pierden golpes. El seguidor de nivel hace relativas las lecturas. Rendimiento por software. Los cuerpos de Rust los escribió Claude Code (ver `AI-USE.md`). |

## Preguntas que conviene saber responder

1. ¿Por qué el cigüeñal avanza con `currentTime` y no contando frames? ¿Qué pasa al pausar, saltar o volver de una pestaña oculta?
2. ¿Qué hace `crank_advance` si `media_delta` es negativo o mayor que 0,25 s? ¿Por qué 0,25?
3. ¿Por qué el ciclo dura 720° y el cigüeñal visible gira `angle mod 2π`? ¿Dónde explota cada cilindro?
4. ¿Por qué `cylinder` es `f32` y no un entero en la frontera Wasm?
5. ¿Qué es la histéresis de la llama y qué test demuestra que no parpadea?
6. ¿Cómo garantizas que `heat` y `engine_rpm` dan lo mismo a 30 y a 144 Hz?
7. ¿Qué es *Designed* y qué es *Computed* en tu tabla? ¿Por qué no llamas «beat» a los graves?
8. ¿Qué hace el seguidor de nivel y qué cambiaría sin él con la pista de Thais?
9. ¿Cómo se ve el interior sin transparencias? (planos de recorte + tapa de sección con caras traseras)
10. ¿Qué libera `dispose()` y cómo lo compruebas? (test con eventos `dispose` contados)
11. ¿Qué pasa si el GLB no carga? ¿Y si carga pero le faltan piezas?
12. ¿Qué escribiste tú y qué escribió la IA? ¿Qué revisaste o rechazaste?
13. ¿Qué diferencia hay entre energía, onset y beat? ¿Por qué el detector usa los graves *sin* suavizar y el tiempo del medio?
14. ¿Por qué `crank_sync` deja el cigüeñal 2° *después* del punto muerto superior y nunca salta más de 90°?
15. ¿Cómo mediste la precisión de los onsets y por qué falla a pocos FPS?
