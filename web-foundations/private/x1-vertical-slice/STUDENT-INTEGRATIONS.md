# Student visualizer integrations — update from prior host

**Audience:** students already building a custom `createVisualizer` against an earlier checkout of this player.

**Baseline this note migrates from:** repository `main` at `8850af1` (*docs: explain visualizer factory and lesson links*) — the head students were integrating against before this branch.

**This branch adds options.** Your module can keep working with the old surface; the new fields and host behaviours are **additive** unless noted. Prefer adopting the new options so your work stays aligned with L2/L4 and the reference Tidal Orrery.

## Still true (do not break these)

| Rule | Detail |
| --- | --- |
| One owned group | `createVisualizer({ scene, THREE, features, options })` → add one root, never a second rAF or `AudioContext` |
| Host owns audio + loop | You only sample `features` / `values` / clocks passed into `update` |
| Dispose once | Free every geometry/material/texture/listener you create |
| No physics claims | Mappings are **Designed**; features are **Measured** / **Computed** |

## What changed in the host (additive)

### 1. Rust kernel: `assembly_twist`

| Export | Input | Designed range |
| --- | --- | --- |
| `assembly_twist(mid)` | Measured mid 0..1 | yaw amplitude **0 .. 0.55 rad** |

Host `main.js` already passes `values.assemblyTwist`. If your module still ignores it, that is fine — optional correspondence (reference: mid → assembly yaw).

Rebuild Wasm after pull: `npm run build:wasm` (or `npm run dev` / `npm test`).

### 2. `update` clocks — prefer the full signature

```js
update({ values, time, motionTime, delta, reducedMotion }) { … }
```

| Arg | Meaning | Since |
| --- | --- | --- |
| `time` | Track / media seconds (`HTMLMediaElement.currentTime`) | already at `8850af1` |
| `motionTime` | Authored display-elapsed clock (keeps idle orbit when paused) | already present; **use it** — do not derive idle motion from paused `time` |
| `delta` | Capped seconds since last frame (for any local smooth) | already present |
| `values.assemblyTwist` | Designed mid → twist amplitude | **new** |
| `values.aperture` / `coreScale` / `radiance` | unchanged | already |

If your `update` only listed `{ values, time, reducedMotion }`, add `motionTime` (and optionally `delta`). Host still passes them; ignoring extras is safe.

### 3. Host clock discipline (you do not implement this)

- Gain uses `AudioParam.setTargetAtTime` on `AudioContext.currentTime`.
- Analyser features are read at **display rate** (rAF) — Measured for sculpture, not sample lock.
- Optional diagnostics: open `?test=1` → `orreryTest().clocks` (track / context / presentation / display Δ).
- Live clock strip under the meters — read-only UI; your module must not drive audio from it.

### 4. Reference visual: tidal resonance (optional pattern)

The shipped Orrery now shows **Designed** interference of track phase vs authored phase:

`resonance = sin(trackPhase − motionPhase)` → rim scale, cage yaw, inner-ring twist, and palette pull toward **coral-red** (`#ffb099` family) and **purple / magenta** (moon `#b7c8ff` + inverted mint).

This is a teaching picture of two clocks — **not** DAC sync and **not** `getOutputTimestamp`. You may:

- ignore it and keep your own metaphor, or
- adopt a similar dual-clock accent and document it in your correspondence table.

### 5. UI / correspondence table

The instrument page lists Measured → Designed rows including `assembly_twist` and tidal resonance. Mirror that honesty in your write-up even if your mapping differs.

## Checklist after rebasing onto this branch

1. `git fetch` and merge/rebase this branch (or the commit your instructor pins).
2. `npm ci && npm test` inside `web-foundations/private/x1-vertical-slice`.
3. Confirm Wasm exports include `assembly_twist` (`npm run test:browser`).
4. Keep importing your module from `src/main.js` (static seam unchanged).
5. In `update`, read `motionTime` for any idle/orbit motion; keep audio-related phase on `time`.
6. Optionally map `values.assemblyTwist`.
7. Optionally add a dual-clock visual accent; label it Designed, not “perfect sync.”
8. Re-run reduced-motion: spatial resonance/orbit must freeze; lighting may stay slow.
9. Update your mapping table / defence notes for any new correspondence.

## Contract excerpt (current)

```js
export function createVisualizer({ scene, THREE, features, options }) {
  const root = new THREE.Group();
  scene.add(root);
  return {
    update({ values, time, motionTime, delta, reducedMotion }) {
      // features: rms, bass, mid, high, bpm?, beatPulse? (0..1 where applicable)
      // values: aperture, coreScale, radiance, assemblyTwist? (Designed ranges)
      // time: track seconds · motionTime: authored elapsed · delta: capped frame seconds
    },
    resize({ width, height, pixelRatio }) {},
    dispose() { scene.remove(root); /* dispose owned resources once */ },
  };
}
```

## Lessons

Companion atelier lessons (L2 analyser @ rAF, L4 four clocks, teacher-guide pearls) explain *why* these options exist. This file only covers **code integration**.

## Non-goals (still future)

Runtime URL plugin loading, sandboxing, second AudioContext, sample-accurate AV lock, sequencers / AudioWorklet synths.
