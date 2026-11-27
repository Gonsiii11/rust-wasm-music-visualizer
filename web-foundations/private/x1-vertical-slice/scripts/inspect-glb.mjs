// Inspect a GLB without new dependencies: three's GLTFLoader parses the ArrayBuffer in Node.
// Usage: node scripts/inspect-glb.mjs [public/models/engine.glb]
// Its output is the generated part of docs/GLB-INSPECCION.md; the analysis section there is hand-written.
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const path = process.argv[2] ?? new URL('../public/models/engine.glb', import.meta.url);
const bytes = await readFile(path);
const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(buffer, '');
const fmt = (v) => v.toArray().map((n) => n.toFixed(3)).join(', ');
const out = [];
out.push(`# Inspección del GLB\n\nGenerado con \`node scripts/inspect-glb.mjs\` (${bytes.byteLength} bytes).\n`);
out.push(`- Generador: ${gltf.asset.generator ?? '—'}`);
for (const [key, value] of Object.entries(gltf.asset.extras ?? {})) out.push(`- ${key}: ${value}`);
out.push('\n## Árbol de nodos\n\n| Profundidad | Nombre | Tipo | Posición | Rotación (rad) | Escala |\n|---|---|---|---|---|---|');
const meshes = [], materials = new Set(), bones = [];
gltf.scene.traverse((o) => {
  let depth = 0; for (let p = o.parent; p; p = p.parent) depth++;
  out.push(`| ${depth} | ${'· '.repeat(depth)}${o.name || '(sin nombre)'} | ${o.type} | ${fmt(o.position)} | ${[o.rotation.x, o.rotation.y, o.rotation.z].map((n) => n.toFixed(3)).join(', ')} | ${fmt(o.scale)} |`);
  if (o.isMesh) { meshes.push(o); [].concat(o.material).forEach((m) => materials.add(m)); }
  if (o.isBone) bones.push(o.name);
});
out.push(`\n## Mallas (${meshes.length})\n\n| Malla | Padre | Vértices | Material |\n|---|---|---|---|`);
for (const m of meshes) out.push(`| ${m.name} | ${m.parent?.name} | ${m.geometry.attributes.position.count} | ${[].concat(m.material).map((x) => x.name).join(', ')} |`);
out.push(`\n## Huesos (${bones.length})\n\n${bones.length ? bones.join(', ') : 'Ninguno: el rig se exportó como jerarquía de nodos animados, sin skinning.'}`);
out.push(`\n## Materiales (${materials.size})\n`);
for (const m of materials) out.push(`- ${m.name} (${m.type}) color #${m.color?.getHexString()} metalness ${m.metalness} roughness ${m.roughness}; mapas: ${Object.keys(m).filter((k) => /Map$/.test(k) && m[k]).join(', ') || 'ninguno'}`);
out.push(`\n## Clips de animación (${gltf.animations.length})\n`);
for (const clip of gltf.animations) {
  out.push(`### ${clip.name} — ${clip.duration.toFixed(4)} s, ${clip.tracks.length} pistas\n\n| Pista | Claves | Inicio | Fin |\n|---|---|---|---|`);
  for (const t of clip.tracks) out.push(`| ${t.name} | ${t.times.length} | ${t.times[0].toFixed(3)} | ${t.times.at(-1).toFixed(3)} |`);
}
gltf.scene.updateMatrixWorld(true);
const box = new THREE.Box3().setFromObject(gltf.scene);
out.push(`\n## Caja envolvente (pose de reposo, coordenadas del mundo)\n\n- min: ${fmt(box.min)}\n- max: ${fmt(box.max)}\n- tamaño: ${fmt(box.getSize(new THREE.Vector3()))}\n- centro: ${fmt(box.getCenter(new THREE.Vector3()))}`);
console.log(out.join('\n'));
