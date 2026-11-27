// Engine Cutaway: an inline-four engine opened by a clipping plane. The host supplies
// smoothed features and Rust-mapped values; this module owns only its own subtree.
// World units: cylinder spacing 1, crank axis on y = 0, cylinders along x, pistons along y.

/** Designed layout, matched to the GLB rig (2.25 model units per cylinder → 1 world unit). */
export const LAYOUT = Object.freeze({
  cylinderX: Object.freeze([-1.5, -0.5, 0.5, 1.5]),
  /** Crank-pin phase per cylinder: pins at 0°, 180°, 180°, 0° (cylinders 1–4). */
  pinPhase: Object.freeze([0, Math.PI, Math.PI, 0]),
  crankRadius: 0.407,
  rodLength: 1.489,
  pistonRadius: 0.44,
  pistonHeight: 0.444,
  /** Distance from the piston pin to the crown. */
  crownAbovePin: 0.214,
  boreRadius: 0.46,
  deckY: 2.25,
  chamberY: 2.36,
  sparkTipY: 2.44,
  floorY: -1.05,
  /** Clipping plane z when the cut is 0 % (closed) and 100 % (centre of the bores). */
  cutClosedZ: 0.95,
  cutOpenZ: 0,
  /** Reduced motion pose: 60° after top dead centre of cylinder 1. */
  referenceAngle: Math.PI / 3,
});

/** GLB node names arrive with damaged accents (Pist��n), so match by pattern. */
export const PARTS = Object.freeze([
  { role: 'piston', pattern: /^Pist.*n_([1-4])_\d+$/ },
  { role: 'rod', pattern: /^Biela_([1-4])_\d+$/ },
  { role: 'crank', pattern: /^Cig.*al_\d+$/ },
]);

const TAU = Math.PI * 2;
const wrap = (angle) => ((angle % TAU) + TAU) % TAU;
const unit = (value) => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0);

/** Slider-crank: piston-pin height above the crank axis for crank angle theta. */
export function pistonPinY(theta, r = LAYOUT.crankRadius, rodLength = LAYOUT.rodLength) {
  const side = r * Math.sin(theta);
  return r * Math.cos(theta) + Math.sqrt(rodLength * rodLength - side * side);
}

/** Repeatable pseudo-random number in [0, 1) from an index: no Math.random, no state. */
export function hash(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/** Blackbody-like ramp for exhaust heat: black → dull red → orange → pale yellow. */
const HEAT_STOPS = [[0, 0x000000], [0.3, 0x2a0400], [0.55, 0x7a1400], [0.8, 0xd04a00], [1, 0xffb060]];

/** Designed hue of each band (0–1 turn): bass red-orange, mids cyan, highs violet. */
export const BAND_HUES = Object.freeze({ bass: 0.03, mid: 0.52, high: 0.75 });

/**
 * Colour of the song (Designed): circular mean of the band hues weighted by their levels.
 * Saturation follows total energy; silence gives saturation 0 (neutral). Pure function.
 */
export function musicColor(features = {}) {
  let x = 0, y = 0, total = 0;
  for (const [band, hue] of Object.entries(BAND_HUES)) {
    const level = unit(features[band]);
    x += Math.cos(hue * TAU) * level;
    y += Math.sin(hue * TAU) * level;
    total += level;
  }
  if (total < 1e-4) return { hue: 0.6, saturation: 0 };
  const hue = ((Math.atan2(y, x) / TAU) % 1 + 1) % 1;
  // Agreement between bands (vector length / total) keeps a muddy mix less saturated.
  const agreement = Math.hypot(x, y) / total;
  return { hue, saturation: Math.min(1, total * 1.2) * (0.35 + 0.65 * agreement) };
}

/** Find the GLB parts listed in PARTS. Returns null unless all nine are present. */
export function mapParts(root) {
  const found = { pistons: [], rods: [], crank: null };
  root.traverse((object) => {
    for (const { role, pattern } of PARTS) {
      const match = pattern.exec(object.name);
      if (!match) continue;
      if (role === 'crank') found.crank ??= object;
      else found[`${role}s`][Number(match[1]) - 1] ??= object;
    }
  });
  const complete = found.crank && [0, 1, 2, 3].every((i) => found.pistons[i] && found.rods[i]);
  return complete ? found : null;
}

export function createVisualizer({ scene, THREE, features, options = {} }) {
  const root = new THREE.Group();
  root.name = 'Engine Cutaway';
  scene.add(root);
  const cutPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), LAYOUT.cutClosedZ);
  const replacedMaterials = new Set();

  // --- Materials (art direction) -------------------------------------------------------
  const clipped = { clippingPlanes: [cutPlane], clipShadows: true };
  const aluminium = new THREE.MeshStandardMaterial({ color: '#a7acb1', metalness: 0.85, roughness: 0.42, ...clipped });
  const castIron = new THREE.MeshStandardMaterial({ color: '#5d6166', metalness: 0.7, roughness: 0.6, ...clipped });
  const paint = new THREE.MeshPhysicalMaterial({ color: '#8c1c1c', metalness: 0.25, roughness: 0.38, clearcoat: 1, clearcoatRoughness: 0.12, ...clipped });
  const ceramic = new THREE.MeshStandardMaterial({ color: '#eae6dc', metalness: 0, roughness: 0.3, ...clipped });
  const rubber = new THREE.MeshStandardMaterial({ color: '#151515', metalness: 0, roughness: 0.8, ...clipped });
  // Cut faces read as freshly machined metal: the inside of a clipped wall shows its back faces.
  const section = new THREE.MeshBasicMaterial({ color: '#c69a62', side: THREE.BackSide, clippingPlanes: [cutPlane] });
  const steel = new THREE.MeshStandardMaterial({ color: '#c9cdd2', metalness: 1, roughness: 0.24 });
  const pistonMetal = new THREE.MeshStandardMaterial({ color: '#dadcdf', metalness: 0.8, roughness: 0.3 });
  const manifoldMetal = new THREE.MeshStandardMaterial({ color: '#3b3533', metalness: 0.8, roughness: 0.45, emissive: '#000000' });
  // The floor is a pool of light that fades to transparent, so the host's backdrop shows beyond it.
  const floorMaterial = new THREE.MeshLambertMaterial({ color: '#15191c', vertexColors: true, transparent: true, depthWrite: false });
  const glow = (color) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });

  const addMesh = (geometry, material, parent = root, name) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if (name) mesh.name = name;
    parent.add(mesh);
    return mesh;
  };
  /** Exterior part: clipped by the cut plane, with a section cap drawn from its back faces. */
  const addCut = (geometry, material, name) => {
    const mesh = addMesh(geometry, material, root, name);
    const cap = new THREE.Mesh(geometry, section);
    cap.name = `${name} section`;
    mesh.add(cap);
    return mesh;
  };
  /** Profile in the XZ plane (x, z) with optional holes, extruded upward from y0 to y1. */
  const extrudeUp = (width, depth, holes, y0, y1) => {
    const shape = new THREE.Shape();
    shape.moveTo(-width / 2, -depth / 2);
    shape.lineTo(width / 2, -depth / 2);
    shape.lineTo(width / 2, depth / 2);
    shape.lineTo(-width / 2, depth / 2);
    shape.closePath();
    for (const hole of holes) shape.holes.push(hole);
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: y1 - y0, bevelEnabled: false, curveSegments: 40 });
    geometry.rotateX(-Math.PI / 2);
    geometry.translate(0, y0, 0);
    return geometry;
  };
  const circle = (x, radius) => new THREE.Path().absarc(x, 0, radius, 0, TAU, true);
  const rectangle = (width, depth) => {
    const path = new THREE.Path();
    path.moveTo(-width / 2, -depth / 2);
    path.lineTo(-width / 2, depth / 2);
    path.lineTo(width / 2, depth / 2);
    path.lineTo(width / 2, -depth / 2);
    path.closePath();
    return path;
  };

  // --- Exterior: block, crankcase, head, rocker cover, spark plugs ----------------------
  addCut(extrudeUp(4.2, 1.5, LAYOUT.cylinderX.map((x) => circle(x, LAYOUT.boreRadius)), 0.75, LAYOUT.deckY), aluminium, 'Block');
  addCut(extrudeUp(4.2, 1.7, [rectangle(3.9, 1.44)], -0.95, 0.75), castIron, 'Crankcase');
  const pan = addCut(new THREE.BoxGeometry(4.2, 0.1, 1.7), castIron, 'Oil pan');
  pan.position.y = -1;
  addCut(extrudeUp(4.2, 1.5, LAYOUT.cylinderX.map((x) => circle(x, 0.42)), LAYOUT.deckY, 2.6), aluminium, 'Cylinder head');
  const headTop = addCut(new THREE.BoxGeometry(4.2, 0.15, 1.5), aluminium, 'Head deck');
  headTop.position.y = 2.675;
  const cover = addCut(new THREE.CapsuleGeometry(0.14, 3.72, 6, 24), paint, 'Rocker cover');
  cover.rotation.z = Math.PI / 2;
  cover.scale.set(1, 1, 4.2);
  cover.position.y = 2.84;
  const plugBody = new THREE.CylinderGeometry(0.055, 0.055, 0.62, 16);
  const plugBoot = new THREE.CylinderGeometry(0.085, 0.085, 0.24, 16);
  const sparkTips = LAYOUT.cylinderX.map((x, i) => {
    const body = addCut(plugBody, ceramic, `Spark plug ${i + 1}`);
    body.position.set(x, LAYOUT.sparkTipY + 0.31, 0);
    const boot = addCut(plugBoot, rubber, `Plug boot ${i + 1}`);
    boot.position.set(x, LAYOUT.sparkTipY + 0.72, 0);
    return new THREE.Vector3(x, LAYOUT.sparkTipY, 0);
  });

  // --- Exhaust manifold and outlet ------------------------------------------------------
  const exhaust = new THREE.Group();
  exhaust.name = 'Exhaust';
  root.add(exhaust);
  const collectorY = 1.55, collectorZ = -1.3, outletX = 2.95;
  LAYOUT.cylinderX.forEach((x) => {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(x, 2.42, -0.7), new THREE.Vector3(x, 2.4, -1.05),
      new THREE.Vector3(x + 0.12, 2.0, -1.28), new THREE.Vector3(x + 0.32, collectorY, collectorZ),
    ]);
    addMesh(new THREE.TubeGeometry(curve, 24, 0.1, 14), manifoldMetal, exhaust);
  });
  const collector = addMesh(new THREE.CylinderGeometry(0.15, 0.15, outletX + 1.3, 20), manifoldMetal, exhaust);
  collector.rotation.z = Math.PI / 2;
  collector.position.set((outletX - 1.3) / 2, collectorY, collectorZ);
  const flameGroup = new THREE.Group();
  flameGroup.name = 'Exhaust flame';
  flameGroup.position.set(outletX, collectorY, collectorZ);
  flameGroup.rotation.z = -Math.PI / 2; // cone axis (+y) now points along +x
  exhaust.add(flameGroup);
  const flameOuterMaterial = glow('#ff6a1f');
  const flameInnerMaterial = glow('#ffe08a');
  const flameOuter = new THREE.Mesh(new THREE.ConeGeometry(0.14, 1, 20, 1, true), flameOuterMaterial);
  const flameInner = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.7, 16, 1, true), flameInnerMaterial);
  for (const cone of [flameOuter, flameInner]) { cone.geometry.translate(0, 0.5, 0); flameGroup.add(cone); }

  // --- Interior: crankshaft, rods and pistons (GLB rig or procedural) --------------------
  const interior = new THREE.Group();
  interior.name = 'Interior';
  root.add(interior);
  const rig = buildRig();

  function buildProcedural() {
    const crank = new THREE.Group();
    crank.name = 'Crankshaft';
    interior.add(crank);
    const journal = addMesh(new THREE.CylinderGeometry(0.11, 0.11, 4.1, 20), steel, crank);
    journal.rotation.z = Math.PI / 2;
    const web = new THREE.BoxGeometry(0.09, LAYOUT.crankRadius + 0.32, 0.34);
    const pin = new THREE.CylinderGeometry(0.1, 0.1, 0.36, 18);
    const counterweight = new THREE.CylinderGeometry(0.42, 0.42, 0.09, 28, 1, false, Math.PI * 0.75, Math.PI / 2);
    LAYOUT.cylinderX.forEach((x, i) => {
      const throwGroup = new THREE.Group();
      throwGroup.rotation.x = LAYOUT.pinPhase[i];
      throwGroup.position.x = x;
      crank.add(throwGroup);
      for (const side of [-0.17, 0.17]) {
        const w = addMesh(web, steel, throwGroup);
        w.position.set(side, LAYOUT.crankRadius / 2 - 0.02, 0);
        const weight = addMesh(counterweight, steel, throwGroup);
        weight.rotation.z = Math.PI / 2;
        weight.position.x = side;
      }
      const p = addMesh(pin, steel, throwGroup);
      p.rotation.z = Math.PI / 2;
      p.position.y = LAYOUT.crankRadius;
    });
    const rodGeometry = new THREE.BoxGeometry(0.12, LAYOUT.rodLength, 0.09);
    rodGeometry.translate(0, LAYOUT.rodLength / 2, 0); // origin at the big end
    const bigEnd = new THREE.CylinderGeometry(0.16, 0.16, 0.14, 20);
    const pistonGeometry = new THREE.CylinderGeometry(LAYOUT.pistonRadius, LAYOUT.pistonRadius, LAYOUT.pistonHeight, 36);
    const ringGeometry = new THREE.TorusGeometry(LAYOUT.pistonRadius, 0.012, 6, 36);
    const rods = [], pistons = [];
    LAYOUT.cylinderX.forEach((x, i) => {
      const rod = new THREE.Group();
      rod.name = `Rod ${i + 1}`;
      rod.position.x = x;
      interior.add(rod);
      addMesh(rodGeometry, steel, rod);
      addMesh(bigEnd, steel, rod).rotation.z = Math.PI / 2;
      rods.push(rod);
      const piston = new THREE.Group();
      piston.name = `Piston ${i + 1}`;
      piston.position.x = x;
      interior.add(piston);
      const body = addMesh(pistonGeometry, pistonMetal, piston);
      body.position.y = LAYOUT.crownAbovePin - LAYOUT.pistonHeight / 2;
      for (const offset of [0.05, 0.1]) {
        const ring = addMesh(ringGeometry, steel, piston);
        ring.rotation.x = Math.PI / 2;
        ring.position.y = LAYOUT.crownAbovePin - offset;
      }
      pistons.push(piston);
    });
    return {
      source: 'procedural',
      pose(theta) {
        crank.rotation.x = theta;
        LAYOUT.cylinderX.forEach((x, i) => {
          const phase = theta + LAYOUT.pinPhase[i];
          const pinY = LAYOUT.crankRadius * Math.cos(phase);
          const pinZ = LAYOUT.crankRadius * Math.sin(phase);
          const top = pistonPinY(phase);
          pistons[i].position.y = top;
          rods[i].position.set(x, pinY, pinZ);
          rods[i].rotation.x = Math.atan2(-pinZ, top - pinY);
        });
      },
    };
  }

  function buildFromModel(model) {
    const modelRoot = model.scene.clone(true);
    modelRoot.updateMatrixWorld(true);
    const parts = mapParts(modelRoot);
    if (!parts) return null;
    // Measure the rest pose to scale the rig onto the Designed layout.
    const centre = (object) => new THREE.Box3().setFromObject(object).getCenter(new THREE.Vector3());
    const pistonX = parts.pistons.map((p) => centre(p).x);
    const spacing = (pistonX[3] - pistonX[0]) / 3;
    if (!(Math.abs(spacing) > 1e-6)) return null;
    const scale = 1 / spacing;
    const wrapper = new THREE.Group();
    wrapper.name = 'Engine model';
    wrapper.scale.setScalar(scale);
    wrapper.position.set(-((pistonX[0] + pistonX[3]) / 2) * scale, -centre(parts.crank).y * scale, -centre(parts.crank).z * scale);
    wrapper.add(modelRoot);
    interior.add(wrapper);
    modelRoot.traverse((object) => {
      if (!object.isMesh) return;
      object.castShadow = true;
      object.receiveShadow = true;
      [].concat(object.material).forEach((m) => replacedMaterials.add(m));
    });
    const paintPart = (part, material) => part.traverse((o) => { if (o.isMesh) o.material = material; });
    paintPart(parts.crank, steel);
    parts.rods.forEach((rod) => paintPart(rod, steel));
    parts.pistons.forEach((piston) => paintPart(piston, pistonMetal));
    // Stable names for tests and diagnostics, without renaming animated GLB nodes.
    // Markers sit at each part's rest-pose centre: GLB node origins are not the part centres.
    root.updateMatrixWorld(true);
    const marker = (parent, name) => {
      const o = new THREE.Object3D();
      o.name = name;
      o.position.copy(parent.worldToLocal(centre(parent)));
      parent.add(o);
    };
    marker(parts.crank, 'Crankshaft');
    parts.pistons.forEach((p, i) => marker(p, `Piston ${i + 1}`));
    parts.rods.forEach((r, i) => marker(r, `Rod ${i + 1}`));
    const clip = model.animations?.find((c) => c.duration > 0);
    if (clip) {
      // One clip = one crank revolution (docs/GLB-INSPECCION.md). The action is paused and
      // its time is set from the crank angle: a pure function, never accumulated per frame.
      const mixer = new THREE.AnimationMixer(modelRoot);
      const action = mixer.clipAction(clip);
      action.play();
      action.paused = true;
      return {
        source: 'glb', mixer, modelRoot,
        pose(theta) {
          action.time = (theta / TAU) * clip.duration;
          mixer.update(0);
        },
      };
    }
    // No usable animation: drive the separate parts with our own slider-crank kinematics.
    const base = (o) => ({ y: o.position.y, rx: o.rotation.x });
    const rest = { crank: base(parts.crank), pistons: parts.pistons.map(base), rods: parts.rods.map(base) };
    const topY = pistonPinY(0);
    return {
      source: 'glb', modelRoot,
      pose(theta) {
        parts.crank.rotation.x = rest.crank.rx + theta;
        parts.pistons.forEach((piston, i) => {
          const phase = theta + LAYOUT.pinPhase[i];
          piston.position.y = rest.pistons[i].y + (pistonPinY(phase) - topY) / scale;
          const pinZ = LAYOUT.crankRadius * Math.sin(phase);
          parts.rods[i].position.y = rest.rods[i].y + (pistonPinY(phase) - topY) / scale;
          parts.rods[i].rotation.x = rest.rods[i].rx + Math.atan2(-pinZ, pistonPinY(phase) - LAYOUT.crankRadius * Math.cos(phase));
        });
      },
    };
  }

  function buildRig() {
    if (options.model) {
      const fromModel = buildFromModel(options.model);
      if (fromModel) return fromModel;
    }
    return buildProcedural();
  }
  root.userData.source = rig.source;

  // --- Effects: combustion, sparks, light --------------------------------------------------
  const chamberGeometry = new THREE.SphereGeometry(0.36, 24, 12);
  const chambers = LAYOUT.cylinderX.map((x, i) => {
    const material = glow('#ff8236');
    const flash = new THREE.Mesh(chamberGeometry, material);
    flash.name = `Combustion ${i + 1}`;
    flash.position.set(x, LAYOUT.chamberY, 0);
    flash.scale.y = 0.6;
    interior.add(flash);
    return flash;
  });
  const combustionLight = new THREE.PointLight('#ff9a4d', 0, 3.5, 2);
  combustionLight.name = 'Combustion light';
  combustionLight.position.set(0, LAYOUT.chamberY, 0.2);
  interior.add(combustionLight);

  const SPARKS = 300;
  const sparkPositions = new Float32Array(SPARKS * 3);
  const sparkGeometry = new THREE.BufferGeometry();
  sparkGeometry.setAttribute('position', new THREE.BufferAttribute(sparkPositions, 3));
  sparkGeometry.setDrawRange(0, 0);
  const sparkMaterial = new THREE.PointsMaterial({ color: '#ffd27a', size: 0.035, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  const sparks = new THREE.Points(sparkGeometry, sparkMaterial);
  sparks.name = 'Sparks';
  sparks.frustumCulled = false;
  interior.add(sparks);

  // --- Stage: floor and lights ---------------------------------------------------------
  const floorGeometry = new THREE.CircleGeometry(7.5, 96, 0, TAU);
  {
    const position = floorGeometry.attributes.position;
    const rgba = new Float32Array(position.count * 4);
    for (let i = 0; i < position.count; i++) {
      const r = Math.hypot(position.getX(i), position.getY(i));
      const t = Math.min(1, Math.max(0, (r - 3.2) / (7.5 - 3.2)));
      rgba.set([1, 1, 1, 1 - t * t * (3 - 2 * t)], i * 4); // smoothstep fade to the rim
    }
    floorGeometry.setAttribute('color', new THREE.BufferAttribute(rgba, 4));
  }
  const floor = addMesh(floorGeometry, floorMaterial);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = LAYOUT.floorY;
  floor.castShadow = false;
  const ambient = new THREE.HemisphereLight('#dfe8f0', '#1a1410', 0.6);
  ambient.name = 'Ambient light';
  root.add(ambient);
  const key = new THREE.DirectionalLight('#ffe1bf', 3.2);
  key.name = 'Key light';
  key.position.set(4, 7.5, 5);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.left = key.shadow.camera.bottom = -4.5;
  key.shadow.camera.right = key.shadow.camera.top = 4.5;
  key.shadow.camera.far = 25;
  key.shadow.normalBias = 0.02;
  root.add(key);
  const rim = new THREE.DirectionalLight('#8fb8ff', 2.2);
  rim.name = 'Rim light';
  rim.position.set(-5, 3.5, -4.5);
  root.add(rim);

  root.userData.bounds = { center: [0.55, 1.0, -0.2], radius: 3.7 };

  const heatColor = new THREE.Color();
  const paintBase = new THREE.Color('#8c1c1c');
  const songColor = new THREE.Color();
  const coolFlash = new THREE.Color('#ff7a2e'), hotFlash = new THREE.Color('#a9dcff');
  const lowSpark = new THREE.Color('#ffc861'), highSpark = new THREE.Color('#bff6ff');
  const stopA = new THREE.Color(), stopB = new THREE.Color();
  function blackbody(heat) {
    for (let i = 1; i < HEAT_STOPS.length; i++) {
      const [t1, c1] = HEAT_STOPS[i];
      const [t0, c0] = HEAT_STOPS[i - 1];
      if (heat <= t1) return heatColor.copy(stopA.setHex(c0)).lerp(stopB.setHex(c1), (heat - t0) / (t1 - t0));
    }
    return heatColor.setHex(HEAT_STOPS.at(-1)[1]);
  }

  function updateSparks(level, time) {
    const count = Math.round(unit(level) * SPARKS);
    sparkGeometry.setDrawRange(0, count);
    sparks.visible = count > 0;
    for (let i = 0; i < count; i++) {
      const tip = sparkTips[i % 4];
      const life = (time * 2.4 + hash(i)) % 1;
      const dx = hash(i + 1000) - 0.5, dy = -0.25 - hash(i + 2000) * 0.5, dz = hash(i + 3000) - 0.5;
      const reach = (0.12 + 0.28 * unit(level)) * life;
      sparkPositions[i * 3] = tip.x + dx * reach;
      sparkPositions[i * 3 + 1] = tip.y + dy * reach - 0.15 * life * life;
      sparkPositions[i * 3 + 2] = tip.z + dz * reach;
    }
    sparkGeometry.attributes.position.needsUpdate = true;
  }

  let disposed = false;
  return {
    update({ values = {}, time = 0, reducedMotion = false }) {
      if (disposed) return;
      const still = reducedMotion || options.reducedMotion;
      const cut = unit(values.cut ?? options.cut ?? 0.7);
      cutPlane.constant = LAYOUT.cutClosedZ + (LAYOUT.cutOpenZ - LAYOUT.cutClosedZ) * cut;
      // Crank angle = cycle angle mod 2π: the 720° cycle is two turns of the same crank.
      const theta = still ? LAYOUT.referenceAngle : wrap(Number.isFinite(values.angle) ? values.angle : 0);
      rig.pose(theta);

      const combustion = values.combustion ?? [0, 0, 0, 0];
      let strongest = 0, strongestIndex = 0;
      chambers.forEach((flash, i) => {
        const level = unit(combustion[i]);
        flash.material.opacity = Math.sqrt(level); // perceptual brightness
        // Hotter combustion with stronger bass: orange → blue-white.
        flash.material.color.copy(coolFlash).lerp(hotFlash, unit(features.bass) ** 2);
        flash.visible = level > 0.003;
        if (level > strongest) { strongest = level; strongestIndex = i; }
      });
      combustionLight.intensity = strongest * 24;
      // Reduced motion: light may change, positions may not.
      combustionLight.position.x = still ? 0 : LAYOUT.cylinderX[strongestIndex];

      updateSparks(values.spark, still ? 0 : time);
      sparkMaterial.color.copy(lowSpark).lerp(highSpark, unit(features.high));

      const flame = unit(values.flame);
      flameGroup.visible = flame > 0.01;
      flameOuterMaterial.opacity = flame * 0.85;
      flameInnerMaterial.opacity = flame;
      const flicker = still ? 1 : 0.85 + 0.3 * hash(Math.floor(time * 30));
      flameGroup.scale.set(1, still ? 0.9 : (0.25 + flame * 1.1) * flicker, 1);

      const heat = unit(values.heat);
      manifoldMetal.emissive.copy(blackbody(heat));
      manifoldMetal.emissiveIntensity = heat * 1.5;
      // Colour of the song: rim light, sky of the ambient light and the rocker cover paint.
      const { hue, saturation } = musicColor(features);
      songColor.setHSL(hue, saturation, 0.62);
      rim.color.copy(songColor);
      rim.intensity = 2.2 + saturation * 1.6;
      ambient.color.setHSL(hue, saturation * 0.45, 0.82);
      paint.color.copy(paintBase).lerp(songColor.setHSL(hue, 0.75, 0.32), saturation * 0.7);
    },
    resize({ width, height, pixelRatio }) {
      // Layout belongs to the host camera.
      root.userData.viewport = { width, height, pixelRatio };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (rig.mixer) {
        rig.mixer.stopAllAction();
        rig.mixer.uncacheRoot(rig.modelRoot);
      }
      scene.remove(root);
      const geometries = new Set(), materials = new Set(replacedMaterials), textures = new Set();
      root.traverse((object) => {
        if (object.geometry) geometries.add(object.geometry);
        if (object.material) [].concat(object.material).forEach((m) => materials.add(m));
        object.shadow?.map?.dispose();
      });
      for (const material of materials) {
        for (const [name, value] of Object.entries(material)) if (/(^m|M)ap$/.test(name) && value?.isTexture) textures.add(value);
      }
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
      root.clear();
    },
  };
}
