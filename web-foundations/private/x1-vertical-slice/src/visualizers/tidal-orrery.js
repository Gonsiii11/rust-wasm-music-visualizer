// The host supplies measured features and Rust-mapped values. No audio or DOM here.
export function createVisualizer({ scene, THREE, features, options = {} }) {
  const root = new THREE.Group();
  root.name = 'Tidal Orrery';
  scene.add(root);
  const metal = new THREE.MeshStandardMaterial({ color: '#d3ddd4', metalness: 0.65, roughness: 0.32 });
  const dark = new THREE.MeshStandardMaterial({ color: '#243b36', metalness: 0.6, roughness: 0.4 });
  const brass = new THREE.MeshStandardMaterial({ color: '#d7a363', metalness: 0.6, roughness: 0.3 });
  // Centre volume: saturated graphite-yellow metal; flat facets keep the Platonic mesh readable.
  const luminous = new THREE.MeshStandardMaterial({
    color: '#6e5f28', emissive: '#2a2410', emissiveIntensity: 0.08,
    metalness: 0.9, roughness: 0.24, flatShading: true,
  });
  const edgeMaterial = new THREE.LineBasicMaterial({ color: '#8fe9b7', transparent: true, opacity: 0.55 });
  const coreEdgeMaterial = new THREE.LineBasicMaterial({ color: '#a8944a', transparent: true, opacity: 0.88 });
  const addMesh = (geometry, material, parent = root) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  const plinth = addMesh(new THREE.CylinderGeometry(1.55, 1.7, 0.18, 64), dark);
  plinth.position.y = -1.42;
  const foot = addMesh(new THREE.CylinderGeometry(1.25, 1.45, 0.18, 64), dark);
  foot.position.y = -1.58;
  const rim = addMesh(new THREE.TorusGeometry(1.53, 0.018, 8, 96), brass);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = -1.32;
  const axle = addMesh(new THREE.CylinderGeometry(0.045, 0.07, 1.5, 12), brass);
  axle.position.y = -0.65;

  const assembly = new THREE.Group();
  assembly.position.y = 0.3;
  assembly.rotation.z = 0.16;
  root.add(assembly);
  // Platonic icosahedron: Designed geometry for the listening sculpture, not a claim that
  // the audio is a vibrating Platonic solid. Correspondence stays in the Rust mappings.
  // detail=0 keeps hard faces; EdgesGeometry draws the mesh so the volume reads as faceted amber.
  const coreGeometry = new THREE.IcosahedronGeometry(0.66, 0);
  const core = addMesh(coreGeometry, luminous, assembly);
  core.name = 'Amber core';
  core.add(new THREE.LineSegments(new THREE.EdgesGeometry(coreGeometry), coreEdgeMaterial));
  const cageMaterial = new THREE.MeshStandardMaterial({ color: '#d7a363', wireframe: true, metalness: 0.45, roughness: 0.4 });
  const cage = addMesh(new THREE.IcosahedronGeometry(0.8, 0), cageMaterial, assembly);
  const innerRing = addMesh(new THREE.TorusGeometry(0.98, 0.035, 8, 64), brass, assembly);
  innerRing.rotation.x = Math.PI / 2;
  innerRing.position.y = -0.5;

  const vaneShape = new THREE.Shape();
  vaneShape.moveTo(-0.09, 0);
  vaneShape.lineTo(0.22, 0.08);
  vaneShape.lineTo(0.34, 0.84);
  vaneShape.lineTo(0.14, 1.25);
  vaneShape.lineTo(-0.15, 1.05);
  vaneShape.closePath();
  const vaneGeometry = new THREE.ExtrudeGeometry(vaneShape, { depth: 0.045, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 1, steps: 1 });
  const vaneEdges = new THREE.EdgesGeometry(vaneGeometry, 35);
  const hingeGeometry = new THREE.SphereGeometry(0.07, 12, 8);
  const hinges = [];
  for (let i = 0; i < 12; i++) {
    const spoke = new THREE.Group();
    spoke.rotation.y = i * Math.PI * 2 / 12;
    assembly.add(spoke);
    const hinge = new THREE.Group();
    hinge.position.set(0.98, -0.5, 0);
    spoke.add(hinge);
    addMesh(vaneGeometry, i % 3 === 0 ? brass : metal, hinge);
    hinge.add(new THREE.LineSegments(vaneEdges, edgeMaterial));
    addMesh(hingeGeometry, brass, hinge);
    hinges.push(hinge);
  }

  const gimbals = new THREE.Group();
  // Orbit radius + tilt chosen so the lowest wire/moon arc stays above the plinth rim (~-1.32).
  const orbitRadius = 2.0;
  gimbals.position.y = 1.35;
  root.add(gimbals);
  const ringGeometry = new THREE.TorusGeometry(orbitRadius, 0.023, 8, 128);
  const ringA = addMesh(ringGeometry, brass, gimbals);
  ringA.name = 'Orbital wire A';
  ringA.rotation.set(0.4, 0.22, 0);
  const ringB = addMesh(ringGeometry, dark, gimbals);
  ringB.name = 'Orbital wire B';
  ringB.rotation.set(-0.3, 1.0, 0.12);
  ringB.scale.setScalar(1.05);
  // Mint marker keeps the green orbit accent; separate from the amber core material.
  const orbitMarkerMaterial = new THREE.MeshStandardMaterial({
    color: '#8fe9b7', emissive: '#8fe9b7', emissiveIntensity: 0.35, metalness: 0.25, roughness: 0.35,
  });
  const marker = addMesh(new THREE.SphereGeometry(0.09, 16, 12), orbitMarkerMaterial, ringA);
  marker.position.x = orbitRadius;
  const moonOrbit = new THREE.Group();
  moonOrbit.name = 'Moon orbit';
  // The moon belongs to the previously empty wire, never to the free stage.
  ringB.add(moonOrbit);
  const moon = addMesh(new THREE.SphereGeometry(0.16, 24, 16), new THREE.MeshStandardMaterial({ color: '#b7c8ff', emissive: '#344a88', emissiveIntensity: 0.35, metalness: 0.2, roughness: 0.55 }), moonOrbit);
  moon.position.set(orbitRadius, 0, 0);

  const floor = addMesh(new THREE.CircleGeometry(12, 96), new THREE.MeshStandardMaterial({ color: '#0e1918', roughness: 0.9 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -1.69;
  floor.castShadow = false;
  root.add(new THREE.HemisphereLight('#e4fff1', '#182729', 2));
  const key = new THREE.DirectionalLight('#fff1d6', 4);
  key.position.set(3, 6, 4);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.left = key.shadow.camera.bottom = -4;
  key.shadow.camera.right = key.shadow.camera.top = 4;
  key.shadow.normalBias = 0.025;
  root.add(key);
  const fill = new THREE.DirectionalLight('#8fe9b7', 2);
  fill.position.set(-4, 2, -3);
  root.add(fill);

  // Plinth rim carries tidal resonance: interference of authored motion vs track clocks.
  rim.name = 'Tidal resonance rim';

  let disposed = false;
  return {
    update({ values, time, motionTime = time, reducedMotion }) {
      if (disposed) return;
      const still = reducedMotion || options.reducedMotion;
      // Media time shapes the audio relationship; motionTime keeps the sculpture alive when paused.
      const phase = motionTime * 0.35;
      const audioPhase = time * 0.18;
      // Designed tidal resonance: beat between track clock and authored clock — not sample sync,
      // not AudioContext presentation. Pause freezes the track term; idle orbit still breathes.
      const resonance = still ? 0 : Math.sin(audioPhase - phase * 0.51);
      const tide = Math.abs(resonance); // 0..1 strength for motion + palette
      // Palette anchors: graphite-yellow metal (core), mint #8fe9b7 (orbit), coral #ffb099, moon #b7c8ff.
      // Resonance pulls brass→coral and accents→purple; core stays dark metallic yellow.
      const hueAmber = 0.12;
      const hueCoral = 0.035;
      const huePurple = 0.78;
      const hueMagenta = 0.92;
      const opening = still ? 0.32 : values.aperture;
      hinges.forEach((hinge) => { hinge.rotation.z = -opening; });
      const idleBreath = still ? 1 : 1 + Math.sin(phase * 0.7) * 0.025;
      core.scale.setScalar((still ? 0.82 : values.coreScale) * idleBreath);
      cage.scale.setScalar(still ? 1 : 0.96 + features.bass * 0.12 + tide * 0.08);
      cage.rotation.y = still ? 0 : resonance * 0.55 * (0.35 + features.mid);
      // Designed mid → assemblyTwist (radians) from Rust; display clock only samples it.
      const twist = still ? 0 : (values.assemblyTwist ?? 0);
      assembly.rotation.y = still ? 0 : phase + Math.sin(audioPhase) * twist;
      core.rotation.set(0.2, still ? 0 : Math.sin(audioPhase * 0.7) * features.bass, 0.1);
      gimbals.rotation.y = still ? 0 : -phase * 0.42 + Math.sin(audioPhase * 0.4) * features.rms * 0.22 + resonance * 0.12;
      marker.scale.setScalar(still ? 1 : 1 + (features.beatPulse || 0) * 1.8 + tide * 0.35);
      const pulse = features.beatPulse || 0;
      brass.color.setHSL(
        hueCoral + features.high * 0.04 - features.bass * 0.02 + tide * 0.02,
        0.82 + tide * 0.12,
        0.40 + features.bass * 0.18 + tide * 0.12,
      );
      metal.color.setHSL(
        0.52 - (features.mid || 0) * 0.28 + tide * (huePurple - 0.52),
        0.40 + (features.mid || 0) * 0.4 + tide * 0.25,
        0.50 + features.mid * 0.18 + tide * 0.08,
      );
      cageMaterial.color.setHSL(
        huePurple + features.high * 0.08 - tide * 0.06,
        0.65 + tide * 0.25,
        0.36 + features.high * 0.25 + tide * 0.14,
      );
      luminous.color.setHSL(
        hueAmber + features.high * 0.02 - features.bass * 0.015 + tide * 0.02,
        0.62 + tide * 0.12,
        0.26 + features.bass * 0.06 + pulse * 0.04 + tide * 0.05,
      );
      luminous.emissive.setHSL(
        hueAmber + pulse * 0.02 + tide * 0.03,
        0.55 + tide * 0.08,
        0.12 + tide * 0.06 + pulse * 0.04,
      );
      coreEdgeMaterial.color.setHSL(hueAmber + 0.01, 0.48 + tide * 0.1, 0.42 + tide * 0.08);
      orbitMarkerMaterial.color.setHSL(0.38 + pulse * 0.05, 0.85, 0.62 + tide * 0.1);
      orbitMarkerMaterial.emissive.setHSL(0.38, 0.9, 0.45 + pulse * 0.2);
      moonOrbit.rotation.z = still ? 0 : phase * 0.8 + (features.bpm || 0) * 0.0008 + resonance * 0.25;
      moon.material.color.setHSL(
        huePurple - features.high * 0.2 + pulse * 0.06 + tide * 0.08,
        0.85 + tide * 0.1,
        0.55 + features.mid * 0.18 + tide * 0.12,
      );
      moon.material.emissiveIntensity = 0.35 + features.high * 0.9 + pulse * 1.1 + tide * 0.55;
      // Reduced motion keeps shape fixed; slowly smoothed lighting still explains audio.
      luminous.emissiveIntensity = 0.06 + values.radiance * 0.22 + (still ? 0 : tide * 0.12);
      edgeMaterial.opacity = 0.28 + features.high * 0.55 + tide * 0.35;
      edgeMaterial.color.setHSL(
        hueMagenta * 0.55 + huePurple * 0.45 + features.high * 0.1 + pulse * 0.05,
        0.9 + tide * 0.08,
        0.55 + pulse * 0.12 + tide * 0.2,
      );
      // Rim breathes with |resonance| × energy — two clocks made spatial, not DAC-locked.
      const rimPulse = still ? 1 : 1 + tide * (0.12 + features.rms * 0.14);
      rim.scale.set(rimPulse, rimPulse, rimPulse);
      innerRing.rotation.z = still ? 0 : resonance * 1.1;
      brass.emissive.setHSL(hueCoral, 0.75, 0.08 + tide * 0.28);
      brass.emissiveIntensity = still ? 0 : tide * 0.85;
    },
    resize({ width, height, pixelRatio }) {
      // Layout belongs to the host camera. A student shader could update resolution here.
      root.userData.viewport = { width, height, pixelRatio };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      scene.remove(root);
      const geometries = new Set();
      const materials = new Set();
      root.traverse((object) => {
        if (object.geometry) geometries.add(object.geometry);
        if (object.material) (Array.isArray(object.material) ? object.material : [object.material]).forEach((m) => materials.add(m));
        object.shadow?.map?.dispose();
      });
      geometries.forEach((geometry) => geometry.dispose());
      materials.forEach((material) => material.dispose());
      root.clear();
    },
  };
}
