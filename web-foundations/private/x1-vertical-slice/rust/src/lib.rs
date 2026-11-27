//! Designed visual mappings, not a simulation of acoustic or orbital physics.
//! All state is explicit: the caller supplies the previous smoothed value.
//! No browser APIs, allocation, dependencies, or mutable global variables.

use core::f32::consts::{PI, TAU};

/// Keep a number in 0..=1. Treat NaN and infinity as silence instead of poisoning a scene.
fn unit(value: f32) -> f32 {
    if value.is_finite() {
        value.clamp(0.0, 1.0)
    } else {
        0.0
    }
}

/// Frame time in seconds. NaN/infinity count as no time; a long background-tab gap is
/// capped at 0.1 s so missing time is never replayed.
fn seconds(delta_seconds: f32) -> f32 {
    if delta_seconds.is_finite() {
        delta_seconds.clamp(0.0, 0.1)
    } else {
        0.0
    }
}

/// Fraction of the remaining distance closed in `delta` seconds with time constant `tau`.
/// Exponential, so 2 frames of 8 ms equal 1 frame of 16 ms (frame-rate independent).
fn approach(delta: f32, tau: f32) -> f32 {
    1.0 - (-delta / tau).exp()
}

/// Wrap an angle into `[0, CYCLE)`. Non-finite → 0. `rem_euclid` can round up to exactly
/// `CYCLE` in `f32`, which is the same position as 0.
fn wrap_cycle(angle: f32) -> f32 {
    if !angle.is_finite() {
        return 0.0;
    }
    let wrapped = angle.rem_euclid(CYCLE);
    if wrapped < CYCLE { wrapped } else { 0.0 }
}

/// Engine character (Designed): 0 = Tranquilo, 1 = Deportivo, 2 = Carreras.
/// Anything that is not exactly 0, 1 or 2 (NaN, 1.5, 3, −1…) falls back to 1, Deportivo.
fn character_index(character: f32) -> usize {
    if character.is_finite() && character.fract() == 0.0 && (0.0..=2.0).contains(&character) {
        character as usize
    } else {
        1
    }
}

/// Move `previous` toward `input` using seconds, not a percentage per frame.
/// `tau_seconds` is the time to close about 63% of the remaining distance.
/// A long background-tab gap is capped at 0.1 s; missing time is not replayed.
#[unsafe(no_mangle)]
pub extern "C" fn smooth(previous: f32, input: f32, delta_seconds: f32, tau_seconds: f32) -> f32 {
    let previous = unit(previous);
    let delta = seconds(delta_seconds);
    let tau = if tau_seconds.is_finite() {
        tau_seconds.clamp(0.08, 0.8)
    } else {
        0.22
    };
    let weight = approach(delta, tau);
    unit(previous + (unit(input) - previous) * weight)
}

/// RMS opens the sculpture's hinges from 0.12 to 1.22 radians (Designed).
#[unsafe(no_mangle)]
pub extern "C" fn aperture(rms: f32) -> f32 {
    0.12 + unit(rms) * 1.1
}

/// Bass scales the core from a 0.72 to 1.30 dimensionless multiplier (Designed).
#[unsafe(no_mangle)]
pub extern "C" fn core_scale(bass: f32) -> f32 {
    0.72 + unit(bass) * 0.58
}

/// High-band energy sets emissive intensity from 0.15 to 1.25 (Designed).
#[unsafe(no_mangle)]
pub extern "C" fn radiance(high: f32) -> f32 {
    0.15 + unit(high) * 1.1
}

// ---------------------------------------------------------------------------
// Motor en corte: simulación con estado explícito (fase 1 de PLAN-MOTOR.md).
//
// Autoría: firmas, documentación y tests de Claude Code; cuerpos implementados
// por Claude Code a petición de Iván (ver AI-USE.md).
//
// Convenciones comunes:
// - `delta` se sanea igual que en `smooth`: no finito → 0, y se acota a 0..=0.1 s.
// - Cualquier entrada no finita se trata como silencio / valor por defecto.
// - Ninguna función guarda estado: el host pasa `previous` en cada frame.
// - Todos los rangos y constantes son **Designed** (decisiones de diseño).
// ---------------------------------------------------------------------------

/// Ralentí del motor en rpm (Designed).
pub const IDLE_RPM: f32 = 900.0;
/// Techo absoluto de `engine_rpm` en rpm (Designed).
pub const MAX_RPM: f32 = 7500.0;
/// Corte del limitador en rpm (Designed).
pub const LIMITER_RPM: f32 = 7200.0;
/// Escala visual del giro: a 900 rpm reales el cigüeñal da 0.6 vueltas/s en pantalla (Designed).
pub const VISUAL_SCALE: f32 = 0.04;
/// Vueltas por segundo que usa `crank_seed` (coincide con el ralentí visual: 900/60 · 0.04).
pub const IDLE_TURNS_PER_S: f32 = 0.6;
/// Un ciclo de cuatro tiempos son dos vueltas del cigüeñal: 720° = 4π rad.
pub const CYCLE: f32 = 4.0 * core::f32::consts::PI;

/// Revoluciones del motor a partir de la energía RMS (0–1).
///
/// - Objetivo: `IDLE_RPM + unit(rms) · 6600` (900–7500 rpm).
/// - Se acerca al objetivo como `smooth`, pero con constante de tiempo asimétrica:
///   al subir depende de `character` (Tranquilo 0.5 s, Deportivo 0.25 s, Carreras 0.12 s)
///   y ≈0.9 s al bajar (el motor acelera rápido y frena con inercia).
/// - `character` se valida aquí: 0, 1 o 2; cualquier otro valor cuenta como 1 (Deportivo).
/// - Limitador: si el resultado supera `LIMITER_RPM`, devuelve el resultado menos ≈250 rpm;
///   en el frame siguiente vuelve a subir, así que oscila cerca de 7200 ("rebote").
/// - `previous` no finito → `IDLE_RPM`; `previous` se acota a 900–7500 antes de usarlo.
/// - Salida siempre finita en `IDLE_RPM..=MAX_RPM`.
#[unsafe(no_mangle)]
pub extern "C" fn engine_rpm(previous: f32, rms: f32, delta_seconds: f32, character: f32) -> f32 {
    /// Constante de subida por carácter: Tranquilo, Deportivo, Carreras (Designed).
    const RISE_TAU: [f32; 3] = [0.5, 0.25, 0.12];
    let previous = if previous.is_finite() {
        previous.clamp(IDLE_RPM, MAX_RPM)
    } else {
        IDLE_RPM
    };
    let target = IDLE_RPM + unit(rms) * (MAX_RPM - IDLE_RPM);
    let tau = if target > previous {
        RISE_TAU[character_index(character)]
    } else {
        0.9
    };
    let next = previous + (target - previous) * approach(seconds(delta_seconds), tau);
    // Limitador: al pasar del corte, la inyección se interrumpe y cae ≈250 rpm.
    let next = if next > LIMITER_RPM {
        next - 250.0
    } else {
        next
    };
    next.clamp(IDLE_RPM, MAX_RPM)
}

/// Avanza el ángulo del ciclo de cuatro tiempos (radianes, 0–4π) con el tiempo del medio.
///
/// - Avance: `rpm / 60 · 2π · media_delta · VISUAL_SCALE`, y el resultado se envuelve a `[0, CYCLE)`.
/// - `rpm` no finito → 0; se acota a `0..=MAX_RPM`.
/// - **Discontinuidad:** si `media_delta` es negativo, no finito o mayor que 0.25 s, devuelve
///   `previous_angle` (saneado) sin avanzar. El host trata seek y reinicio con `crank_seed`.
/// - `previous_angle` no finito → 0; cualquier otro valor se envuelve a `[0, CYCLE)`.
/// - Cuidado: en `f32`, `x.rem_euclid(CYCLE)` puede devolver exactamente `CYCLE`; la salida
///   debe ser estrictamente menor que `CYCLE`.
#[unsafe(no_mangle)]
pub extern "C" fn crank_advance(previous_angle: f32, rpm: f32, media_delta: f32) -> f32 {
    let previous = wrap_cycle(previous_angle);
    // Discontinuidad (seek, reinicio, pestaña oculta): no se inventa giro.
    if !media_delta.is_finite() || !(0.0..=0.25).contains(&media_delta) {
        return previous;
    }
    let rpm = if rpm.is_finite() {
        rpm.clamp(0.0, MAX_RPM)
    } else {
        0.0
    };
    let turns = rpm / 60.0 * media_delta * VISUAL_SCALE;
    wrap_cycle(previous + turns * TAU)
}

/// Ángulo determinista para reiniciar el ciclo tras seek, reinicio o cambio de pista.
///
/// `(time · IDLE_TURNS_PER_S · 2π) mod CYCLE`, en `[0, CYCLE)`. `time` no finito → 0.
/// Mismo `time` → mismo ángulo, bit a bit. `crank_seed(0) == 0`.
#[unsafe(no_mangle)]
pub extern "C" fn crank_seed(time: f32) -> f32 {
    if !time.is_finite() {
        return 0.0;
    }
    wrap_cycle(time * IDLE_TURNS_PER_S * TAU)
}

/// Margen tras el punto muerto superior al que `crank_sync` lleva el cigüeñal (Designed).
/// 2° deja la combustión en ≈0.9 del pico; justo antes del PMS valdría 0.
pub const SYNC_LEAD: f32 = 2.0 * PI / 180.0;

/// Anclaje de fase a un onset detectado (fase 8).
///
/// - Si `onset >= 0.5` (el host pasa 1 en el frame del ataque y 0 en los demás), lleva el
///   ángulo al punto muerto superior de explosión **más cercano** más `SYNC_LEAD`. Los PMS
///   de explosión están cada media vuelta (múltiplos de π: cilindros 1, 3, 4 y 2), así que
///   el salto nunca supera 90° de cigüeñal y el cilindro que toca explota con el ataque.
/// - Sin onset (`onset` < 0.5, `NaN` o infinito negativo), devuelve el ángulo sin cambios.
/// - `angle` no finito → 0. Salida siempre en `[0, CYCLE)`.
/// - Función pura: el host decide cuándo hay onset; Rust solo decide dónde cae el cigüeñal.
#[unsafe(no_mangle)]
pub extern "C" fn crank_sync(angle: f32, onset: f32) -> f32 {
    let angle = wrap_cycle(angle);
    if onset.is_nan() || onset < 0.5 {
        return angle;
    }
    // Se mide desde SYNC_LEAD para que el ángulo ya anclado no se mueva al repetir.
    let half_turns = ((angle - SYNC_LEAD) / PI).round();
    wrap_cycle(half_turns * PI + SYNC_LEAD)
}

/// Intensidad de la combustión (0–1) de un cilindro según el ángulo del ciclo y los graves.
///
/// - `cylinder` es el índice 0–3 de los cilindros 1–4 (se recibe como `f32` para poder
///   rechazar `NaN`: un `i32` convertiría `NaN` en 0 sin avisar). Si no es exactamente
///   0, 1, 2 o 3, devuelve 0.
/// - Orden de encendido 1‑3‑4‑2. Desfase de la carrera de explosión en el ciclo:
///   cilindro 1 → 0°, cilindro 3 → 180°, cilindro 4 → 360°, cilindro 2 → 540°.
/// - Fase propia: `(cycle_angle − desfase) mod CYCLE`. Máximo (1) en fase 0, justo tras el
///   punto muerto superior; caída exponencial que deja < 0.1 a los 60°.
/// - Escalado por `bass` con una curva no lineal convexa (p. ej. `bass^1.5` o `smoothstep`):
///   `bass = 0` → 0, `bass = 1` → sin atenuar, `bass = 0.5` → menos de 0.5.
#[unsafe(no_mangle)]
pub extern "C" fn combustion(cycle_angle: f32, cylinder: f32, bass: f32) -> f32 {
    // Índice 0–3 = cilindros 1–4; desfase en medias vueltas: 0°, 540°, 180°, 360°.
    const OFFSET_HALF_TURNS: [f32; 4] = [0.0, 3.0, 1.0, 2.0];
    /// Constante de la caída: 20° → e^-3 ≈ 0.05 a los 60° (Designed).
    const DECAY: f32 = 20.0 * PI / 180.0;
    if !cylinder.is_finite() || cylinder.fract() != 0.0 || !(0.0..=3.0).contains(&cylinder) {
        return 0.0;
    }
    let offset = OFFSET_HALF_TURNS[cylinder as usize] * PI;
    let phase = wrap_cycle(wrap_cycle(cycle_angle) - offset);
    let flash = (-phase / DECAY).exp();
    // bass^1.5: los graves flojos apenas encienden; los fuertes explotan.
    let bass = unit(bass);
    unit(flash * bass * bass.sqrt())
}

/// Chispas de las bujías (0–1) a partir de la energía de agudos.
///
/// 0 hasta un umbral de 0.15 (incluido); por encima, curva no lineal creciente
/// que llega a 1 con `high = 1`.
#[unsafe(no_mangle)]
pub extern "C" fn spark(high: f32) -> f32 {
    const THRESHOLD: f32 = 0.15;
    let high = unit(high);
    if high <= THRESHOLD {
        return 0.0;
    }
    let above = (high - THRESHOLD) / (1.0 - THRESHOLD);
    unit(above * above)
}

/// Calor del colector (0–1): envolvente lenta de la energía RMS.
///
/// Objetivo `unit(rms)`; constante de tiempo ≈4 s al calentarse y ≈8 s al enfriarse.
/// Independiente de la tasa de refresco (misma fórmula exponencial que `smooth`).
#[unsafe(no_mangle)]
pub extern "C" fn heat(previous: f32, rms: f32, delta_seconds: f32) -> f32 {
    let previous = unit(previous);
    let target = unit(rms);
    let tau = if target > previous { 4.0 } else { 8.0 };
    unit(previous + (target - previous) * approach(seconds(delta_seconds), tau))
}

/// Llama del escape (0–1) con histéresis. Umbrales para Deportivo (`character = 1`):
///
/// - Se **enciende** si `bass > 0.75 && rms > 0.45`.
/// - Una vez encendida (`previous >= 0.5`) se **mantiene** mientras `bass >= 0.55`.
/// - Se **apaga** si `bass < 0.55`.
/// - Tranquilo (0) sube los tres umbrales 0.1; Carreras (2) los baja 0.1.
/// - Ataque rápido (constante ≈0.05 s) y caída ≈0.3 s.
#[unsafe(no_mangle)]
pub extern "C" fn flame(
    previous: f32,
    bass: f32,
    rms: f32,
    delta_seconds: f32,
    character: f32,
) -> f32 {
    /// Umbrales por carácter (Designed): encendido de graves, puerta de RMS y mantenimiento.
    const IGNITE_BASS: [f32; 3] = [0.85, 0.75, 0.65];
    const IGNITE_RMS: [f32; 3] = [0.55, 0.45, 0.35];
    const HOLD_BASS: [f32; 3] = [0.65, 0.55, 0.45];
    let c = character_index(character);
    let previous = unit(previous);
    let bass = unit(bass);
    let ignites = bass > IGNITE_BASS[c] && unit(rms) > IGNITE_RMS[c];
    let holds = previous >= 0.5 && bass >= HOLD_BASS[c];
    let lit = ignites || holds;
    let (target, tau) = if lit { (1.0, 0.05) } else { (0.0, 0.3) };
    unit(previous + (target - previous) * approach(seconds(delta_seconds), tau))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hostile_inputs_stay_finite_and_bounded() {
        let inputs = [
            f32::NAN,
            f32::INFINITY,
            f32::NEG_INFINITY,
            -100.0,
            0.0,
            0.5,
            1.0,
            100.0,
        ];
        for input in inputs {
            assert!((0.12..=1.22).contains(&aperture(input)));
            assert!((0.72..=1.3).contains(&core_scale(input)));
            assert!((0.15..=1.25).contains(&radiance(input)));
            for previous in inputs {
                for delta in inputs {
                    for tau in inputs {
                        assert!((0.0..=1.0).contains(&smooth(previous, input, delta, tau)));
                    }
                }
            }
        }
    }

    fn replay(hz: u32) -> f32 {
        (0..hz).fold(0.0, |previous, _| {
            smooth(previous, 0.8, 1.0 / hz as f32, 0.22)
        })
    }

    #[test]
    fn same_duration_matches_across_refresh_rates() {
        assert!((replay(30) - replay(144)).abs() < 1e-5);
        assert_eq!(replay(60), replay(60));
    }

    #[test]
    fn silence_and_zero_time_are_stable() {
        assert_eq!(smooth(0.0, 0.0, 0.016, 0.22), 0.0);
        assert_eq!(smooth(0.4, 1.0, 0.0, 0.22), 0.4);
        assert_eq!(smooth(0.4, 1.0, f32::NAN, 0.22), 0.4);
    }

    #[test]
    fn smoothing_never_overshoots_and_channels_are_independent() {
        let first = smooth(0.0, 1.0, 0.016, 0.22);
        let second = smooth(first, 1.0, 0.016, 0.22);
        assert!(first > 0.0 && second > first && second < 1.0);
        assert_eq!(smooth(0.0, 0.0, 0.016, 0.22), 0.0);
        assert_eq!(first, smooth(0.0, 1.0, 0.016, 0.22));
        assert!(smooth(second, 0.0, 0.016, 0.22) < second);
    }

    // ----- Motor en corte -------------------------------------------------

    const HOSTILE: [f32; 8] = [
        f32::NAN,
        f32::INFINITY,
        f32::NEG_INFINITY,
        -100.0,
        0.0,
        0.5,
        1.0,
        100.0,
    ];
    const DEG: f32 = core::f32::consts::PI / 180.0;
    /// Desfase de la explosión por índice de cilindro (0–3 = cilindros 1–4).
    const FIRING_OFFSET_DEG: [f32; 4] = [0.0, 540.0, 180.0, 360.0];

    fn in_unit(value: f32) -> bool {
        value.is_finite() && (0.0..=1.0).contains(&value)
    }
    fn in_rpm(value: f32) -> bool {
        value.is_finite() && (IDLE_RPM..=MAX_RPM).contains(&value)
    }
    fn in_cycle(value: f32) -> bool {
        value.is_finite() && (0.0..CYCLE).contains(&value)
    }

    #[test]
    fn engine_hostile_inputs_stay_finite_and_bounded() {
        let rpms = [
            f32::NAN,
            f32::INFINITY,
            -1.0,
            0.0,
            900.0,
            7199.0,
            7500.0,
            1e9,
        ];
        let angles = [f32::NAN, f32::NEG_INFINITY, -1.0, 0.0, 6.0, CYCLE, 1e6];
        for a in HOSTILE {
            assert!(in_unit(spark(a)), "spark({a})");
            assert!(in_cycle(crank_seed(a)), "crank_seed({a})");
            for b in HOSTILE {
                for c in HOSTILE {
                    assert!(
                        in_rpm(engine_rpm(a, b, c, 1.0)),
                        "engine_rpm({a}, {b}, {c}, 1.0)"
                    );
                    assert!(in_unit(heat(a, b, c)), "heat({a}, {b}, {c})");
                    assert!(in_unit(combustion(a, b, c)), "combustion({a}, {b}, {c})");
                    for d in HOSTILE {
                        assert!(
                            in_unit(flame(a, b, c, d, 1.0)),
                            "flame({a}, {b}, {c}, {d}, 1.0)"
                        );
                    }
                }
            }
            for previous in rpms {
                assert!(in_rpm(engine_rpm(previous, a, 1.0 / 60.0, 1.0)));
            }
            for angle in angles {
                for rpm in rpms {
                    assert!(
                        in_cycle(crank_advance(angle, rpm, a)),
                        "crank_advance({angle}, {rpm}, {a})"
                    );
                }
            }
        }
        for t in [1e3, 1e6, 3.0e7, -5.0] {
            assert!(in_cycle(crank_seed(t)), "crank_seed({t})");
        }
    }

    #[test]
    fn engine_silence_idles_and_cools() {
        let dt = 1.0 / 60.0;
        let (mut rpm, mut hot, mut fire) = (7000.0, 0.0, 0.0);
        let mut angle = 0.0;
        for frame in 0..600 {
            rpm = engine_rpm(rpm, 0.0, dt, 1.0);
            hot = heat(hot, 0.0, dt);
            fire = flame(fire, 0.0, 0.0, dt, 1.0);
            angle = crank_advance(angle, rpm, dt);
            assert_eq!(spark(0.0), 0.0);
            for cylinder in 0..4 {
                assert_eq!(
                    combustion(angle, cylinder as f32, 0.0),
                    0.0,
                    "frame {frame}"
                );
            }
        }
        assert!((rpm - IDLE_RPM).abs() < 1.0, "rpm {rpm}");
        assert_eq!(hot, 0.0);
        assert_eq!(fire, 0.0);
        // Un motor caliente y con llama se enfría y se apaga en silencio.
        let (mut hot, mut fire) = (1.0, 1.0);
        for _ in 0..600 {
            hot = heat(hot, 0.0, dt);
            fire = flame(fire, 0.0, 0.0, dt, 1.0);
        }
        assert!(hot < 0.5 && hot > 0.0, "heat after 10 s: {hot}");
        assert!(fire < 1e-3, "flame after 10 s: {fire}");
        for _ in 0..3000 {
            hot = heat(hot, 0.0, dt);
        }
        assert!(hot < 1e-3, "heat after 60 s: {hot}");
    }

    #[test]
    fn engine_zero_time_changes_nothing() {
        assert_eq!(engine_rpm(3000.0, 1.0, 0.0, 1.0), 3000.0);
        assert_eq!(engine_rpm(3000.0, 1.0, f32::NAN, 1.0), 3000.0);
        assert_eq!(heat(0.4, 1.0, 0.0), 0.4);
        assert_eq!(flame(0.4, 1.0, 1.0, 0.0, 1.0), 0.4);
        assert_eq!(crank_advance(1.0, 5000.0, 0.0), 1.0);
    }

    /// 1 s con `rms = 0.6` y 1 s de silencio a `hz` frames por segundo.
    fn replay_engine(hz: u32) -> (f32, f32, f32, f32) {
        let dt = 1.0 / hz as f32;
        let (mut rpm, mut hot, mut fire, mut angle) = (IDLE_RPM, 0.0, 0.0, 0.0);
        for frame in 0..2 * hz {
            let loud = frame < hz;
            let rms = if loud { 0.6 } else { 0.0 };
            let bass = if loud { 0.9 } else { 0.0 };
            rpm = engine_rpm(rpm, rms, dt, 1.0);
            hot = heat(hot, rms, dt);
            fire = flame(fire, bass, rms, dt, 1.0);
            angle = crank_advance(angle, 2000.0, dt);
        }
        (rpm, hot, fire, angle)
    }

    #[test]
    fn engine_is_frame_rate_independent() {
        let slow = replay_engine(30);
        let fast = replay_engine(144);
        assert!((slow.0 - fast.0).abs() < 1.0, "rpm {slow:?} vs {fast:?}"); // 1 rpm ≈ 1e-3 relativo
        assert!((slow.1 - fast.1).abs() < 1e-3, "heat {slow:?} vs {fast:?}");
        assert!((slow.2 - fast.2).abs() < 1e-3, "flame {slow:?} vs {fast:?}");
        // Distancia circular: 2 s a 2000 rpm ≈ 16.76 rad, que se envuelve a ≈4.19 rad.
        let gap = (slow.3 - fast.3).abs();
        assert!(gap.min(CYCLE - gap) < 1e-3, "angle {slow:?} vs {fast:?}");
        // Durante el tramo fuerte se nota: el calor ha subido y las rpm también.
        let mut rpm = IDLE_RPM;
        let mut hot = 0.0;
        for _ in 0..60 {
            rpm = engine_rpm(rpm, 0.6, 1.0 / 60.0, 1.0);
            hot = heat(hot, 0.6, 1.0 / 60.0);
        }
        assert!(rpm > 4500.0, "rpm tras 1 s fuerte: {rpm}");
        assert!(hot > 0.05 && hot < 0.25, "heat tras 1 s: {hot}");
    }

    #[test]
    fn engine_replays_bit_for_bit() {
        let run = || {
            let mut out = [0u32; 5];
            let (mut rpm, mut hot, mut fire, mut angle) = (IDLE_RPM, 0.0, 0.0, crank_seed(12.5));
            for frame in 0..500 {
                let x = ((frame * 37) % 100) as f32 / 100.0;
                let dt = 1.0 / (30 + frame % 115) as f32;
                rpm = engine_rpm(rpm, x, dt, 1.0);
                hot = heat(hot, x, dt);
                fire = flame(fire, 1.0 - x, x, dt, 1.0);
                angle = crank_advance(angle, rpm, dt);
                out[4] = out[4].wrapping_add(combustion(angle, (frame % 4) as f32, x).to_bits());
            }
            out[..4].copy_from_slice(&[
                rpm.to_bits(),
                hot.to_bits(),
                fire.to_bits(),
                angle.to_bits(),
            ]);
            out
        };
        let first = run();
        assert!(
            first[..4]
                .iter()
                .all(|bits| f32::from_bits(*bits).is_finite())
        );
        assert_eq!(first, run());
    }

    #[test]
    fn engine_rpm_rises_fast_and_falls_slowly() {
        let dt = 1.0 / 60.0;
        let mut up = IDLE_RPM;
        for _ in 0..15 {
            up = engine_rpm(up, 0.6, dt, 1.0); // 0.25 s ≈ una constante de tiempo
        }
        let rise = (up - IDLE_RPM) / (4860.0 - IDLE_RPM);
        assert!((rise - 0.632).abs() < 0.05, "subida en 0.25 s: {rise}");
        let mut down = 4860.0;
        for _ in 0..15 {
            down = engine_rpm(down, 0.0, dt, 1.0);
        }
        let fall = (4860.0 - down) / (4860.0 - IDLE_RPM);
        assert!(fall < 0.35 && fall > 0.15, "bajada en 0.25 s: {fall}");
    }

    #[test]
    fn engine_limiter_bounces_near_7200() {
        let dt = 1.0 / 60.0;
        let mut rpm = IDLE_RPM;
        let (mut low, mut high) = (f32::MAX, f32::MIN);
        for frame in 0..600 {
            rpm = engine_rpm(rpm, 1.0, dt, 1.0);
            assert!(rpm <= MAX_RPM, "frame {frame}: {rpm}");
            if frame >= 120 {
                low = low.min(rpm);
                high = high.max(rpm);
            }
        }
        assert!(high <= LIMITER_RPM + 1.0, "pico {high}");
        assert!(high > 7100.0, "no llega al limitador: {high}");
        assert!(low < 7050.0 && low > 6800.0, "no rebota ≈250 rpm: {low}");
    }

    #[test]
    fn crank_advance_uses_media_time_and_rejects_discontinuities() {
        let one_second = (0..60).fold(0.0, |angle, _| crank_advance(angle, 900.0, 1.0 / 60.0));
        let expected = 900.0 / 60.0 * core::f32::consts::TAU * VISUAL_SCALE;
        assert!(
            (one_second - expected).abs() < 1e-3,
            "{one_second} vs {expected}"
        );
        let a = crank_advance(1.0, 1800.0, 0.02) - 1.0;
        let b = crank_advance(1.0, 900.0, 0.02) - 1.0;
        assert!(a > 0.0 && (a - 2.0 * b).abs() < 1e-5, "proporcional a rpm");
        for bad in [-0.01, f32::NAN, f32::INFINITY, f32::NEG_INFINITY, 0.26, 5.0] {
            assert_eq!(crank_advance(2.0, 5000.0, bad), 2.0, "media_delta {bad}");
        }
        // 7500 rpm durante 0.1 s avanzan π rad: desde CYCLE − 0.01 se envuelve a ≈π − 0.01.
        let wrapped = crank_advance(CYCLE - 0.01, MAX_RPM, 0.1);
        let expected = core::f32::consts::PI - 0.01;
        assert!(
            in_cycle(wrapped) && (wrapped - expected).abs() < 1e-3,
            "envuelve: {wrapped}"
        );
    }

    #[test]
    fn crank_seed_is_deterministic() {
        assert_eq!(crank_seed(0.0), 0.0);
        assert_eq!(crank_seed(f32::NAN), 0.0);
        assert_eq!(crank_seed(7.3).to_bits(), crank_seed(7.3).to_bits());
        let expected = (1.0_f32 * IDLE_TURNS_PER_S * core::f32::consts::TAU) % CYCLE;
        assert!((crank_seed(1.0) - expected).abs() < 1e-5);
        assert!(crank_seed(1.0) != crank_seed(2.0));
    }

    #[test]
    fn combustion_follows_firing_order_1_3_4_2() {
        let mut peaks = [0usize; 4];
        let mut best = [f32::MIN; 4];
        for step in 0..720 {
            let angle = step as f32 * DEG;
            let mut strong = 0;
            for cylinder in 0..4 {
                let value = combustion(angle, cylinder as f32, 1.0);
                if value > best[cylinder] {
                    best[cylinder] = value;
                    peaks[cylinder] = step;
                }
                if value > 0.5 {
                    strong += 1;
                }
            }
            assert!(strong <= 1, "dos cilindros fuertes a la vez en {step}°");
        }
        // Índices 0–3 = cilindros 1–4: picos en 0°, 540°, 180°, 360° → orden 1‑3‑4‑2.
        assert_eq!(peaks, [0, 540, 180, 360]);
        for (cylinder, offset) in FIRING_OFFSET_DEG.iter().enumerate() {
            let c = cylinder as f32;
            let at = |deg: f32| combustion((offset + deg).rem_euclid(720.0) * DEG, c, 1.0);
            assert!(
                (at(0.0) - 1.0).abs() < 1e-3,
                "pico del cilindro {}",
                cylinder + 1
            );
            assert!(at(10.0) > 0.4, "destello visible tras el PMS");
            assert!(at(60.0) < 0.1, "caída en ≈60°");
            assert!(at(-5.0) < 0.01, "nada antes del PMS");
        }
    }

    #[test]
    fn combustion_scales_with_bass_nonlinearly_and_validates_cylinder() {
        assert_eq!(combustion(0.0, 0.0, 0.0), 0.0);
        let half = combustion(0.0, 0.0, 0.5);
        assert!(half > 0.0 && half < 0.45, "curva convexa: {half}");
        assert!(combustion(0.0, 0.0, 0.8) > half);
        for bad in [4.0, -1.0, 0.5, 3.5, f32::NAN, f32::INFINITY] {
            assert_eq!(combustion(0.0, bad, 1.0), 0.0, "cylinder {bad}");
        }
    }

    #[test]
    fn spark_has_threshold_and_nonlinear_curve() {
        assert_eq!(spark(0.0), 0.0);
        assert_eq!(spark(0.1), 0.0);
        assert_eq!(spark(0.15), 0.0);
        assert!((spark(1.0) - 1.0).abs() < 1e-4);
        assert!(spark(0.2) > 0.0);
        let mut previous = 0.0;
        for step in 0..=100 {
            let value = spark(step as f32 / 100.0);
            assert!(value >= previous, "monótona en {step}");
            previous = value;
        }
        assert!((spark(0.575) - 0.5).abs() > 0.05, "no lineal");
    }

    #[test]
    fn heat_is_slow_and_asymmetric() {
        let dt = 1.0 / 60.0;
        let warm = (0..240).fold(0.0, |h, _| heat(h, 1.0, dt)); // 4 s
        assert!((warm - 0.632).abs() < 0.03, "4 s calentando: {warm}");
        let cool = (0..480).fold(1.0, |h, _| heat(h, 0.0, dt)); // 8 s
        assert!((cool - 0.368).abs() < 0.03, "8 s enfriando: {cool}");
    }

    #[test]
    fn flame_has_hysteresis_and_does_not_flicker() {
        let dt = 1.0 / 60.0;
        // Dentro de la banda, sin haber encendido: sigue apagada.
        let idle = (0..120).fold(0.0, |f, _| flame(f, 0.65, 0.8, dt, 1.0));
        assert_eq!(idle, 0.0);
        // Graves altos pero poca energía total: no enciende.
        let weak = (0..120).fold(0.0, |f, _| flame(f, 0.9, 0.3, dt, 1.0));
        assert_eq!(weak, 0.0);
        // Enciende rápido.
        let mut fire = (0..30).fold(0.0, |f, _| flame(f, 0.9, 0.8, dt, 1.0));
        assert!(fire > 0.9, "ataque: {fire}");
        // Oscilar entre 0.6 y 0.7 no la apaga ni la hace parpadear.
        for frame in 0..120 {
            let bass = if frame % 2 == 0 { 0.6 } else { 0.7 };
            fire = flame(fire, bass, 0.8, dt, 1.0);
            assert!(fire > 0.9, "parpadeo en el frame {frame}: {fire}");
        }
        // Por debajo de 0.55 se apaga con caída ≈0.3 s.
        let after_03 = (0..18).fold(fire, |f, _| flame(f, 0.5, 0.8, dt, 1.0));
        assert!(
            after_03 > 0.25 && after_03 < 0.5,
            "caída en 0.3 s: {after_03}"
        );
        let off = (0..90).fold(fire, |f, _| flame(f, 0.5, 0.8, dt, 1.0));
        assert!(off < 0.01, "apagada tras 1.5 s: {off}");
    }

    #[test]
    fn crank_sync_snaps_to_the_nearest_power_stroke_and_fires_it() {
        for step in 0..720 {
            let angle = step as f32 * DEG;
            let synced = crank_sync(angle, 1.0);
            assert!(in_cycle(synced), "{synced}");
            // Salto mínimo: nunca más de 90° (± redondeo).
            let jump = (synced - angle).rem_euclid(CYCLE);
            let jump = jump.min(CYCLE - jump);
            assert!(
                jump <= 90.0 * DEG + SYNC_LEAD + 1e-4,
                "{step}°: salto {jump}"
            );
            // El cilindro que toca explota con el ataque.
            let strongest = (0..4)
                .map(|c| combustion(synced, c as f32, 1.0))
                .fold(0.0, f32::max);
            assert!(strongest > 0.85, "{step}°: combustión {strongest}");
            // Idempotente: anclar dos veces no mueve más el cigüeñal.
            assert!((crank_sync(synced, 1.0) - synced).abs() < 1e-5, "{step}°");
        }
        // Cerca del final del ciclo se envuelve al PMS del cilindro 1 (0°).
        assert!((crank_sync(CYCLE - 0.01, 1.0) - SYNC_LEAD).abs() < 1e-5);
    }

    #[test]
    fn crank_sync_without_onset_or_with_hostile_inputs_is_safe() {
        for onset in [0.0, 0.49, -1.0, f32::NAN, f32::NEG_INFINITY] {
            assert_eq!(crank_sync(1.234, onset), 1.234, "onset {onset}");
        }
        for angle in HOSTILE {
            for onset in HOSTILE {
                assert!(in_cycle(crank_sync(angle, onset)), "{angle}, {onset}");
            }
        }
        assert_eq!(crank_sync(f32::NAN, 0.0), 0.0);
    }

    #[test]
    fn character_changes_rise_and_flame_and_is_validated() {
        let dt = 1.0 / 60.0;
        let rise =
            |character: f32| (0..15).fold(IDLE_RPM, |r, _| engine_rpm(r, 0.6, dt, character));
        assert!(
            rise(0.0) < rise(1.0) && rise(1.0) < rise(2.0),
            "Tranquilo < Deportivo < Carreras"
        );
        // Bajar sigue igual de lento en los tres caracteres.
        let fall = |character: f32| (0..15).fold(4860.0, |r, _| engine_rpm(r, 0.0, dt, character));
        assert_eq!(fall(0.0), fall(2.0));
        // Con graves 0.7 y RMS 0.5 solo Carreras enciende la llama.
        let fire = |character: f32| (0..30).fold(0.0, |f, _| flame(f, 0.7, 0.5, dt, character));
        assert_eq!(fire(0.0), 0.0);
        assert_eq!(fire(1.0), 0.0);
        assert!(fire(2.0) > 0.9);
        // Valores no válidos se tratan como Deportivo, bit a bit.
        for bad in [f32::NAN, f32::INFINITY, -1.0, 1.5, 3.0, 100.0] {
            assert_eq!(rise(bad).to_bits(), rise(1.0).to_bits(), "character {bad}");
            assert_eq!(
                flame(0.6, 0.6, 0.5, dt, bad).to_bits(),
                flame(0.6, 0.6, 0.5, dt, 1.0).to_bits()
            );
        }
    }
}
