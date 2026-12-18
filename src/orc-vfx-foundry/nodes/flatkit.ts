import { Fn, clamp, float, floor, max, mix, pow, smoothstep, vec3 } from 'three/tsl';
import type { TslFloat, TslVec3 } from './types';

/**
 * FlatKit-style stylized cel banding (3..5 steps) with soft transition shoulders
 * so stylized VFX stay painterly rather than harsh binary aliasing.
 */
export const celBand = Fn(([value, steps, softness]: [TslFloat, TslFloat, TslFloat]) => {
  const safeSteps = max(steps, float(2));
  const scaled = clamp(value, float(0), float(1)).mul(safeSteps);
  const base = floor(scaled);
  const frac = scaled.sub(base);
  const smoothFrac = smoothstep(float(0.5).sub(softness), float(0.5).add(softness), frac);
  return clamp(base.add(smoothFrac).div(safeSteps), float(0), float(1));
}).setLayout({
  name: 'orc_cel_band',
  type: 'float',
  inputs: [
    { name: 'value', type: 'float' },
    { name: 'steps', type: 'float' },
    { name: 'softness', type: 'float' },
  ],
});

/**
 * Three-stop stylized color ramp: outer edge -> mid energy -> luminous HDR core.
 */
export const tripleRamp = Fn(
  ([edgeColor, midColor, coreColor, t]: [TslVec3, TslVec3, TslVec3, TslFloat]) => {
    const u = clamp(t, float(0), float(1));
    const lower = mix(edgeColor, midColor, smoothstep(float(0), float(0.55), u));
    return mix(lower, coreColor, smoothstep(float(0.45), float(1.0), u));
  },
).setLayout({
  name: 'orc_triple_ramp',
  type: 'vec3',
  inputs: [
    { name: 'edgeColor', type: 'vec3' },
    { name: 'midColor', type: 'vec3' },
    { name: 'coreColor', type: 'vec3' },
    { name: 't', type: 'float' },
  ],
});

export const stylizedCoverage = Fn(([mask, threshold, feather]: [TslFloat, TslFloat, TslFloat]) => {
  const f = max(feather, float(0.015));
  return smoothstep(threshold.sub(f), threshold.add(f), mask);
}).setLayout({
  name: 'orc_stylized_coverage',
  type: 'float',
  inputs: [
    { name: 'mask', type: 'float' },
    { name: 'threshold', type: 'float' },
    { name: 'feather', type: 'float' },
  ],
});

export const fresnelRim = Fn(([ndotv, rimPower]: [TslFloat, TslFloat]) => {
  const inv = clamp(float(1).sub(clamp(ndotv, float(0), float(1))), float(0), float(1));
  return pow(inv, max(rimPower, float(0.5)));
}).setLayout({
  name: 'orc_fresnel_rim',
  type: 'float',
  inputs: [
    { name: 'ndotv', type: 'float' },
    { name: 'rimPower', type: 'float' },
  ],
});

export const hdrCoreBoost = Fn(([baseColor, energyLevel, intensity]: [TslVec3, TslFloat, TslFloat]) => {
  const hot = smoothstep(float(0.68), float(1.0), energyLevel);
  const boost = float(1).add(hot.mul(0.85));
  return baseColor.mul(intensity).mul(boost).add(vec3(hot.mul(0.18).mul(intensity)));
}).setLayout({
  name: 'orc_hdr_core_boost',
  type: 'vec3',
  inputs: [
    { name: 'baseColor', type: 'vec3' },
    { name: 'energyLevel', type: 'float' },
    { name: 'intensity', type: 'float' },
  ],
});
