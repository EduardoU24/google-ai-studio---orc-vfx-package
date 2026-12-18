import * as THREE from 'three/webgpu';
import {
  Fn,
  PI,
  TWO_PI,
  abs,
  attribute,
  cameraPosition,
  cameraProjectionMatrix,
  cameraViewMatrix,
  clamp,
  cos,
  cross,
  float,
  length,
  max,
  mix,
  normalize,
  pow,
  select,
  sin,
  smoothstep,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import {
  EVfxBezierEasing,
  EVfxUsageKind,
  type IVfxUsageConfig,
  type IVfxVec3,
} from '../contracts/types';
import { seededUnitAt, seededVariationAt } from './envelope';
import { getVfxBeamStreakTexture } from './vfxTextures';
import type {
  IVfxBezierBarrageUniforms,
  IVfxClock,
  IVfxLifetime,
  IVfxShapeArgs,
  TslFloat,
  TslVec3,
} from './types';

// ============================================================================
// PURE DETERMINISTIC CPU TWINS (unit-tested & shared by driver multi-cast usage)
// ============================================================================

/**
 * Evaluates controlled Bezier traversal easing in [0, 1] on CPU (exact parity with TSL node).
 */
export function evaluateBezierEasingAt(uRaw: number, easing: EVfxBezierEasing): number {
  const u = Math.min(1, Math.max(0, uRaw));
  switch (easing) {
    case EVfxBezierEasing.Linear:
      return u;
    case EVfxBezierEasing.AnticipateSurge: {
      // Hangs briefly near launch with subtle coil, then surges aggressively into impact
      const slow = u * u * u;
      const fast = u * u * (3 - 2 * u);
      const blend = Math.min(1, Math.max(0, (u - 0.12) / 0.72));
      return slow * (1 - blend) + fast * blend;
    }
    case EVfxBezierEasing.WhipSnap: {
      // Fast initial flare -> brief apex glide -> sharp terminal dive
      const flare = 1 - Math.pow(1 - u, 2.4);
      const dive = Math.pow(u, 2.6);
      const mid = u * u * (3 - 2 * u);
      return flare * (1 - mid) * 0.48 + mid * 0.52 + dive * mid * 0.48;
    }
    case EVfxBezierEasing.EaseInOutCubic:
    default:
      return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
  }
}

/**
 * Evaluates a 3D cubic Bezier position B(t) on CPU.
 */
export function cubicBezierPointAt(
  p0: IVfxVec3,
  p1: IVfxVec3,
  p2: IVfxVec3,
  p3: IVfxVec3,
  tRaw: number,
): IVfxVec3 {
  const t = Math.min(1, Math.max(0, tRaw));
  const mt = 1 - t;
  const mt2 = mt * mt;
  const mt3 = mt2 * mt;
  const t2 = t * t;
  const t3 = t2 * t;

  return {
    x: mt3 * p0.x + 3 * mt2 * t * p1.x + 3 * mt * t2 * p2.x + t3 * p3.x,
    y: mt3 * p0.y + 3 * mt2 * t * p1.y + 3 * mt * t2 * p2.y + t3 * p3.y,
    z: mt3 * p0.z + 3 * mt2 * t * p1.z + 3 * mt * t2 * p2.z + t3 * p3.z,
  };
}

/**
 * Evaluates a 3D cubic Bezier derivative B'(t) on CPU.
 */
export function cubicBezierTangentAt(
  p0: IVfxVec3,
  p1: IVfxVec3,
  p2: IVfxVec3,
  p3: IVfxVec3,
  tRaw: number,
): IVfxVec3 {
  const t = Math.min(1, Math.max(0, tRaw));
  const mt = 1 - t;
  const a = 3 * mt * mt;
  const b = 6 * mt * t;
  const c = 3 * t * t;

  return {
    x: a * (p1.x - p0.x) + b * (p2.x - p1.x) + c * (p3.x - p2.x),
    y: a * (p1.y - p0.y) + b * (p2.y - p1.y) + c * (p3.y - p2.y),
    z: a * (p1.z - p0.z) + b * (p2.z - p1.z) + c * (p3.z - p2.z),
  };
}

export interface IUsageSampleEndpoints {
  position: IVfxVec3;
  target: IVfxVec3;
  delayFrac: number;
}

/**
 * Deterministically computes `(position, target, delayFrac)` samples for any spell usage pattern:
 *  - TargetToTarget: direct caster -> target
 *  - AreaScatter: random uniform floor points inside a disk around target
 *  - OriginSpiral: outward helical spiral winding around caster/origin
 *  - TargetSpiral: inward converging spiral winding around target
 *  - OriginRing: orbital perimeter around caster/origin
 *  - TargetRing: bombardment ring encircling the target floor area
 */
export function evaluateUsageEndpointsAt(
  origin: IVfxVec3,
  target: IVfxVec3,
  usage: IVfxUsageConfig,
  sampleIndex: number,
  sampleCount: number,
  seed: number,
): IUsageSampleEndpoints {
  const count = Math.max(1, Math.floor(sampleCount));
  const frac = count > 1 ? sampleIndex / (count - 1) : 0;
  const radius = Math.max(0.45, usage.areaRadius);
  const turns = Math.max(0.25, usage.spiralTurns);

  switch (usage.kind) {
    case EVfxUsageKind.AreaScatter: {
      // Uniform-in-disk sampling via sqrt(u) so points cover the floor area evenly without center clumping
      const angle = seededVariationAt(seed, sampleIndex * 13 + 7, 0, Math.PI * 2);
      const r = Math.sqrt(seededUnitAt(seed, sampleIndex * 19 + 11)) * radius;
      return {
        position: { ...origin },
        target: {
          x: target.x + Math.cos(angle) * r,
          y: target.y,
          z: target.z + Math.sin(angle) * r,
        },
        delayFrac: frac * 0.42,
      };
    }

    case EVfxUsageKind.OriginSpiral: {
      const angle = frac * Math.PI * 2 * turns + seededVariationAt(seed, 5, 0, Math.PI * 2);
      const r = (0.32 + frac * 0.88) * radius;
      const nextAngle = angle + 0.55;
      const nextR = r + 0.45;
      return {
        position: {
          x: origin.x + Math.cos(angle) * r,
          y: origin.y,
          z: origin.z + Math.sin(angle) * r,
        },
        target: {
          x: origin.x + Math.cos(nextAngle) * nextR,
          y: origin.y,
          z: origin.z + Math.sin(nextAngle) * nextR,
        },
        delayFrac: frac * 0.55,
      };
    }

    case EVfxUsageKind.TargetSpiral: {
      const angle = frac * Math.PI * 2 * turns + seededVariationAt(seed, 17, 0, Math.PI * 2);
      const r = (1.15 - frac * 0.85) * radius;
      return {
        position: { ...origin },
        target: {
          x: target.x + Math.cos(angle) * r,
          y: target.y,
          z: target.z + Math.sin(angle) * r,
        },
        delayFrac: frac * 0.52,
      };
    }

    case EVfxUsageKind.OriginRing: {
      const angle = (sampleIndex / count) * Math.PI * 2 + seededVariationAt(seed, 29, 0, 0.5);
      const innerR = Math.max(0.55, usage.originSpread * 0.85);
      const outerR = radius * 1.1;
      return {
        position: {
          x: origin.x + Math.cos(angle) * innerR,
          y: origin.y,
          z: origin.z + Math.sin(angle) * innerR,
        },
        target: {
          x: origin.x + Math.cos(angle) * outerR,
          y: origin.y,
          z: origin.z + Math.sin(angle) * outerR,
        },
        delayFrac: frac * 0.28,
      };
    }

    case EVfxUsageKind.TargetRing: {
      const angle = (sampleIndex / count) * Math.PI * 2 + seededVariationAt(seed, 43, 0, 0.5);
      return {
        position: { ...origin },
        target: {
          x: target.x + Math.cos(angle) * radius,
          y: target.y,
          z: target.z + Math.sin(angle) * radius,
        },
        delayFrac: frac * 0.34,
      };
    }

    case EVfxUsageKind.TargetToTarget:
    default:
      return {
        position: { ...origin },
        target: { ...target },
        delayFrac: 0,
      };
  }
}

// ============================================================================
// TSL CUBIC BEZIER NODE FUNCTIONS
// ============================================================================

export const cubicBezierPoint = Fn(
  ([p0, p1, p2, p3, tIn]: [TslVec3, TslVec3, TslVec3, TslVec3, TslFloat]): TslVec3 => {
    const t = clamp(tIn, float(0), float(1));
    const mt = float(1).sub(t);
    const mt2 = mt.mul(mt);
    const mt3 = mt2.mul(mt);
    const t2 = t.mul(t);
    const t3 = t2.mul(t);
    return p0
      .mul(mt3)
      .add(p1.mul(mt2.mul(t).mul(3.0)))
      .add(p2.mul(mt.mul(t2).mul(3.0)))
      .add(p3.mul(t3));
  },
).setLayout({
  name: 'orcCubicBezierPoint',
  type: 'vec3',
  inputs: [
    { name: 'p0', type: 'vec3' },
    { name: 'p1', type: 'vec3' },
    { name: 'p2', type: 'vec3' },
    { name: 'p3', type: 'vec3' },
    { name: 'tIn', type: 'float' },
  ],
});

export const cubicBezierTangent = Fn(
  ([p0, p1, p2, p3, tIn]: [TslVec3, TslVec3, TslVec3, TslVec3, TslFloat]): TslVec3 => {
    const t = clamp(tIn, float(0), float(1));
    const mt = float(1).sub(t);
    const a = mt.mul(mt).mul(3.0);
    const b = mt.mul(t).mul(6.0);
    const c = t.mul(t).mul(3.0);
    return p1.sub(p0).mul(a).add(p2.sub(p1).mul(b)).add(p3.sub(p2).mul(c));
  },
).setLayout({
  name: 'orcCubicBezierTangent',
  type: 'vec3',
  inputs: [
    { name: 'p0', type: 'vec3' },
    { name: 'p1', type: 'vec3' },
    { name: 'p2', type: 'vec3' },
    { name: 'p3', type: 'vec3' },
    { name: 'tIn', type: 'float' },
  ],
});

export const evaluateBezierEasing = Fn(([uIn, mode]: [TslFloat, TslFloat]): TslFloat => {
  const u = clamp(uIn, float(0), float(1));

  // 0: EaseInOutCubic
  const lo = u.mul(u).mul(u).mul(4.0);
  const inv = float(-2.0).mul(u).add(2.0);
  const hi = float(1.0).sub(inv.mul(inv).mul(inv).mul(0.5));
  const easeInOut = select(u.lessThan(float(0.5)), lo, hi);

  // 1: AnticipateSurge (coils slowly near origin, then surges rapidly into target)
  const slow = u.mul(u).mul(u);
  const smooth = u.mul(u).mul(float(3.0).sub(u.mul(2.0)));
  const surgeBlend = clamp(u.sub(0.12).div(0.72), float(0), float(1));
  const anticipateSurge = mix(slow, smooth, surgeBlend);

  // 2: WhipSnap (fast launch flare -> mid-arc glide -> terminal snap dive)
  const flare = float(1.0).sub(pow(float(1.0).sub(u), float(2.4)));
  const dive = pow(u, float(2.6));
  const whipSnap = flare.mul(float(1.0).sub(smooth)).mul(0.48).add(smooth.mul(0.52)).add(dive.mul(smooth).mul(0.48));

  return select(
    mode.lessThan(float(0.5)),
    easeInOut,
    select(
      mode.lessThan(float(1.5)),
      anticipateSurge,
      select(mode.lessThan(float(2.5)), whipSnap, u),
    ),
  );
}).setLayout({
  name: 'orcEvaluateBezierEasing',
  type: 'float',
  inputs: [
    { name: 'uIn', type: 'float' },
    { name: 'mode', type: 'float' },
  ],
});

export interface IBezierBarrageUniformOptions {
  width?: number;
  tailLength?: number;
  originSpread?: number;
  curveSpread?: number;
  arcHeight?: number;
  areaRadius?: number;
  spiralTurns?: number;
  usageMode?: EVfxUsageKind;
  easingMode?: EVfxBezierEasing;
  staggerSpan?: number;
}

export function createBezierBarrageUniforms(
  options?: IBezierBarrageUniformOptions,
): IVfxBezierBarrageUniforms {
  const opts = options ?? {};
  return {
    startPos: uniform(new THREE.Vector3(-2, 1.05, 1)),
    endPos: uniform(new THREE.Vector3(2, 0.72, -1)),
    width: uniform(opts.width ?? 0.088),
    tailLength: uniform(opts.tailLength ?? 0.155),
    originSpread: uniform(opts.originSpread ?? 1.05),
    curveSpread: uniform(opts.curveSpread ?? 1.65),
    arcHeight: uniform(opts.arcHeight ?? 1.75),
    areaRadius: uniform(opts.areaRadius ?? 2.35),
    spiralTurns: uniform(opts.spiralTurns ?? 1.4),
    usageMode: uniform(opts.usageMode ?? EVfxUsageKind.TargetToTarget),
    easingMode: uniform(opts.easingMode ?? EVfxBezierEasing.AnticipateSurge),
    staggerSpan: uniform(opts.staggerSpan ?? 0.54),
    activeRatio: uniform(1.0),
    scale: uniform(1.0),
  };
}

/**
 * Shape args for each instanced Bezier missile ribbon + luminous comet spearhead.
 * Samples `vfx-beam-streak.jpg` along every missile's tail so all 180+ missiles stream
 * crisp supersonic plasma wisps & incandescent comet heads in 1 single draw call.
 */
export function bezierBarrageShape(clock?: IVfxClock): IVfxShapeArgs {
  const st = uv();
  const s = st.x; // 0 = tail end, 1 = missile spearhead tip
  const across = st.y.mul(2.0).sub(1.0);
  const acrossDist = abs(across);
  const aSeed = attribute('aSeed', 'float');
  const t = clock ? clock.seconds.mul(clock.motion) : float(0);

  const streak = texture(
    getVfxBeamStreakTexture(),
    vec2(s.mul(1.4).sub(t.mul(2.6)).add(aSeed.mul(3.7)), st.y),
  ).r;

  const headBoost = smoothstep(float(0.76), float(0.95), s);
  const edgeWidth = mix(float(0.78), float(0.98), headBoost);
  const acrossMask = float(1.0).sub(smoothstep(edgeWidth.mul(0.18), edgeWidth, acrossDist));
  const tailFade = smoothstep(float(0.0), float(0.55), s);
  const tipPinch = float(1.0).sub(smoothstep(float(0.92), float(1.0), s));

  const texturedBody = streak.mul(0.95).add(headBoost.mul(0.75)).add(0.15);
  const mask = clamp(acrossMask.mul(texturedBody).mul(tailFade.mul(0.78).add(headBoost.mul(0.48))).mul(tipPinch), float(0), float(1));
  const gradient = clamp(
    float(1.0).sub(acrossDist.mul(0.82)).mul(streak.mul(0.62).add(0.22)).add(headBoost.mul(0.74)),
    float(0),
    float(1),
  );

  return {
    mask,
    gradient,
    domain: vec3(s.mul(4.0), across, s),
  };
}

/**
 * Single-draw GPU-instanced Cubic Bezier Barrage vertex kernel (`EVfxRole.BezierBarrage`).
 * Renders hundreds of simultaneous curved missiles + tapered trails in ONE draw call:
 *  - Randomized initial launch positions near origin (or spiral/ring around origin)
 *  - Randomized dual cubic Bezier control points (P1, P2) per missile
 *  - Selectable easing & controlled traversal along the curve
 *  - Supports all 6 usage modes dynamically via uniforms without recompiling shaders
 */
export function applyBezierBarrageKernel(
  material: THREE.MeshBasicNodeMaterial,
  u: IVfxBezierBarrageUniforms,
  clock: IVfxClock,
  lifetime: IVfxLifetime,
  age: TslFloat,
): TslFloat {
  const aArc = attribute('aArc', 'float'); // 0 = tail, 1 = missile tip
  const aSide = attribute('aSide', 'float'); // -1 or +1
  const aSeed = attribute('aSeed', 'float'); // [0, 1]
  const aOriginJitter = attribute('aOriginJitter', 'vec4'); // xyz random origin offset, w launch stagger [0,1]
  const aCtrl1 = attribute('aCtrl1', 'vec4'); // xyz P1 randomized spread, w speed variation [0.85..1.18]
  const aCtrl2 = attribute('aCtrl2', 'vec4'); // xyz P2 randomized spread, w angle [0..2PI]
  const aTargetDisk = attribute('aTargetDisk', 'vec4'); // x=cos*sqrtR, y=sin*sqrtR, z=radialFrac, w=index01

  // Quality tier cleanly scales active missile count via uniform activeRatio
  const activeMask = select(aTargetDisk.w.lessThanEqual(u.activeRatio), float(1.0), float(0.0));

  // Local staggered flight progress per missile with controlled traversal window
  const stagger = aOriginJitter.w.mul(u.staggerSpan);
  const flightWindow = max(float(0.24), float(1.0).sub(u.staggerSpan).mul(aCtrl1.w));
  const rawProgress = age.sub(stagger).div(flightWindow);

  // Allow head to arrive at 1.0 while tail finishes sweeping in over tailLength
  const tailSpan = clamp(u.tailLength, float(0.08), float(0.55));
  const totalSpan = float(1.0).add(tailSpan);
  const inFlight = smoothstep(float(0.0), float(0.04), rawProgress).mul(
    float(1.0).sub(smoothstep(totalSpan.sub(0.06), totalSpan, rawProgress)),
  );

  // Controlled traversal: map linear local progress through selected easing curve
  const headLinear = clamp(rawProgress, float(0.0), float(1.0));
  const tailLinear = clamp(rawProgress.sub(tailSpan), float(0.0), float(1.0));
  const sampleLinear = mix(tailLinear, headLinear, aArc);
  const tSample = evaluateBezierEasing(sampleLinear, u.easingMode);

  // Orthonormal forward/right/up frame from startPos -> endPos
  const delta = u.endPos.sub(u.startPos);
  const horizDelta = vec3(delta.x, float(0.0), delta.z);
  const horizLen = max(length(horizDelta), float(0.05));
  const fwd = horizDelta.div(horizLen);
  const worldUp = vec3(0, 1, 0);
  const right = normalize(cross(fwd, worldUp).add(vec3(0.0001, 0.0, 0.0)));

  // Subtle living shimmer on control points driven by clock.motion (freezes cleanly when motion=0)
  const driftPhase = clock.seconds.mul(clock.motion).mul(2.4).add(aSeed.mul(TWO_PI)).add(lifetime.seed.mul(0.37));
  const sway = sin(driftPhase).mul(0.22).mul(u.scale);

  // --- Compute P0 (Launch Origin) per Usage Mode ---
  // TargetToTarget(0), AreaScatter(1), TargetSpiral(3), TargetRing(5): randomized halo near caster origin
  const haloJitter = right
    .mul(aOriginJitter.x.mul(u.originSpread))
    .add(worldUp.mul(aOriginJitter.y.mul(u.originSpread).mul(0.78)))
    .add(fwd.mul(aOriginJitter.z.mul(u.originSpread).mul(0.55)));
  const p0Halo = u.startPos.add(haloJitter.mul(u.scale));

  // OriginSpiral(2) & OriginRing(4): launch evenly 360° around an orbital ring encircling origin
  const origAngle = aCtrl2.w;
  const origRingR = max(float(0.45), u.originSpread.mul(0.68)).mul(u.scale);
  const p0OriginOrbit = vec3(
    u.startPos.x.add(cos(origAngle).mul(origRingR)),
    u.startPos.y.add(aOriginJitter.y.mul(0.38)),
    u.startPos.z.add(sin(origAngle).mul(origRingR)),
  );

  const isOriginSpiral = abs(u.usageMode.sub(2.0)).lessThan(float(0.5));
  const isOriginRing = abs(u.usageMode.sub(4.0)).lessThan(float(0.5));
  const p0 = select(isOriginSpiral, p0OriginOrbit, select(isOriginRing, p0OriginOrbit, p0Halo));

  // --- Compute P3 (Impact / Arrival Point) per Usage Mode ---
  // Mode 0 (TargetToTarget): tight randomized cluster around target token
  const p3Direct = u.endPos.add(
    vec3(aTargetDisk.x.mul(0.28), aOriginJitter.y.mul(0.24), aTargetDisk.y.mul(0.28)).mul(u.scale),
  );

  // Mode 1 (AreaScatter): uniform random points across the circular floor area at target (Y near ground)
  const floorR = u.areaRadius.mul(u.scale);
  const p3AreaFloor = vec3(
    u.endPos.x.add(aTargetDisk.x.mul(floorR)),
    float(0.08),
    u.endPos.z.add(aTargetDisk.y.mul(floorR)),
  );

  // Mode 2 (OriginSpiral): 360° outward helical spiral arms landing symmetrically around origin
  const outSpiralAng = origAngle.add(u.spiralTurns.mul(4.8));
  const outSpiralR = floorR.mul(float(0.48).add(aTargetDisk.z.mul(0.76)));
  const p3OriginSpiral = vec3(
    u.startPos.x.add(cos(outSpiralAng).mul(outSpiralR)),
    float(0.12),
    u.startPos.z.add(sin(outSpiralAng).mul(outSpiralR)),
  );

  // Mode 3 (TargetSpiral): inward spiral vortex around target
  const tgtSpiralAng = aCtrl2.w.add(u.spiralTurns.mul(TWO_PI));
  const tgtSpiralR = floorR.mul(float(0.18).add(aTargetDisk.z.mul(0.68)));
  const p3TargetSpiral = vec3(
    u.endPos.x.add(cos(tgtSpiralAng).mul(tgtSpiralR)),
    float(0.14).add(aTargetDisk.z.mul(0.35)),
    u.endPos.z.add(sin(tgtSpiralAng).mul(tgtSpiralR)),
  );

  // Mode 4 (OriginRing): radial outward ring encircling caster
  const p3OriginRing = vec3(
    u.startPos.x.add(cos(origAngle).mul(floorR.mul(1.18))),
    float(0.12),
    u.startPos.z.add(sin(origAngle).mul(floorR.mul(1.18))),
  );

  // Mode 5 (TargetRing): circular bombardment perimeter ring around target floor
  const ringJitterR = floorR.mul(float(0.88).add(aSeed.mul(0.24)));
  const p3TargetRing = vec3(
    u.endPos.x.add(cos(aCtrl2.w).mul(ringJitterR)),
    float(0.08),
    u.endPos.z.add(sin(aCtrl2.w).mul(ringJitterR)),
  );

  const p3 = select(
    u.usageMode.lessThan(float(0.5)),
    p3Direct,
    select(
      u.usageMode.lessThan(float(1.5)),
      p3AreaFloor,
      select(
        u.usageMode.lessThan(float(2.5)),
        p3OriginSpiral,
        select(
          u.usageMode.lessThan(float(3.5)),
          p3TargetSpiral,
          select(u.usageMode.lessThan(float(4.5)), p3OriginRing, p3TargetRing),
        ),
      ),
    ),
  );

  // --- Compute Randomized Cubic Bezier Control Points P1 & P2 ---
  const spread = u.curveSpread.mul(u.scale);
  const lift = u.arcHeight.mul(u.scale);

  // Standard sweeping Bezier control points between P0 and P3
  const baseP1 = mix(p0, p3, float(0.28))
    .add(right.mul(aCtrl1.x.mul(spread).add(sway)))
    .add(worldUp.mul(abs(aCtrl1.y).mul(lift).add(lift.mul(0.45))))
    .add(fwd.mul(aCtrl1.z.mul(spread).mul(0.35)));

  const baseP2 = mix(p0, p3, float(0.72))
    .add(right.mul(aCtrl2.x.mul(spread).sub(sway)))
    .add(worldUp.mul(abs(aCtrl2.y).mul(lift).mul(0.95).add(lift.mul(0.25))))
    .add(fwd.mul(aCtrl2.z.mul(spread).mul(0.25)));

  // Helical tangential control points for OriginSpiral (2)
  const sp1Ang = origAngle.add(u.spiralTurns.mul(1.75));
  const sp2Ang = origAngle.add(u.spiralTurns.mul(3.45));
  const p1OrigSpiral = vec3(
    u.startPos.x.add(cos(sp1Ang).mul(floorR.mul(0.75).add(abs(aCtrl1.x).mul(0.35)))),
    u.startPos.y.add(lift.mul(0.82).add(aCtrl1.y.mul(0.42))),
    u.startPos.z.add(sin(sp1Ang).mul(floorR.mul(0.75).add(abs(aCtrl1.x).mul(0.35)))),
  );
  const p2OrigSpiral = vec3(
    u.startPos.x.add(cos(sp2Ang).mul(floorR.mul(1.06).add(abs(aCtrl2.x).mul(0.35)))),
    u.startPos.y.add(lift.mul(0.52).add(aCtrl2.y.mul(0.32))),
    u.startPos.z.add(sin(sp2Ang).mul(floorR.mul(1.06).add(abs(aCtrl2.x).mul(0.35)))),
  );

  // Converging vortex tangential control points for TargetSpiral (3)
  const ts1Ang = aCtrl2.w.add(u.spiralTurns.mul(PI).mul(0.55));
  const ts2Ang = aCtrl2.w.add(u.spiralTurns.mul(PI).mul(1.35));
  const p1TgtSpiral = vec3(
    u.endPos.x.add(cos(ts1Ang).mul(floorR.mul(1.25))),
    u.startPos.y.add(lift.mul(0.95).add(abs(aCtrl1.y).mul(0.6))),
    u.endPos.z.add(sin(ts1Ang).mul(floorR.mul(1.25))),
  );
  const p2TgtSpiral = vec3(
    u.endPos.x.add(cos(ts2Ang).mul(floorR.mul(0.88))),
    u.endPos.y.add(lift.mul(0.62).add(abs(aCtrl2.y).mul(0.4))),
    u.endPos.z.add(sin(ts2Ang).mul(floorR.mul(0.88))),
  );

  const isTargetSpiral = abs(u.usageMode.sub(3.0)).lessThan(float(0.5));
  const p1 = select(isOriginSpiral, p1OrigSpiral, select(isTargetSpiral, p1TgtSpiral, baseP1));
  const p2 = select(isOriginSpiral, p2OrigSpiral, select(isTargetSpiral, p2TgtSpiral, baseP2));

  // Evaluate exact point and tangent on the cubic Bezier curve
  const curvePos = cubicBezierPoint(p0, p1, p2, p3, tSample);
  const rawTan = cubicBezierTangent(p0, p1, p2, p3, tSample);
  const curveTan = normalize(rawTan.add(vec3(0.0001, 0.0002, 0.0001)));

  // Camera-facing ribbon expansion with sleek needle spearhead tapering cleanly to 0 at tip
  const toCam = cameraPosition.sub(curvePos);
  const viewDir = toCam.div(max(length(toCam), float(0.05)));
  const rawSide = cross(curveTan, viewDir);
  const sideDir = rawSide.div(max(length(rawSide), float(0.0005)));

  const trailTaper = smoothstep(float(0.0), float(0.76), aArc).mul(0.78).add(0.14);
  const headFlare = smoothstep(float(0.76), float(0.90), aArc);
  const tipPoint = float(1.0).sub(smoothstep(float(0.90), float(1.0), aArc));
  const vis = inFlight.mul(activeMask);
  const halfW = u.width
    .mul(0.5)
    .mul(u.scale)
    .mul(trailTaper.add(headFlare.mul(0.48)))
    .mul(tipPoint)
    .mul(vis);

  const finalWorld = curvePos.add(sideDir.mul(aSide.mul(halfW)));
  const clipPos = cameraProjectionMatrix.mul(cameraViewMatrix.mul(vec4(finalWorld, float(1.0))));
  // Hardware-cull staggered / inactive missiles outside clip volume before rasterization
  material.vertexNode = select(vis.greaterThan(float(0.001)), clipPos, vec4(0.0, 0.0, -2.0, 1.0));
  material.side = THREE.DoubleSide;

  return vis;
}

/**
 * Builds a reusable GPU-instanced Cubic Bezier Barrage geometry (`count` simultaneous missiles
 * rendered in 1 single draw call). Every missile gets deterministic seeded jitter near origin,
 * randomized cubic Bezier control offsets, uniform disk scatter, and staggered launch phase.
 */
export function buildInstancedBarrageGeometry(
  count: number,
  segmentsPerMissile: number = 10,
): THREE.InstancedBufferGeometry {
  const segCount = Math.max(4, Math.floor(segmentsPerMissile));
  const missileCount = Math.max(8, Math.floor(count));
  const vertCount = (segCount + 1) * 2;

  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const arcs = new Float32Array(vertCount);
  const sides = new Float32Array(vertCount);
  const indices = new Uint16Array(segCount * 6);

  for (let i = 0; i <= segCount; i += 1) {
    const s = i / segCount;
    for (let sideIdx = 0; sideIdx < 2; sideIdx += 1) {
      const v = i * 2 + sideIdx;
      positions[v * 3] = 0;
      positions[v * 3 + 1] = 0;
      positions[v * 3 + 2] = s;
      uvs[v * 2] = s;
      uvs[v * 2 + 1] = sideIdx;
      arcs[v] = s;
      sides[v] = sideIdx === 0 ? -1 : 1;
    }
    if (i < segCount) {
      const base = i * 2;
      const idx = i * 6;
      indices[idx] = base;
      indices[idx + 1] = base + 1;
      indices[idx + 2] = base + 2;
      indices[idx + 3] = base + 2;
      indices[idx + 4] = base + 1;
      indices[idx + 5] = base + 3;
    }
  }

  const inst = new THREE.InstancedBufferGeometry();
  inst.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  inst.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  inst.setAttribute('aArc', new THREE.BufferAttribute(arcs, 1));
  inst.setAttribute('aSide', new THREE.BufferAttribute(sides, 1));
  inst.setIndex(new THREE.BufferAttribute(indices, 1));
  inst.instanceCount = missileCount;

  const seeds = new Float32Array(missileCount);
  const originJitters = new Float32Array(missileCount * 4);
  const ctrl1s = new Float32Array(missileCount * 4);
  const ctrl2s = new Float32Array(missileCount * 4);
  const targetDisks = new Float32Array(missileCount * 4);

  for (let i = 0; i < missileCount; i += 1) {
    const idx01 = (i + 0.5) / missileCount;
    const seedVal = seededUnitAt(8821, i + 1);
    seeds[i] = seedVal;

    // Randomized halo position near origin (wider horizontally & upward, slightly behind caster)
    const haloAng = seededVariationAt(3109, i + 1, 0, Math.PI * 2);
    const haloRad = Math.sqrt(seededUnitAt(4421, i + 1));
    originJitters[i * 4] = Math.cos(haloAng) * haloRad * 1.15;
    originJitters[i * 4 + 1] = seededVariationAt(5113, i + 1, -0.22, 1.05);
    originJitters[i * 4 + 2] = seededVariationAt(6131, i + 1, -0.95, 0.35);
    // Stagger combines stratified progression + small jitter so waves feel dense and organic
    originJitters[i * 4 + 3] = Math.min(1, Math.max(0, idx01 * 0.82 + seededUnitAt(7127, i + 1) * 0.18));

    // Randomized cubic Bezier control point P1 offsets (flares outward/upward like a true barrage)
    const sideSign = i % 2 === 0 ? 1 : -1;
    const lateralFan = sideSign * seededVariationAt(9103, i + 1, 0.32, 1.45);
    ctrl1s[i * 4] = lateralFan;
    ctrl1s[i * 4 + 1] = seededVariationAt(9371, i + 1, 0.25, 1.38);
    ctrl1s[i * 4 + 2] = seededVariationAt(9587, i + 1, -0.85, 0.45);
    ctrl1s[i * 4 + 3] = seededVariationAt(9719, i + 1, 0.84, 1.16);

    // Randomized cubic Bezier control point P2 offsets (curves gracefully into target)
    const crossBias = seededUnitAt(10133, i + 1) > 0.72 ? -sideSign : sideSign;
    ctrl2s[i * 4] = crossBias * seededVariationAt(10427, i + 1, 0.18, 1.12);
    ctrl2s[i * 4 + 1] = seededVariationAt(10711, i + 1, 0.18, 1.15);
    ctrl2s[i * 4 + 2] = seededVariationAt(10993, i + 1, -0.35, 0.45);
    ctrl2s[i * 4 + 3] = seededVariationAt(11317, i + 1, 0, Math.PI * 2);

    // Uniform-in-disk scatter coordinates for Floor Area / Spiral / Ring usages
    const diskAng = seededVariationAt(12041, i + 1, 0, Math.PI * 2);
    const diskRad = Math.sqrt(seededUnitAt(12497, i + 1));
    targetDisks[i * 4] = Math.cos(diskAng) * diskRad;
    targetDisks[i * 4 + 1] = Math.sin(diskAng) * diskRad;
    targetDisks[i * 4 + 2] = diskRad;
    targetDisks[i * 4 + 3] = idx01;
  }

  inst.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1));
  inst.setAttribute('aOriginJitter', new THREE.InstancedBufferAttribute(originJitters, 4));
  inst.setAttribute('aCtrl1', new THREE.InstancedBufferAttribute(ctrl1s, 4));
  inst.setAttribute('aCtrl2', new THREE.InstancedBufferAttribute(ctrl2s, 4));
  inst.setAttribute('aTargetDisk', new THREE.InstancedBufferAttribute(targetDisks, 4));
  return inst;
}
