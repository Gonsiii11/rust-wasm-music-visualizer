// Host camera framing: orbit angle around the model's bounding sphere. No DOM here;
// the host keeps the angle slider and the drift checkbox in sync with it.

/** Default view angle in degrees (Designed): three-quarter view into the cut. */
export const DEFAULT_VIEW_DEGREES = 24;

export function createCameraRig(THREE, camera) {
  const target = new THREE.Vector3(0.6, 1.05, -0.2);
  let radius = 3.2;
  let angle = THREE.MathUtils.degToRad(DEFAULT_VIEW_DEGREES);
  let orbit;

  /** Frame the bounding sphere in whichever field of view is narrower. */
  function distance() {
    const vertical = THREE.MathUtils.degToRad(camera.fov) / 2;
    const horizontal = Math.atan(Math.tan(vertical) * camera.aspect);
    return radius / Math.sin(Math.min(vertical, horizontal)) * 1.08;
  }

  /** Place the camera on its orbit, `offset` radians away from the chosen angle. */
  function place(offset = 0) {
    const d = distance();
    const a = angle + offset;
    camera.position.set(target.x + Math.sin(a) * d * 0.94, target.y + d * 0.34, target.z + Math.cos(a) * d * 0.94);
    camera.lookAt(target);
    if (orbit) { orbit.minDistance = d * 0.45; orbit.maxDistance = d * 1.6; }
  }

  return {
    place,
    /** Mouse/touch orbit controls share the target and get distance limits from the framing. */
    attachOrbit(controls) { orbit = controls; },
    /** Use the model's bounds ({ center: [x, y, z], radius }) once it has loaded. */
    frame(bounds) {
      target.fromArray(bounds.center);
      radius = bounds.radius;
    },
    setAngle(degrees) {
      angle = THREE.MathUtils.degToRad(degrees);
      place();
      orbit?.update();
    },
    /** Back to the default angle and target. */
    center() {
      angle = THREE.MathUtils.degToRad(DEFAULT_VIEW_DEGREES);
      orbit?.target.copy(target);
      place();
      orbit?.update();
    },
  };
}
