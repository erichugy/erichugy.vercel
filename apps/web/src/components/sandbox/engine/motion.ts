/** A value chasing a target as a critically damped spring: it never overshoots a still target, and its velocity never jumps. */
export interface Spring {
  value: number;
  velocity: number;
}

export const createSpring = (value = 0): Spring => ({ value, velocity: 0 });

/**
 * Advances `s` towards `target` with the spring's exact solution, so the
 * motion is the same at any frame rate and stays stable for long frames.
 */
export function stepSpring(s: Spring, target: number, omega: number, dt: number) {
  const offset = s.value - target;
  const c = s.velocity + omega * offset;
  const decay = Math.exp(-omega * dt);
  s.value = target + (offset + c * dt) * decay;
  s.velocity = (s.velocity - omega * c * dt) * decay;
}

/** As `stepSpring`, for an angle: it turns the short way round to `target`. */
export function stepAngleSpring(s: Spring, target: number, omega: number, dt: number) {
  const delta = Math.atan2(Math.sin(target - s.value), Math.cos(target - s.value));
  stepSpring(s, s.value + delta, omega, dt);
}

/** Eases 0..1 with zero speed and zero acceleration at both ends. */
export function smootherstep(t: number) {
  const u = Math.min(1, Math.max(0, t));
  return u * u * u * (u * (u * 6 - 15) + 10);
}

/**
 * How a velocity a motion already had dies away over 0..1 of a new one: it
 * leaves 0 at slope 1, so the speed carries over, and settles back to 0 with
 * neither speed nor acceleration left. It peaks at about 0.2.
 */
export function carry(t: number) {
  const u = Math.min(1, Math.max(0, t));
  const u3 = u * u * u;
  return u - 6 * u3 + 8 * u3 * u - 3 * u3 * u * u;
}
