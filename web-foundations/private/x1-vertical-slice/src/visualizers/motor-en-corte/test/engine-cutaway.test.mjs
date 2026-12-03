import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { createVisualizer, LAYOUT, mapParts, pistonPinY } from '../src/visualizers/engine-cutaway.js';

const silenceValues = () => ({ angle: 0, rpm: 900, heat: 0, flame: 0, combustion: [0, 0, 0, 0], spark: 0, cut: 0.7 });
const loudValues = () => ({ angle: 2.1, rpm: 6800, heat: 0.8, flame: 0.9, combustion: [0.1, 0.9, 0.05, 0], spark: 0.8, cut: 0.7 });

function setup(options = {}, features = { rms: 0.5, bass: 0.5, mid: 0.5, high: 0.5 }) {
  const scene = new THREE.Scene();
  const visualizer = createVisualizer({ scene, THREE, features, options });
  const root = scene.getObjectByName('Engine Cutaway');
  const transforms = () => {
    root.updateMatrixWorld(true);
    const result = [];
    root.traverse((object) => result.push([...object.matrixWorld.elements]));
    return result;
  };
  const worldY = (name) => {
    root.updateMatrixWorld(true);
    return root.getObjectByName(name).getWorldPosition(new THREE.Vector3()).y;
  };
  return { scene, visualizer, root, transforms, worldY, features };
}

test('same values and time replay the same pose; different values give a different pose', () => {
  const { visualizer, transforms } = setup();
  visualizer.update({ values: loudValues(), time: 3 });
  const first = transforms();
  visualizer.update({ values: { ...loudValues(), angle: 5.3, flame: 0.2 }, time: 7 });
  assert.notDeepEqual(transforms(), first);
  visualizer.update({ values: loudValues(), time: 3 });
  assert.deepEqual(transforms(), first);
  visualizer.dispose();
});

test('reduced motion keeps a fixed reference pose while values and features change', () => {
  const { visualizer, transforms, features } = setup();
  visualizer.update({ values: silenceValues(), time: 1, reducedMotion: true });
  const still = transforms();
  Object.assign(features, { rms: 1, bass: 1, mid: 1, high: 1 });
  visualizer.update({ values: loudValues(), time: 40, reducedMotion: true });
  assert.deepEqual(transforms(), still);
  visualizer.dispose();
});

test('procedural kinematics: piston 1 is at top dead centre when the cycle angle is 0', () => {
  const { visualizer, worldY, root } = setup();
  assert.equal(root.userData.source, 'procedural');
  const heightAt = (angle, name = 'Piston 1') => { visualizer.update({ values: { ...silenceValues(), angle }, time: 0 }); return worldY(name); };
  const top = heightAt(0);
  assert.ok(Math.abs(top - (LAYOUT.crankRadius + LAYOUT.rodLength)) < 1e-4, `TDC ${top}`);
  for (let step = 1; step < 72; step++) assert.ok(heightAt(step * Math.PI / 36) <= top + 1e-4);
  // Cylinders 2 and 3 are half a turn apart: bottom dead centre at angle 0, top at π.
  assert.ok(Math.abs(heightAt(0, 'Piston 2') - (LAYOUT.rodLength - LAYOUT.crankRadius)) < 1e-4);
  assert.ok(Math.abs(heightAt(Math.PI, 'Piston 3') - top) < 1e-4);
  // The second turn of the 720° cycle repeats the first: no accumulated rotation.
  assert.ok(Math.abs(heightAt(2 * Math.PI + 0.7) - heightAt(0.7)) < 1e-6);
  assert.equal(pistonPinY(0), LAYOUT.crankRadius + LAYOUT.rodLength);
  visualizer.dispose();
});

test('silence shows no combustion, no flame and no sparks', () => {
  const { visualizer, root } = setup({}, { rms: 0, bass: 0, mid: 0, high: 0 });
  visualizer.update({ values: loudValues(), time: 2 });
  assert.ok(root.getObjectByName('Combustion 2').visible);
  assert.ok(root.getObjectByName('Sparks').geometry.drawRange.count > 0);
  visualizer.update({ values: silenceValues(), time: 2 });
  for (let i = 1; i <= 4; i++) {
    const flash = root.getObjectByName(`Combustion ${i}`);
    assert.equal(flash.material.opacity, 0);
    assert.equal(flash.visible, false);
  }
  assert.equal(root.getObjectByName('Exhaust flame').visible, false);
  assert.equal(root.getObjectByName('Sparks').geometry.drawRange.count, 0);
  assert.equal(root.getObjectByName('Sparks').visible, false);
  assert.equal(root.getObjectByName('Combustion light').intensity, 0);
  visualizer.dispose();
});

test('sparks are repeatable: same time and level give the same buffer', () => {
  const { visualizer, root } = setup();
  const buffer = () => [...root.getObjectByName('Sparks').geometry.attributes.position.array];
  visualizer.update({ values: loudValues(), time: 4.25 });
  const first = buffer();
  visualizer.update({ values: loudValues(), time: 9 });
  assert.notDeepEqual(buffer(), first);
  visualizer.update({ values: loudValues(), time: 4.25 });
  assert.deepEqual(buffer(), first);
  visualizer.dispose();
});

test('the cut slider moves one shared clipping plane on the exterior only', () => {
  const { visualizer, root } = setup();
  const plane = root.getObjectByName('Block').material.clippingPlanes[0];
  assert.equal(root.getObjectByName('Cylinder head').material.clippingPlanes[0], plane);
  visualizer.update({ values: { ...silenceValues(), cut: 0 }, time: 0 });
  assert.equal(plane.constant, LAYOUT.cutClosedZ);
  visualizer.update({ values: { ...silenceValues(), cut: 1 }, time: 0 });
  assert.equal(plane.constant, LAYOUT.cutOpenZ);
  root.getObjectByName('Interior').traverse((object) => {
    if (object.material) assert.equal(object.material.clippingPlanes, null, `${object.name} must not be clipped`);
  });
  visualizer.dispose();
});

/** A fake GLB with the node names of the real export (damaged accents included). */
function fakeModel({ withTexture = false } = {}) {
  const scene = new THREE.Group();
  const texture = new THREE.Texture();
  const material = new THREE.MeshStandardMaterial({ name: 'AluminioPulido', map: withTexture ? texture : null });
  const part = (name, x, y) => {
    const node = new THREE.Group();
    node.name = name;
    node.position.set(x, y, 0);
    node.add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), material));
    scene.add(node);
    return node;
  };
  [4, 17, 24, 31].forEach((suffix, i) => part(`Pist��n_${i + 1}_${suffix}`, i * 2, 4));
  [1, 14, 21, 28].forEach((suffix, i) => part(`Biela_${i + 1}_${suffix}`, i * 2, 2));
  part('Cig��e��al_7', 3, 0);
  return { model: { scene, animations: [] }, texture, material };
}

test('fake GLB: PARTS maps the damaged names and the pistons move with our kinematics', () => {
  const { model } = fakeModel();
  assert.ok(mapParts(model.scene));
  const { visualizer, root, worldY } = setup({ model });
  assert.equal(root.userData.source, 'glb');
  visualizer.update({ values: { ...silenceValues(), angle: 0 }, time: 0 });
  const top = worldY('Piston 1');
  visualizer.update({ values: { ...silenceValues(), angle: Math.PI }, time: 0 });
  assert.ok(top - worldY('Piston 1') > 0.5, 'piston 1 travels down half a turn later');
  assert.ok(Math.abs(worldY('Piston 2') - top) < 1e-4, 'piston 2 reaches the top half a turn later');
  visualizer.dispose();
});

test('an incomplete GLB falls back to the procedural engine', () => {
  const { model } = fakeModel();
  model.scene.remove(model.scene.children.find((c) => c.name.startsWith('Biela_4')));
  const { visualizer, root } = setup({ model });
  assert.equal(root.userData.source, 'procedural');
  visualizer.dispose();
});

test('real GLB: the paused AnimationMixer follows the crank angle', async () => {
  const bytes = await readFile(new URL('../public/models/engine.glb', import.meta.url));
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  const { visualizer, root, worldY } = setup({ model: gltf });
  assert.equal(root.userData.source, 'glb');
  const at = (angle, name) => { visualizer.update({ values: { ...silenceValues(), angle }, time: 0 }); return worldY(name); };
  const top1 = at(0, 'Piston 1');
  assert.ok(top1 - at(Math.PI, 'Piston 1') > 0.7, 'stroke ≈ 0.81 world units');
  assert.ok(Math.abs(at(Math.PI, 'Piston 3') - top1) < 0.01, 'piston 3 at the top half a turn later');
  assert.ok(Math.abs(at(4 * Math.PI - 0.5, 'Piston 4') - at(2 * Math.PI - 0.5, 'Piston 4')) < 1e-4, 'second turn repeats the first');
  visualizer.dispose();
});

test('dispose releases every geometry, material and texture exactly once and is idempotent', () => {
  const { model, texture } = fakeModel({ withTexture: true });
  const { scene, visualizer, root } = setup({ model });
  visualizer.update({ values: loudValues(), time: 1 });
  const resources = new Set([texture]);
  root.traverse((object) => {
    if (object.geometry) resources.add(object.geometry);
    if (object.material) [].concat(object.material).forEach((m) => resources.add(m));
  });
  model.scene.traverse((object) => { if (object.material) resources.add(object.material); });
  const counts = new Map([...resources].map((resource) => [resource, 0]));
  for (const resource of resources) resource.addEventListener('dispose', () => counts.set(resource, counts.get(resource) + 1));
  visualizer.dispose();
  visualizer.dispose();
  visualizer.update({ values: loudValues(), time: 2 }); // ignored after dispose
  assert.equal(scene.children.length, 0);
  assert.equal(root.children.length, 0);
  const missed = [...counts].filter(([, count]) => count !== 1).map(([r, count]) => `${r.type ?? r.constructor.name}:${count}`);
  assert.deepEqual(missed, []);
});

test('colour of the song: silence is neutral, bands pull towards their hues, same levels give the same colours', async () => {
  const { musicColor, BAND_HUES } = await import('../src/visualizers/engine-cutaway.js');
  assert.equal(musicColor({ rms: 0, bass: 0, mid: 0, high: 0 }).saturation, 0);
  assert.equal(musicColor({ bass: NaN, mid: -1, high: Infinity }).saturation >= 0, true);
  for (const band of ['bass', 'mid', 'high']) {
    const { hue, saturation } = musicColor({ [band]: 1 });
    assert.ok(Math.abs(hue - BAND_HUES[band]) < 1e-9, `${band} hue`);
    assert.ok(saturation > 0.9);
  }
  assert.ok(musicColor({ bass: 0.2 }).saturation < musicColor({ bass: 0.8 }).saturation, 'more energy, more colour');
  const features = { rms: 0.5, bass: 0.9, mid: 0.1, high: 0.1 };
  const { visualizer, root } = setup({}, features);
  const colours = () => ['Rim light', 'Ambient light'].map((n) => root.getObjectByName(n).color.getHex())
    .concat(root.getObjectByName('Rocker cover').material.color.getHex(), root.getObjectByName('Combustion 1').material.color.getHex());
  visualizer.update({ values: loudValues(), time: 1 });
  const warm = colours();
  Object.assign(features, { bass: 0.05, mid: 0.1, high: 0.9 });
  visualizer.update({ values: loudValues(), time: 1 });
  assert.notDeepEqual(colours(), warm, 'highs change the colours');
  Object.assign(features, { bass: 0.9, mid: 0.1, high: 0.1 });
  visualizer.update({ values: loudValues(), time: 1 });
  assert.deepEqual(colours(), warm, 'same levels, same colours');
  visualizer.dispose();
});
