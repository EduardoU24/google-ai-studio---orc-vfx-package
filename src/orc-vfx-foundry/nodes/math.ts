import {
  Fn,
  Loop,
  PI,
  TWO_PI,
  abs,
  atan,
  clamp,
  cos,
  dot,
  float,
  floor,
  fract,
  int,
  length,
  max,
  min,
  mix,
  sin,
  smoothstep,
  sqrt,
  vec2,
  vec3,
} from 'three/tsl';
import type { TslFloat, TslVec2 } from './types';

export const hash11 = Fn(([p]: [TslFloat]) => {
  const x = fract(p.mul(0.1031));
  const y = x.mul(x.add(33.33));
  return fract(y.mul(x.add(y)));
}).setLayout({
  name: 'orc_hash11',
  type: 'float',
  inputs: [{ name: 'p', type: 'float' }],
});

/**
 * Pure-ALU Dave Hoskins 2D->1D hash (zero sin() transcendental ops, deterministic in WebGPU/WGSL).
 */
export const hash21 = Fn(([p]: [TslVec2]) => {
  const p3 = fract(vec3(p.x, p.y, p.x).mul(0.1031));
  const d = dot(p3, vec3(p3.y, p3.z, p3.x).add(33.33));
  return fract(p3.x.add(p3.y).mul(p3.z.add(d)));
}).setLayout({
  name: 'orc_hash21',
  type: 'float',
  inputs: [{ name: 'p', type: 'vec2' }],
});

export const valueNoise2D = Fn(([p]: [TslVec2]) => {
  const i = floor(p);
  const f = fract(p);
  const u = f.mul(f).mul(float(3).sub(f.mul(2)));

  const a = hash21(i);
  const b = hash21(i.add(vec2(1, 0)));
  const c = hash21(i.add(vec2(0, 1)));
  const d = hash21(i.add(vec2(1, 1)));

  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}).setLayout({
  name: 'orc_value_noise_2d',
  type: 'float',
  inputs: [{ name: 'p', type: 'vec2' }],
});

/**
 * Fast variable-octave fBm (capped at 3 octaves for high fragment throughput in WebGPU/TSL).
 */
export const fbm2D = Fn(([p, octavesFloat]: [TslVec2, TslFloat]) => {
  const acc = float(0).toVar();
  const amp = float(0.55).toVar();
  const freq = float(1).toVar();
  const norm = float(0.0001).toVar();
  const count = int(clamp(octavesFloat, float(1), float(3)));

  Loop({ start: int(0), end: count, type: 'int' }, () => {
    acc.addAssign(valueNoise2D(p.mul(freq)).mul(amp));
    norm.addAssign(amp);
    freq.mulAssign(2.07);
    amp.mulAssign(0.5);
  });

  return acc.div(norm);
}).setLayout({
  name: 'orc_fbm_2d',
  type: 'float',
  inputs: [
    { name: 'p', type: 'vec2' },
    { name: 'octavesFloat', type: 'float' },
  ],
});

export const ridgedNoise2D = Fn(([p, octavesFloat]: [TslVec2, TslFloat]) => {
  const acc = float(0).toVar();
  const amp = float(0.58).toVar();
  const freq = float(1).toVar();
  const norm = float(0.0001).toVar();
  const count = int(clamp(octavesFloat, float(1), float(3)));

  Loop({ start: int(0), end: count, type: 'int' }, () => {
    const n = valueNoise2D(p.mul(freq));
    const ridge = float(1).sub(abs(n.mul(2).sub(1)));
    acc.addAssign(ridge.mul(ridge).mul(amp));
    norm.addAssign(amp);
    freq.mulAssign(2.15);
    amp.mulAssign(0.5);
  });

  return acc.div(norm);
}).setLayout({
  name: 'orc_ridged_noise_2d',
  type: 'float',
  inputs: [
    { name: 'p', type: 'vec2' },
    { name: 'octavesFloat', type: 'float' },
  ],
});

/**
 * Fast cellular / Worley distance noise using squared distances inside the 3x3 loop
 * (single sqrt() at exit instead of 9 per-pixel sqrt() ops).
 */
export const cellularNoise2D = Fn(([p]: [TslVec2]) => {
  const n = floor(p);
  const f = fract(p);
  const minDistSq = float(2.0).toVar();

  Loop({ start: int(-1), end: int(2), type: 'int' }, ({ i }) => {
    Loop({ start: int(-1), end: int(2), type: 'int' }, ({ i: j }) => {
      const g = vec2(float(i), float(j));
      const cell = n.add(g);
      const p3 = fract(vec3(cell.x, cell.y, cell.x).mul(vec3(0.1031, 0.1030, 0.0973)));
      const d = dot(p3, vec3(p3.y, p3.z, p3.x).add(33.33));
      const rx = fract(p3.x.add(p3.y).mul(p3.z.add(d)));
      const ry = fract(p3.x.add(p3.z).mul(p3.y.add(d)));
      const diff = g.add(vec2(rx, ry)).sub(f);
      const distSq = dot(diff, diff);
      minDistSq.assign(min(minDistSq, distSq));
    });
  });

  return clamp(sqrt(minDistSq), float(0), float(1));
}).setLayout({
  name: 'orc_cellular_noise_2d',
  type: 'float',
  inputs: [{ name: 'p', type: 'vec2' }],
});

export const polarCoords = Fn(([p]: [TslVec2]) => {
  const r = length(p);
  const angle = atan(p.y, p.x);
  const unitAngle = angle.add(PI).div(TWO_PI);
  return vec2(r, unitAngle);
}).setLayout({
  name: 'orc_polar_coords',
  type: 'vec2',
  inputs: [{ name: 'p', type: 'vec2' }],
});

export const sdCircle = Fn(([p, radius]: [TslVec2, TslFloat]) => {
  return length(p).sub(radius);
}).setLayout({
  name: 'orc_sd_circle',
  type: 'float',
  inputs: [
    { name: 'p', type: 'vec2' },
    { name: 'radius', type: 'float' },
  ],
});

export const sdRing = Fn(([p, radius, halfWidth]: [TslVec2, TslFloat, TslFloat]) => {
  return abs(length(p).sub(radius)).sub(halfWidth);
}).setLayout({
  name: 'orc_sd_ring',
  type: 'float',
  inputs: [
    { name: 'p', type: 'vec2' },
    { name: 'radius', type: 'float' },
    { name: 'halfWidth', type: 'float' },
  ],
});

export const sdBox2D = Fn(([p, halfSize]: [TslVec2, TslVec2]) => {
  const q = abs(p).sub(halfSize);
  return length(max(q, vec2(0, 0))).add(min(max(q.x, q.y), float(0)));
}).setLayout({
  name: 'orc_sd_box_2d',
  type: 'float',
  inputs: [
    { name: 'p', type: 'vec2' },
    { name: 'halfSize', type: 'vec2' },
  ],
});

export const sdCone2D = Fn(([p, halfAngle, maxLen]: [TslVec2, TslFloat, TslFloat]) => {
  const r = length(p);
  const ang = abs(atan(p.x, max(p.y, float(0.0001))));
  const outsideAngle = ang.sub(halfAngle).mul(max(r, float(0.2)));
  const outsideLen = r.sub(maxLen);
  const behindOrigin = float(0).sub(p.y);
  return max(max(outsideAngle, outsideLen), behindOrigin);
}).setLayout({
  name: 'orc_sd_cone_2d',
  type: 'float',
  inputs: [
    { name: 'p', type: 'vec2' },
    { name: 'halfAngle', type: 'float' },
    { name: 'maxLen', type: 'float' },
  ],
});

export const softstep = Fn(([edge, feather, value]: [TslFloat, TslFloat, TslFloat]) => {
  const half = max(feather, float(0.001));
  return float(1).sub(smoothstep(edge.sub(half), edge.add(half), value));
}).setLayout({
  name: 'orc_softstep',
  type: 'float',
  inputs: [
    { name: 'edge', type: 'float' },
    { name: 'feather', type: 'float' },
    { name: 'value', type: 'float' },
  ],
});

export const dissolveMask = Fn(([mask, noise, erosion, softness]: [TslFloat, TslFloat, TslFloat, TslFloat]) => {
  const feather = max(softness, float(0.02));
  const cut = smoothstep(erosion.sub(feather), erosion.add(feather), noise.mul(0.75).add(mask.mul(0.55)));
  return clamp(mask.mul(cut), float(0), float(1));
}).setLayout({
  name: 'orc_dissolve_mask',
  type: 'float',
  inputs: [
    { name: 'mask', type: 'float' },
    { name: 'noise', type: 'float' },
    { name: 'erosion', type: 'float' },
    { name: 'softness', type: 'float' },
  ],
});

/**
 * Exact 2D signed distance to a line segment AB (used for crisp calligraphic rune strokes).
 */
const sdSegment2D = Fn(([p, a, b]: [TslVec2, TslVec2, TslVec2]) => {
  const pa = p.sub(a);
  const ba = b.sub(a);
  const h = clamp(dot(pa, ba).div(max(dot(ba, ba), float(0.0001))), float(0), float(1));
  return length(pa.sub(ba.mul(h)));
}).setLayout({
  name: 'orc_sd_segment_2d',
  type: 'float',
  inputs: [
    { name: 'p', type: 'vec2' },
    { name: 'a', type: 'vec2' },
    { name: 'b', type: 'vec2' },
  ],
});

/**
 * Exact straight-edge equilateral triangle distance (radius = circumradius).
 */
const sdEquilateralTriangle = Fn(([p, radius]: [TslVec2, TslFloat]) => {
  const d0 = p.y.negate().sub(radius.mul(0.5));
  const d1 = p.x.mul(0.8660254).add(p.y.mul(0.5)).sub(radius.mul(0.5));
  const d2 = p.x.mul(-0.8660254).add(p.y.mul(0.5)).sub(radius.mul(0.5));
  return max(max(d0, d1), d2);
}).setLayout({
  name: 'orc_sd_eq_triangle',
  type: 'float',
  inputs: [
    { name: 'p', type: 'vec2' },
    { name: 'radius', type: 'float' },
  ],
});

/**
 * Intricate multi-layered Hermetic / Arcane Astrolabe Sigil SDF:
 * - Outer double-bezel hairline rings + 72-tick degree dial + 12 cardinal diamonds
 * - Counter-rotating 24-cell multi-stroke Elder-Futhark calligraphic rune script band
 * - Straight-edge dual equilateral triangle Hexagram + 6 orbital vertex medallions
 * - Counter-rotating inner octagram compass + delicate 8-point sanctuary star
 */
export const runeSigilPattern = Fn(([p, phase]: [TslVec2, TslFloat]) => {
  // Primary slow clockwise rotation
  const c1 = cos(phase);
  const s1 = sin(phase);
  const p1 = vec2(p.x.mul(c1).sub(p.y.mul(s1)), p.x.mul(s1).add(p.y.mul(c1)));

  // Counter-rotating inner filigree & rune script
  const p2Ang = phase.mul(-0.65);
  const c2 = cos(p2Ang);
  const s2 = sin(p2Ang);
  const p2 = vec2(p.x.mul(c2).sub(p.y.mul(s2)), p.x.mul(s2).add(p.y.mul(c2)));

  const r = length(p);
  const ang1 = atan(p1.y, p1.x);
  // Derive counter-rotating angle algebraically (saves 1 expensive atan2 per pixel)
  const ang2Unit = fract(ang1.sub(phase.mul(1.65)).add(PI).div(TWO_PI));

  // 1. Crisp double-hairline outer bezel + astrolabe graduation ticks
  const bezelOuter = softstep(float(0.0065), float(0.004), abs(r.sub(0.955)));
  const bezelInner = softstep(float(0.0055), float(0.0038), abs(r.sub(0.892)));
  const tickBand = smoothstep(float(0.895), float(0.903), r).mul(
    float(1).sub(smoothstep(float(0.945), float(0.953), r)),
  );
  const ang1Unit = ang1.add(PI).div(TWO_PI);
  const tickAngle = fract(ang1Unit.mul(72.0)).sub(0.5);
  const microTicks = tickBand.mul(softstep(float(0.11), float(0.06), abs(tickAngle)));

  // 12 cardinal diamond index markers on outer bezel (polar chord avoids cos/sin per pixel)
  const a12 = fract(ang1Unit.mul(12.0)).sub(0.5).mul(TWO_PI.div(12.0));
  const cardinalDiamonds = softstep(
    float(0.022),
    float(0.005),
    abs(r.sub(0.923)).add(abs(a12.mul(r))),
  );

  // 2. Counter-rotating 24-cell calligraphic Elder-Futhark / Hermetic rune ring (r in [0.71, 0.87])
  const uAngle = ang2Unit.mul(24.0);
  const cellIdx = floor(uAngle);
  const gx = fract(uAngle).sub(0.5).mul(2.0); // [-1, 1] across glyph cell width
  const gy = r.sub(0.79).div(0.072); // [-1, 1] across radial band height
  const gp = vec2(gx, gy);
  const inRuneBand = smoothstep(float(0.705), float(0.718), r).mul(
    float(1).sub(smoothstep(float(0.862), float(0.876), r)),
  );

  // Deterministic per-cell stroke selection (4 independent hash bits -> crisp varied angular glyphs)
  const h0 = hash11(cellIdx.add(1.3));
  const h1 = hash11(cellIdx.add(19.7));
  const h2 = hash11(cellIdx.add(53.1));
  const h3 = hash11(cellIdx.add(91.9));

  const dStem = sdSegment2D(gp, vec2(0.0, -0.72), vec2(0.0, 0.72));
  const dUpperDiag = sdSegment2D(gp, vec2(0.0, 0.12), vec2(0.52, 0.68));
  const dLowerDiag = sdSegment2D(gp, vec2(-0.48, -0.64), vec2(0.0, -0.06));
  const dCross = sdSegment2D(gp, vec2(-0.46, 0.18), vec2(0.46, -0.22));
  const dChevron = sdSegment2D(gp, vec2(-0.48, 0.62), vec2(0.42, 0.15));

  const wStroke = float(0.09);
  const fStroke = float(0.055);
  const sStem = softstep(wStroke, fStroke, dStem).mul(smoothstep(float(0.15), float(0.25), h0));
  const sUpper = softstep(wStroke, fStroke, dUpperDiag).mul(smoothstep(float(0.32), float(0.42), h1));
  const sLower = softstep(wStroke, fStroke, dLowerDiag).mul(smoothstep(float(0.38), float(0.48), h2));
  const sCross = softstep(wStroke, fStroke, dCross).mul(smoothstep(float(0.45), float(0.55), h3));
  const sChev = softstep(wStroke, fStroke, dChevron).mul(smoothstep(float(0.5), float(0.6), fract(h1.add(h2))));

  const runeGlyphs = clamp(
    max(max(max(sStem, sUpper), max(sLower, sCross)), sChev),
    float(0),
    float(1),
  ).mul(inRuneBand);

  // 3. Double inner ring frame + 6 orbital vertex medallions (polar chord avoids cos/sin per pixel)
  const midRingOuter = softstep(float(0.006), float(0.004), abs(r.sub(0.692)));
  const midRingInner = softstep(float(0.0045), float(0.0035), abs(r.sub(0.654)));

  const a6 = fract(ang1Unit.mul(6.0)).sub(0.5).mul(TWO_PI.div(6.0));
  const nodeDist = length(vec2(r.sub(0.672), a6.mul(r)));
  const nodeRing = softstep(float(0.006), float(0.004), abs(nodeDist.sub(0.056)));
  const nodePip = softstep(float(0.02), float(0.006), nodeDist);

  // 4. Exact straight-edge Hexagram (two opposing inscribed equilateral triangles)
  const triA = abs(sdEquilateralTriangle(p1, float(0.662)));
  const triB = abs(sdEquilateralTriangle(vec2(p1.x, p1.y.negate()), float(0.662)));
  const hexagram = max(
    softstep(float(0.0065), float(0.004), triA),
    softstep(float(0.0065), float(0.004), triB),
  );

  // 5. Counter-rotating inner octagram (two 45-degree rotated inscribed squares)
  const sqA = abs(sdBox2D(p2, vec2(0.32, 0.32)));
  const p2Rot45 = vec2(p2.x.add(p2.y), p2.y.sub(p2.x)).mul(0.70710678);
  const sqB = abs(sdBox2D(p2Rot45, vec2(0.32, 0.32)));
  const octagram = max(
    softstep(float(0.0055), float(0.0038), sqA),
    softstep(float(0.0055), float(0.0038), sqB),
  );

  // 6. Central sanctuary ring + delicate 8-point compass rays + tiny focus pip
  const coreRing = softstep(float(0.0055), float(0.0038), abs(r.sub(0.24)));
  const rayMask = smoothstep(float(0.06), float(0.11), r).mul(
    float(1).sub(smoothstep(float(0.43), float(0.47), r)),
  );
  const rayAngle = fract(ang1.add(PI).div(TWO_PI).mul(8.0)).sub(0.5);
  const compassRays = rayMask.mul(softstep(float(0.025), float(0.015), abs(rayAngle))).mul(0.72);
  const centerCore = softstep(float(0.048), float(0.016), r);

  // Subtle restrained arcane veil so dark wet cobblestones remain clearly legible underneath
  const ambientVeil = smoothstep(float(0.95), float(0.15), r).mul(0.055);
  const ringHalo = softstep(float(0.055), float(0.04), abs(r.sub(0.892))).mul(0.14);

  const lineWork = max(
    max(max(bezelOuter, bezelInner), max(microTicks.mul(0.75), cardinalDiamonds.mul(0.95))),
    max(
      max(runeGlyphs.mul(0.96), max(midRingOuter, midRingInner.mul(0.8))),
      max(
        max(nodeRing.mul(0.92), nodePip),
        max(max(hexagram.mul(0.92), octagram.mul(0.82)), max(coreRing.mul(0.88), max(compassRays, centerCore))),
      ),
    ),
  );

  return clamp(max(lineWork, ambientVeil.add(ringHalo)), float(0), float(1));
}).setLayout({
  name: 'orc_rune_sigil_pattern',
  type: 'float',
  inputs: [
    { name: 'p', type: 'vec2' },
    { name: 'phase', type: 'float' },
  ],
});
