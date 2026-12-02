import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createVisualizer } from '../src/visualizers/tidal-orrery.js';

test('module replays transforms, honors reduced motion and releases each shared resource once', () => {
  const scene = new THREE.Scene();
  const features = { rms: 0.8, bass: 0.5, high: 0.9 };
  const visualizer = createVisualizer({ scene, THREE, features, options: {} });
  const root = scene.children[0];
  const moonOrbit = root.getObjectByName('Moon orbit');
  assert.ok(moonOrbit);
  assert.equal(moonOrbit.parent.name, 'Orbital wire B');
  const transforms = () => {
    root.updateMatrixWorld(true);
    const result = [];
    root.traverse((object) => result.push([...object.matrixWorld.elements]));
    return result;
  };
  const update = (time, reducedMotion = false) => visualizer.update({ values: { aperture: 1, coreScale: 1.1, radiance: 0.9, assemblyTwist: 0.4 }, time, reducedMotion });
  update(10);
  const first = transforms();
  update(90);
  assert.notDeepEqual(transforms(), first);
  update(10);
  assert.deepEqual(transforms(), first);
  update(10, true);
  const still = transforms();
  Object.assign(features, { rms: 1, bass: 1, high: 1 });
  update(100, true);
  assert.deepEqual(transforms(), still);
  visualizer.resize({ width: 390, height: 500, pixelRatio: 1.5 });
  assert.equal(root.userData.viewport.width, 390);
  const resources = new Set();
  root.traverse((object) => { if (object.geometry) resources.add(object.geometry); if (object.material) resources.add(object.material); });
  const counts = new Map([...resources].map((resource) => [resource, 0]));
  for (const resource of resources) resource.addEventListener('dispose', () => counts.set(resource, counts.get(resource) + 1));
  visualizer.dispose();
  visualizer.dispose();
  assert.equal(scene.children.length, 0);
  assert.ok([...counts.values()].every((count) => count === 1));
});

test('module keeps a quiet authored orbit while audio is paused', () => {
  const scene = new THREE.Scene();
  const features = { rms: 0, bass: 0, high: 0 };
  const visualizer = createVisualizer({ scene, THREE, features, options: {} });
  const root = scene.children[0];
  const assembly = root.children.find((child) => child.type === 'Group' && child.position.y === 0.3);
  visualizer.update({ values: { aperture: 0.12, coreScale: 0.72, radiance: 0.15, assemblyTwist: 0 }, time: 0, motionTime: 0, reducedMotion: false });
  const first = assembly.rotation.y;
  visualizer.update({ values: { aperture: 0.12, coreScale: 0.72, radiance: 0.15, assemblyTwist: 0 }, time: 0, motionTime: 8, reducedMotion: false });
  assert.notEqual(assembly.rotation.y, first);
  visualizer.update({ values: { aperture: 0.12, coreScale: 0.72, radiance: 0.15, assemblyTwist: 0 }, time: 0, motionTime: 16, reducedMotion: true });
  assert.equal(assembly.rotation.y, 0);
  visualizer.dispose();
});

test('orbital wires clear the plinth and the amber core keeps visible facet edges', () => {
  const scene = new THREE.Scene();
  const features = { rms: 0, bass: 0, high: 0 };
  const visualizer = createVisualizer({ scene, THREE, features, options: {} });
  const root = scene.children[0];
  const core = root.getObjectByName('Amber core');
  assert.ok(core);
  assert.ok(core.children.some((child) => child.isLineSegments));
  assert.equal(core.material.flatShading, true);
  const ringB = root.getObjectByName('Orbital wire B');
  const gimbals = ringB.parent;
  const orbitRadius = ringB.geometry.parameters.radius;
  const lowestArc = gimbals.position.y - orbitRadius * ringB.scale.x;
  assert.ok(lowestArc > -1.2, `lowest orbit arc ${lowestArc} must stay above plinth rim`);
  visualizer.dispose();
});

test('tidal resonance couples track time with authored motionTime on the rim', () => {
  const scene = new THREE.Scene();
  const features = { rms: 0.6, bass: 0, mid: 0.5, high: 0 };
  const visualizer = createVisualizer({ scene, THREE, features, options: {} });
  const rim = scene.getObjectByName('Tidal resonance rim');
  assert.ok(rim);
  const values = { aperture: 0.12, coreScale: 0.72, radiance: 0.15, assemblyTwist: 0 };
  visualizer.update({ values, time: 0, motionTime: 0, reducedMotion: false });
  const resting = rim.scale.x;
  visualizer.update({ values, time: 4, motionTime: 1, reducedMotion: false });
  assert.notEqual(rim.scale.x, resting);
  visualizer.update({ values, time: 4, motionTime: 1, reducedMotion: true });
  assert.equal(rim.scale.x, 1);
  visualizer.dispose();
});
