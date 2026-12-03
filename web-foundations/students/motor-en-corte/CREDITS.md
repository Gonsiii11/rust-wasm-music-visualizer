# Créditos

| Elemento | Autor | Licencia / derechos | Enlace |
|---|---|---|---|
| Plantilla X1 / Tidal Orrery (arquitectura Vite + Rust/Wasm + Three.js, tests, transporte de audio) | Rubén Vega Balbás, PhD · UDIT | Material docente del curso | — |
| Three.js 0.180 y `three/addons` (GLTFLoader, OrbitControls, RoomEnvironment) | mrdoob y colaboradores | MIT | https://threejs.org |
| Modelo "Rigged 4-Cylinder Engine (FREE)" (`public/models/engine.glb`: cigüeñal, bielas, pistones, bulones y su animación) | david.gnzlv | CC BY 4.0 | https://sketchfab.com/3d-models/rigged-4-cylinder-engine-free-e14ebe68273d49a3becda6802270b4b0 |
| Bloque, culata, colector, bujías y efectos (geometría procedural) | Iván Herrera González | Propio | — |
| `public/audio/fixture-tone.wav` (señal de prueba sintética) | Generado por `scripts/generate-fixture.py` | Original, sin grabaciones de terceros | — |
| "Thais Theme · Owls" (`public/audio/thais_theme_owls_v2.mp3`) | © 2024 Rubén Vega Balbás & Thais Vega Egido | Derechos cedidos para esta demo | — |

**Cambios sobre el modelo CC BY:** se optimizó con `@gltf-transform/cli optimize --compress meshopt` (compresión meshopt, vértices soldados y simplificación ligera: entre un 3 % y un 14 % menos vértices por pieza; se eliminaron dos nodos raíz cuyas rotaciones se anulaban y se remuestreó la animación). En tiempo de ejecución se cambian materiales, escala y posición, y se combina con geometría propia. Detalle en `docs/GLB-INSPECCION.md`.
