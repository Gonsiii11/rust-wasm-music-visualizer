// Host-owned ambient backdrop: one full-screen quad drawn behind everything at the far plane.
// The engine module never touches the background (contract rule 1); the host owns this.
// Inputs are bounded levels the host already has: song colour, energy and exhaust heat.

const vertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    // Clip-space quad at the far plane: independent of camera, never culled, never occludes.
    gl_Position = vec4(position.xy, 1.0, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  uniform float uTime;
  uniform float uEnergy;
  uniform float uHeat;
  uniform float uAspect;
  uniform vec3 uColor;
  uniform vec3 uFog;
  varying vec2 vUv;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }

  void main() {
    vec2 p = vec2((vUv.x - 0.5) * uAspect, vUv.y - 0.5);
    // Soft studio gradient: a little lighter above the engine than at the floor line.
    float above = 0.55 + 0.45 * smoothstep(-0.45, 0.35, p.y);
    // Halo behind the engine, tinted by the colour of the song.
    vec2 h = p - vec2(0.02, 0.06);
    float halo = exp(-dot(h, h) * 3.2) * above;
    // Slow drifting smoke (two octaves of value noise: cheap enough for software renderers).
    vec2 q = p * 2.4 + vec2(uTime * 0.025, -uTime * 0.045);
    float smoke = smoothstep(0.38, 0.95, noise(q) * 0.62 + noise(q * 2.13 + 3.7) * 0.38);
    vec3 glow = uColor * halo * (0.012 + 0.09 * uEnergy);
    glow += uColor * smoke * halo * (0.012 + 0.07 * uEnergy);
    // Warm glow low behind the engine while the exhaust is hot.
    glow += vec3(1.0, 0.32, 0.06) * uHeat * 0.08 * exp(-abs(p.y + 0.12) * 6.0) * halo;
    // Vignette keeps the frame focused on the engine.
    glow *= 1.0 - 0.6 * smoothstep(0.35, 0.95, length(p));
    gl_FragColor = vec4(glow, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    // Added after tone mapping, where three.js applies fog (with the fog colour in sRGB), so the
    // backdrop's base matches the fogged scene and the clear colour.
    gl_FragColor.rgb += uFog;
  }
`;

const unit = (value) => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0);

export function createBackdrop(THREE) {
  const material = new THREE.ShaderMaterial({
    name: 'Backdrop',
    uniforms: {
      uTime: { value: 0 },
      uEnergy: { value: 0 },
      uHeat: { value: 0 },
      uAspect: { value: 1 },
      uColor: { value: new THREE.Color('#808080') },
      uFog: { value: new THREE.Color('#0b0d0f') },
    },
    vertexShader,
    fragmentShader,
    depthTest: false,
    depthWrite: false,
    fog: false,
  });
  const geometry = new THREE.PlaneGeometry(2, 2);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Backdrop';
  mesh.frustumCulled = false;
  mesh.renderOrder = -1; // drawn first; everything else draws over it
  let disposed = false;
  return {
    mesh,
    /**
     * hue/saturation from musicColor(); time is the authored motion clock (frozen for reduced motion);
     * fog is the scene fog colour.
     */
    update({ time = 0, hue = 0, saturation = 0, energy = 0, heat = 0, aspect = 1, fog }) {
      if (disposed) return;
      const u = material.uniforms;
      u.uTime.value = Number.isFinite(time) ? time % 1000 : 0;
      u.uEnergy.value = unit(energy);
      u.uHeat.value = unit(heat);
      u.uAspect.value = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
      // three.js converts the fog colour to the output space (sRGB) before mixing; do the same.
      if (fog?.isColor) fog.getRGB(u.uFog.value, THREE.SRGBColorSpace);
      // Silence is a faint neutral grey; music saturates the halo towards the song colour.
      u.uColor.value.setHSL(unit(hue), unit(saturation) * 0.85, 0.5);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      mesh.removeFromParent();
      geometry.dispose();
      material.dispose();
    },
  };
}
