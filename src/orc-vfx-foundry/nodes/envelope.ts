import { Fn, clamp, float, fract, max, select, sin, smoothstep } from 'three/tsl';
import type { IVfxClock, IVfxLifetime, TslFloat } from './types';

// ============================================================================
// DETERMINISTIC CPU TWINS (bit-exact PCG hash & smoothstep envelopes)
// Pure seeded math with zero nondeterministic RNG or wall-clock APIs.
// ============================================================================

export function pcgHash(input: number): number {
  let state = (Math.imul(input | 0, 747796405) + 2891336453) >>> 0;
  const word = Math.imul(((state >>> ((state >>> 28) + 4)) ^ state) >>> 0, 277803737) >>> 0;
  state = ((word >>> 22) ^ word) >>> 0;
  return state;
}

export function seededUnitAt(seed: number, salt: number): number {
  const mixed = pcgHash((Math.floor(seed * 9973) ^ Math.imul(Math.floor(salt * 6131) + 17, 1597334677)) | 0);
  return mixed / 4294967295;
}

export function seededVariationAt(seed: number, salt: number, minVal: number, maxVal: number): number {
  const u = seededUnitAt(seed, salt);
  return minVal + (maxVal - minVal) * u;
}

export function smoothstepCpu(edge0: number, edge1: number, x: number): number {
  const denom = Math.max(edge1 - edge0, 1e-5);
  const t = Math.min(1, Math.max(0, (x - edge0) / denom));
  return t * t * (3 - 2 * t);
}

export interface ILifetimeSnapshot {
  bornAt: number;
  duration: number;
  fadeIn: number;
  hold: number;
  fadeOut: number;
  looping: boolean;
}

/**
 * CPU twin of `normalizedAge`.
 * Notice `rate` scales playback speed only — color and alpha envelopes evaluate cleanly
 * over `[0, 1]` without shifting peak intensity.
 */
export function normalizedAgeAt(
  seconds: number,
  rate: number,
  life: ILifetimeSnapshot,
): number {
  const safeDuration = Math.max(life.duration, 1e-4);
  const safeRate = Math.max(rate, 0);
  const elapsed = (seconds - life.bornAt) * safeRate;
  if (life.looping) {
    const wrapped = ((elapsed % safeDuration) + safeDuration) % safeDuration;
    return wrapped / safeDuration;
  }
  return Math.min(1, Math.max(0, elapsed / safeDuration));
}

/**
 * CPU twin of `stageEnvelope`.
 * Computes smoothstep fade-in -> hold -> fade-out over normalized age `u` in `[0, 1]`.
 */
export function stageEnvelopeAt(
  u: number,
  fadeIn: number,
  hold: number,
  fadeOut: number,
  looping: boolean,
): number {
  if (looping) {
    return 1;
  }
  if (u <= 0 || u >= 1) {
    return 0;
  }
  const fi = Math.max(fadeIn, 1e-4);
  const foStart = Math.min(1 - 1e-4, Math.max(fi, fi + hold));
  const foEnd = Math.min(1, foStart + Math.max(fadeOut, 1e-4));
  const attack = smoothstepCpu(0, fi, u);
  const release = 1 - smoothstepCpu(foStart, foEnd, u);
  return Math.min(1, Math.max(0, attack * release));
}

// ============================================================================
// TSL SHADER NODES (with Fn().setLayout() for clean emitted functions)
// ============================================================================

export const seededUnitFn = Fn(([seed, salt]: [TslFloat, TslFloat]) => {
  const h = sin(seed.mul(12.9898).add(salt.mul(78.233))).mul(43758.5453123);
  return fract(h);
}).setLayout({
  name: 'orc_seeded_unit',
  type: 'float',
  inputs: [
    { name: 'seed', type: 'float' },
    { name: 'salt', type: 'float' },
  ],
});

export function seededUnit(seed: TslFloat, salt: TslFloat): TslFloat {
  return seededUnitFn(seed, salt);
}

export const seededVariationFn = Fn(
  ([seed, salt, minVal, maxVal]: [TslFloat, TslFloat, TslFloat, TslFloat]) => {
    const u = seededUnitFn(seed, salt);
    return minVal.add(maxVal.sub(minVal).mul(u));
  },
).setLayout({
  name: 'orc_seeded_variation',
  type: 'float',
  inputs: [
    { name: 'seed', type: 'float' },
    { name: 'salt', type: 'float' },
    { name: 'minVal', type: 'float' },
    { name: 'maxVal', type: 'float' },
  ],
});

export function seededVariation(
  seed: TslFloat,
  salt: TslFloat,
  minVal: TslFloat,
  maxVal: TslFloat,
): TslFloat {
  return seededVariationFn(seed, salt, minVal, maxVal);
}

export const normalizedAgeFn = Fn(
  ([seconds, rate, bornAt, duration, looping]: [
    TslFloat,
    TslFloat,
    TslFloat,
    TslFloat,
    TslFloat,
  ]) => {
    const safeDur = max(duration, float(0.0001));
    const elapsed = seconds.sub(bornAt).mul(max(rate, float(0)));
    const raw = elapsed.div(safeDur);
    const wrapped = fract(raw);
    const clamped = clamp(raw, float(0), float(1));
    return select(looping.greaterThan(float(0.5)), wrapped, clamped);
  },
).setLayout({
  name: 'orc_normalized_age',
  type: 'float',
  inputs: [
    { name: 'seconds', type: 'float' },
    { name: 'rate', type: 'float' },
    { name: 'bornAt', type: 'float' },
    { name: 'duration', type: 'float' },
    { name: 'looping', type: 'float' },
  ],
});

export function normalizedAge(clock: IVfxClock, lifetime: IVfxLifetime): TslFloat {
  return normalizedAgeFn(
    clock.seconds,
    clock.rate,
    lifetime.bornAt,
    lifetime.duration,
    lifetime.looping,
  );
}

export const stageEnvelopeFn = Fn(
  ([age, fadeIn, hold, fadeOut, looping]: [
    TslFloat,
    TslFloat,
    TslFloat,
    TslFloat,
    TslFloat,
  ]) => {
    const fi = max(fadeIn, float(0.001));
    const foStart = clamp(fi.add(hold), fi, float(0.999));
    const foEnd = clamp(foStart.add(max(fadeOut, float(0.001))), foStart.add(float(0.001)), float(1.0));
    const attack = smoothstep(float(0), fi, age);
    const release = float(1).sub(smoothstep(foStart, foEnd, age));
    const env = clamp(attack.mul(release), float(0), float(1));
    const alive = age.greaterThan(float(0.0001)).and(age.lessThan(float(0.9999)));
    const oneshot = select(alive, env, float(0));
    return select(looping.greaterThan(float(0.5)), float(1), oneshot);
  },
).setLayout({
  name: 'orc_stage_envelope',
  type: 'float',
  inputs: [
    { name: 'age', type: 'float' },
    { name: 'fadeIn', type: 'float' },
    { name: 'hold', type: 'float' },
    { name: 'fadeOut', type: 'float' },
    { name: 'looping', type: 'float' },
  ],
});

export function stageEnvelope(age: TslFloat, lifetime: IVfxLifetime): TslFloat {
  return stageEnvelopeFn(age, lifetime.fadeIn, lifetime.hold, lifetime.fadeOut, lifetime.looping);
}
