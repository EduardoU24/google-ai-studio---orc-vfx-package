import * as THREE from 'three/webgpu';
import {
  PI,
  abs,
  attribute,
  cameraPosition,
  cameraProjectionMatrix,
  cameraViewMatrix,
  clamp,
  cos,
  cross,
  float,
  floor,
  fract,
  length,
  max,
  mix,
  modelWorldMatrix,
  normalize,
  positionLocal,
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
import { seededVariationAt } from './envelope';
import { hash11 } from './math';
import {
  getVfxBeamStreakTexture,
  getVfxPlasmaTexture,
  getVfxPyroTexture,
} from './vfxTextures';
import type {
  IVfxClock,
  IVfxLifetime,
  IVfxRibbonUniforms,
  IVfxShapeArgs,
  TslFloat,
} from './types';
import { EVfxRibbonCamera, EVfxRibbonKind, EVfxRibbonThickness } from './types';

export { EVfxRibbonKind, EVfxRibbonThickness, EVfxRibbonCamera };

export interface IRibbonUniformOptions {
  width?: number;
  head?: number;
  tailLength?: number;
  jitterAmp?: number;
  kinkFreq?: number;
  strobeRate?: number;
  minScreenWidth?: number;
  thicknessMode?: EVfxRibbonThickness;
  cameraMode?: EVfxRibbonCamera;
  kinkEnabled?: boolean;
}

export function createRibbonUniforms(options?: IRibbonUniformOptions): IVfxRibbonUniforms {
  const opts = options ?? {};
  return {
    width: uniform(opts.width ?? 0.28),
    head: uniform(opts.head ?? 1.0),
    tailLength: uniform(opts.tailLength ?? 0.45),
    jitterAmp: uniform(opts.jitterAmp ?? 0.0),
    kinkFreq: uniform(opts.kinkFreq ?? 7.0),
    strobeRate: uniform(opts.strobeRate ?? 20.0),
    minScreenWidth: uniform(opts.minScreenWidth ?? 0.015),
    thicknessMode: uniform(opts.thicknessMode ?? EVfxRibbonThickness.TaperTail),
    cameraMode: uniform(opts.cameraMode ?? EVfxRibbonCamera.CameraFacing),
    kinkEnabled: uniform(opts.kinkEnabled ? 1 : 0),
  };
}

/**
 * Piecewise-linear 1D fracture noise in [-1, 1]: linear interpolation between hashed
 * vertices produces authentic sharp lightning elbows (never blocky staircase steps or mushy sine waves).
 */
function fractureNoise1D(x: TslFloat, salt: TslFloat): TslFloat {
  const i0 = floor(x);
  const f = fract(x);
  const v0 = hash11(i0.mul(19.31).add(salt)).mul(2.0).sub(1.0);
  const v1 = hash11(i0.add(1.0).mul(19.31).add(salt)).mul(2.0).sub(1.0);
  return mix(v0, v1, f);
}

/**
 * Ribbon SDF / UV shape: `uv.x` is normalized arc-length `s` in [0, 1],
 * `uv.y` is across-width in [0, 1].
 *
 * - Lightning / Chain: multi-filament ionized plasma arc (incandescent razor core + 2 crackling
 *   forked satellite tendrils + traveling discharge surge + soft violet-cobalt corona) in 1 draw call.
 * - Trail: hot central spine with smooth feathered luminous wake behind `head`.
 * - Beam: focused high-energy core with feathered atmospheric sheath.
 */
export function ribbonShape(
  ribbonUniforms: IVfxRibbonUniforms,
  kind: EVfxRibbonKind,
  clock?: IVfxClock,
  lifetime?: IVfxLifetime,
): IVfxShapeArgs {
  const st = uv();
  const s = st.x;
  const across = st.y.mul(2.0).sub(1.0);
  const acrossDist = abs(across);

  if (kind === EVfxRibbonKind.Lightning || kind === EVfxRibbonKind.Chain) {
    const animSec = clock ? clock.seconds.mul(clock.motion) : float(0);
    const seedVal = lifetime ? lifetime.seed : float(1);
    const strobeStep = floor(animSec.mul(ribbonUniforms.strobeRate));
    const endGate = sin(clamp(s, float(0), float(1)).mul(PI));
    const endPin = smoothstep(float(0.0), float(0.03), s).mul(
      float(1.0).sub(smoothstep(float(0.97), float(1.0), s)),
    );

    // Multi-frequency jagged internal displacement for the primary razor filament
    const saltMain = strobeStep.mul(13.37).add(seedVal.mul(4.17));
    const jMainCoarse = fractureNoise1D(s.mul(9.5), saltMain).mul(0.24);
    const jMainFine = fractureNoise1D(s.mul(24.0), saltMain.add(41.2)).mul(0.11);
    const jMainMicro = fractureNoise1D(s.mul(52.0), saltMain.add(93.7)).mul(0.045);
    const mainCenter = jMainCoarse.add(jMainFine).add(jMainMicro).mul(endGate);

    const dMain = abs(across.sub(mainCenter));
    // Physical Lorentzian ionized core: razor-thin blinding filament + tight bright plasma sheath
    const mainNeedle = float(1.0).div(float(1.0).add(dMain.mul(dMain).mul(320.0)));
    const mainSheath = float(1.0).div(float(1.0).add(dMain.mul(dMain).mul(36.0)));

    // Secondary crackling forked satellite arc weaving around the primary channel
    const saltFork1 = strobeStep.mul(17.91).add(seedVal.mul(7.31));
    const fork1Path = fractureNoise1D(s.mul(14.0), saltFork1)
      .mul(0.56)
      .add(fractureNoise1D(s.mul(36.0), saltFork1.add(29.3)).mul(0.16))
      .mul(endGate);
    const fork1Window = smoothstep(
      float(0.18),
      float(0.58),
      fractureNoise1D(s.mul(4.2), saltFork1.add(61.1)).mul(0.5).add(0.5),
    );
    const dFork1 = abs(across.sub(fork1Path));
    const fork1Arc = float(1.0)
      .div(float(1.0).add(dFork1.mul(dFork1).mul(520.0)))
      .mul(fork1Window)
      .mul(0.88);

    // Tertiary delicate micro-crackle filament on the opposite side
    const saltFork2 = strobeStep.mul(23.13).add(seedVal.mul(11.19));
    const fork2Path = fractureNoise1D(s.mul(19.0), saltFork2)
      .mul(0.68)
      .add(sin(s.mul(22.0).add(strobeStep.mul(2.1))).mul(0.12))
      .mul(endGate);
    const fork2Window = smoothstep(
      float(0.28),
      float(0.72),
      fractureNoise1D(s.mul(5.5), saltFork2.add(83.5)).mul(0.5).add(0.5),
    );
    const dFork2 = abs(across.sub(fork2Path));
    const fork2Arc = float(1.0)
      .div(float(1.0).add(dFork2.mul(dFork2).mul(680.0)))
      .mul(fork2Window)
      .mul(0.62);

    // Rapid high-voltage ionization surge racing from caster (s=0) toward target (s=1)
    const surgeWave = fract(s.mul(1.35).sub(animSec.mul(3.4)).add(seedVal.mul(0.13)));
    const surgeDist = surgeWave.sub(0.5);
    const surgeBoost = float(0.82).add(
      float(0.36).div(float(1.0).add(surgeDist.mul(surgeDist).mul(28.0))),
    );

    // Soft electric cobalt-violet outer ionized corona textured with supersonic plasma streaks
    const beamTex = getVfxBeamStreakTexture();
    const plasmaTex = getVfxPlasmaTexture();
    const coronaStreak = texture(
      beamTex,
      vec2(s.mul(2.4).sub(animSec.mul(3.6)).add(strobeStep.mul(0.19)), st.y),
    ).r;
    const coronaCaustic = texture(
      plasmaTex,
      vec2(s.mul(2.8).sub(animSec.mul(2.1)), st.y.mul(1.1).add(strobeStep.mul(0.17))),
    ).r;
    const edgeWindow = pow(clamp(float(1.0).sub(acrossDist), float(0), float(1)), float(1.25));
    const corona = pow(clamp(float(1.0).sub(acrossDist), float(0), float(1)), float(1.9))
      .mul(float(0.18).add(coronaStreak.mul(0.56)).add(coronaCaustic.mul(0.32)));

    const filaments = max(mainNeedle, max(fork1Arc, fork2Arc));
    const rawMask = clamp(
      filaments.mul(1.18).add(mainSheath.mul(0.58)).add(corona).mul(edgeWindow).mul(endPin),
      float(0),
      float(1),
    );
    const rawGrad = clamp(
      filaments.mul(1.08).add(mainSheath.mul(0.42)).add(coronaStreak.mul(0.24)).mul(surgeBoost),
      float(0),
      float(1),
    );

    return {
      mask: rawMask,
      gradient: rawGrad,
      domain: vec3(s.mul(5.5), across.sub(mainCenter), s),
    };
  }

  // Turbulent roaring wake / plasma trail & beam profiles driven by `vfx-beam-streak.jpg`
  const animSecTrail = clock ? clock.seconds.mul(clock.motion) : float(0);
  const seedTrail = lifetime ? lifetime.seed : float(1);
  const beamStreakTex = getVfxBeamStreakTexture();

  if (kind === EVfxRibbonKind.Trail) {
    // Head-relative supersonic roaring flame/plasma wake with turbulent ragged licking silhouettes
    const safeTail = max(ribbonUniforms.tailLength, float(0.04));
    const tailStart = ribbonUniforms.head.sub(safeTail);
    // Strict cut right inside projectile center so the trail NEVER pokes out in front of the ball
    const headCut = float(1.0).sub(smoothstep(ribbonUniforms.head.sub(0.03), ribbonUniforms.head.add(0.008), s));
    const trailFrac = clamp(s.sub(tailStart).div(safeTail), float(0), float(1));
    const tailFade = smoothstep(float(0.0), float(0.28), trailFrac);
    const tailAge = float(1.0).sub(trailFrac); // 0 right behind ball -> 1 at rear tip

    const distFromHead = max(float(0.0), ribbonUniforms.head.sub(s));
    const pyroTex = getVfxPyroTexture();

    // Dual-layer turbulent UV warp rushing backward away from projectile head (continuous Houdini curl noise)
    const flowWarp = texture(
      pyroTex,
      vec2(distFromHead.mul(2.4).sub(animSecTrail.mul(2.5)).add(seedTrail.mul(0.17)), st.y.mul(1.1)),
    ).r;
    const finePyro = texture(
      pyroTex,
      vec2(
        distFromHead.mul(4.5).sub(animSecTrail.mul(4.1)).add(seedTrail.mul(0.31)),
        clamp(st.y.add(flowWarp.sub(0.5).mul(0.28)), float(0.02), float(0.98)),
      ),
    ).r;

    const warpV = clamp(
      st.y.add(flowWarp.sub(0.5).mul(0.3).mul(tailAge.mul(0.75).add(0.25))),
      float(0.04),
      float(0.96),
    );
    const streakA = texture(
      beamStreakTex,
      vec2(distFromHead.mul(2.2).sub(animSecTrail.mul(3.6)).add(seedTrail.mul(0.23)), warpV),
    ).r;
    const streakB = texture(
      beamStreakTex,
      vec2(distFromHead.mul(3.9).sub(animSecTrail.mul(5.4)).add(seedTrail.mul(0.47)), st.y),
    ).r;

    // Ragged organic flame-tongue edge erosion (eliminates straight paper-tape silhouette!)
    const edgeNoise = flowWarp.mul(0.54).add(finePyro.mul(0.46));
    const raggedAcross = acrossDist.add(float(0.52).sub(edgeNoise).mul(0.68).mul(tailAge.mul(0.75).add(0.25)));
    const silhouette = smoothstep(float(0.96), float(0.16), raggedAcross);

    const braidedTrail = clamp(streakA.mul(0.76).add(streakB.mul(0.48)).add(finePyro.mul(0.26)), float(0), float(1));
    const hotSpine = float(1.0).div(float(1.0).add(acrossDist.mul(acrossDist).mul(18.0)));
    const headBoost = smoothstep(float(0.22), float(0.96), trailFrac);

    const mask = clamp(
      silhouette
        .mul(braidedTrail.mul(1.04).add(hotSpine.mul(0.52)))
        .mul(headCut)
        .mul(tailFade),
      float(0),
      float(1),
    );
    // Rich thermal gradient: blinding white-gold spine near ball -> roaring orange mid-wake -> dark crimson wispy tail
    const grad = clamp(
      hotSpine.mul(0.62).mul(headBoost.mul(0.76).add(0.24)).add(braidedTrail.mul(0.58).mul(trailFrac.mul(0.72).add(0.28))),
      float(0),
      float(1),
    );
    return {
      mask,
      gradient: grad,
      domain: vec3(distFromHead.mul(4.5).sub(animSecTrail.mul(2.6)), across, trailFrac),
    };
  }

  // Beam: pinned at both ends with dual-scrolled supersonic plasma jet streaks + caustic tendrils
  const plasmaBeamTex = getVfxPlasmaTexture();
  const beamWarp = texture(
    plasmaBeamTex,
    vec2(s.mul(2.6).sub(animSecTrail.mul(2.8)).add(seedTrail.mul(0.19)), st.y.mul(1.1)),
  ).r;
  const beamV = clamp(st.y.add(beamWarp.sub(0.5).mul(0.16)), float(0.02), float(0.98));
  const jetA = texture(
    beamStreakTex,
    vec2(s.mul(2.1).sub(animSecTrail.mul(3.6)).add(seedTrail.mul(0.13)), beamV),
  ).r;
  const jetB = texture(
    beamStreakTex,
    vec2(s.mul(3.8).sub(animSecTrail.mul(5.2)).add(seedTrail.mul(0.41)), st.y),
  ).r;
  const beamDetail = clamp(jetA.mul(0.76).add(jetB.mul(0.52)).add(beamWarp.mul(0.24)), float(0), float(1));
  const softEdge = pow(clamp(float(1.0).sub(acrossDist), float(0), float(1)), float(1.25));
  const hotSpine = float(1.0).div(float(1.0).add(acrossDist.mul(acrossDist).mul(26.0)));
  const coreGrad = clamp(hotSpine.mul(0.78).add(beamDetail.mul(0.58)), float(0), float(1));
  const endPin = smoothstep(float(0), float(0.04), s).mul(float(1).sub(smoothstep(float(0.96), float(1.0), s)));
  const mask = clamp(beamDetail.mul(1.08).add(hotSpine.mul(0.35)).mul(softEdge).mul(endPin.mul(0.85).add(0.15)), float(0), float(1));
  return {
    mask,
    gradient: coreGrad,
    domain: vec3(s.mul(4.5), across, s),
  };
}

/**
 * Applies the camera-facing 3D ribbon vertex kernel and `DoubleSide` together.
 *
 * Invariants:
 *  - Offsets along `normalize(cross(tangent, viewDir))` with curvature-clamped safe half-width.
 *  - Head-relative dynamic trail tapering + organic 3D billowing turbulence for projectile wakes.
 *  - For kinked lightning, displaces strictly in the normal/binormal plane (never tangent) using
 *    100% GPU 3-octave piecewise-linear fractal fracture — zero CPU geometry rebuilds per frame!
 *  - Pinned cleanly to 0 at both endpoints via `sin(s * PI)` and safe even for vertical bolts.
 */
export function applyRibbonKernel(
  material: THREE.MeshBasicNodeMaterial,
  ribbonUniforms: IVfxRibbonUniforms,
  clock: IVfxClock,
  lifetime: IVfxLifetime,
): void {
  const aTangent = attribute('aTangent', 'vec3');
  const aSide = attribute('aSide', 'float'); // -1 or +1
  const aArc = attribute('aArc', 'float'); // normalized arc length s in [0, 1]

  const worldCenter4 = modelWorldMatrix.mul(vec4(positionLocal, float(1)));
  const worldCenter = worldCenter4.xyz;

  // Transform tangent into world space (direction only, w = 0)
  const worldTanRaw = modelWorldMatrix.mul(vec4(aTangent, float(0))).xyz;
  const worldTan = normalize(worldTanRaw.add(vec3(0.0001, 0.0, 0.0)));

  const toCam = cameraPosition.sub(worldCenter);
  const distToCam = max(length(toCam), float(0.05));
  const viewDir = toCam.div(distToCam);

  // Camera-facing side vector perpendicular to tangent and view direction
  const rawSide = cross(worldTan, viewDir);
  const safeSideLen = max(length(rawSide), float(0.0005));
  const camSideDir = rawSide.div(safeSideLen);

  // Safe orthogonal normal/binormal frame (handles steep/vertical sky-strike bolts without collapsing)
  const nearVertical = smoothstep(float(0.86), float(0.96), abs(worldTan.y));
  const upRef = normalize(mix(vec3(0, 1, 0), vec3(1, 0, 0), nearVertical));
  const rawBinormal = cross(worldTan, upRef);
  const binormalDir = rawBinormal.div(max(length(rawBinormal), float(0.0005)));
  const normalDir = normalize(cross(binormalDir, worldTan));

  // Optional screen-consistent minimum thickness + curvature clamp
  const screenBoost = max(ribbonUniforms.width, distToCam.mul(ribbonUniforms.minScreenWidth));
  const baseWidth = select(
    ribbonUniforms.cameraMode.greaterThan(float(1.5)),
    screenBoost,
    ribbonUniforms.width,
  );

  // Head-relative dynamic trail width profile: lush billowing wake behind head, wispy rear tip
  const safeTailLen = max(ribbonUniforms.tailLength, float(0.04));
  const trailFrac = clamp(aArc.sub(ribbonUniforms.head.sub(safeTailLen)).div(safeTailLen), float(0), float(1));
  const headTuck = mix(float(1.0), float(0.68), smoothstep(float(0.84), float(1.0), trailFrac));
  const tailProfile = clamp(pow(trailFrac, float(0.55)).mul(0.92).add(0.12).mul(headTuck), float(0.1), float(1.08));

  // Thickness profile: 0=Constant, 1=TaperTail, 2=TaperBoth, 3=PinchEndpoints
  const bothProfile = sin(aArc.mul(PI)).mul(0.82).add(0.18);
  const pinchProfile = sin(aArc.mul(PI)).mul(0.75).add(0.25);

  const widthMul = select(
    ribbonUniforms.thicknessMode.lessThan(float(0.5)),
    float(1.0),
    select(
      ribbonUniforms.thicknessMode.lessThan(float(1.5)),
      tailProfile,
      select(ribbonUniforms.thicknessMode.lessThan(float(2.5)), bothProfile, pinchProfile),
    ),
  );

  // Inner-side curvature clamp prevents self-folding on tight arcs
  const halfWidth = clamp(baseWidth.mul(0.5).mul(widthMul), float(0.005), float(1.8));

  // 100% GPU 3-octave piecewise-linear fractal lightning displacement (sharp elbows, zero CPU upload!)
  const endGate = sin(clamp(aArc, float(0), float(1)).mul(PI));
  const animSec = clock.seconds.mul(clock.motion);
  const strobeStep = floor(animSec.mul(ribbonUniforms.strobeRate));
  const baseFreq = max(ribbonUniforms.kinkFreq, float(3.0));
  const saltA = strobeStep.mul(7.13).add(lifetime.seed.mul(3.71));
  const saltB = strobeStep.mul(11.41).add(lifetime.seed.mul(5.37));

  const jB = fractureNoise1D(aArc.mul(baseFreq.mul(0.45)), saltA)
    .mul(1.0)
    .add(fractureNoise1D(aArc.mul(baseFreq.mul(1.15)), saltA.add(37.1)).mul(0.52))
    .add(fractureNoise1D(aArc.mul(baseFreq.mul(2.5)), saltA.add(89.3)).mul(0.2))
    .add(sin(animSec.mul(38.0).add(aArc.mul(21.0))).mul(0.045));

  const jN = fractureNoise1D(aArc.mul(baseFreq.mul(0.45)), saltB)
    .mul(0.78)
    .add(fractureNoise1D(aArc.mul(baseFreq.mul(1.15)), saltB.add(53.7)).mul(0.42))
    .add(fractureNoise1D(aArc.mul(baseFreq.mul(2.5)), saltB.add(113.1)).mul(0.16))
    .add(cos(animSec.mul(34.0).add(aArc.mul(19.0))).mul(0.035));

  const kinkActive = select(ribbonUniforms.kinkEnabled.greaterThan(float(0.5)), float(1.0), float(0.0));
  const helixActive = select(ribbonUniforms.kinkEnabled.greaterThan(float(1.5)), float(1.0), float(0.0));
  const helixPhase = aArc.mul(16.0).sub(animSec.mul(15.5)).add(lifetime.seed.mul(2.1));
  const helixRadius = ribbonUniforms.jitterAmp.mul(0.92).mul(endGate).mul(helixActive);
  const helixDisp = binormalDir.mul(cos(helixPhase)).add(normalDir.mul(sin(helixPhase))).mul(helixRadius);

  // Organic billowing wake turbulence for smooth projectile trails (zero right at head, swirling down the tail)
  const isTrailActive = select(
    ribbonUniforms.kinkEnabled.lessThan(float(0.5)),
    select(ribbonUniforms.thicknessMode.greaterThan(float(0.5)), select(ribbonUniforms.thicknessMode.lessThan(float(1.5)), float(1.0), float(0.0)), float(0.0)),
    float(0.0),
  );
  const wakeWaveAmp = pow(float(1.0).sub(trailFrac), float(1.25)).mul(ribbonUniforms.width).mul(0.26).mul(isTrailActive);
  const wavePhase = aArc.mul(18.0).sub(animSec.mul(9.2)).add(lifetime.seed.mul(1.7));
  const wakeBillow = binormalDir
    .mul(sin(wavePhase).mul(0.75).add(sin(wavePhase.mul(2.15).add(1.3)).mul(0.35)))
    .add(normalDir.mul(cos(wavePhase.mul(0.88).add(0.6)).mul(0.65).add(0.28)))
    .mul(wakeWaveAmp);

  const kinkDisp = binormalDir
    .mul(jB)
    .add(normalDir.mul(jN))
    .mul(ribbonUniforms.jitterAmp)
    .mul(endGate)
    .mul(kinkActive)
    .add(helixDisp)
    .add(wakeBillow);

  const finalWorld = worldCenter.add(kinkDisp).add(camSideDir.mul(aSide.mul(halfWidth)));
  material.vertexNode = cameraProjectionMatrix.mul(cameraViewMatrix.mul(vec4(finalWorld, float(1))));
  material.side = THREE.DoubleSide;
}

/**
 * Builds a reusable static arc-length-sampled ribbon strip geometry with
 * `position`, `uv`, `aTangent`, `aSide`, and `aArc` attributes.
 * Designed for uniform-only head/tail reveal and kink displacement without per-frame allocations.
 */
export function buildUnitRibbonStripGeometry(segments: number = 32): THREE.BufferGeometry {
  const segCount = Math.max(4, Math.floor(segments));
  const vertCount = (segCount + 1) * 2;
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const tangents = new Float32Array(vertCount * 3);
  const sides = new Float32Array(vertCount);
  const arcs = new Float32Array(vertCount);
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

      tangents[v * 3] = 0;
      tangents[v * 3 + 1] = 0;
      tangents[v * 3 + 2] = 1;

      sides[v] = sideIdx === 0 ? -1 : 1;
      arcs[v] = s;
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

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geom.setAttribute('aTangent', new THREE.BufferAttribute(tangents, 3));
  geom.setAttribute('aSide', new THREE.BufferAttribute(sides, 1));
  geom.setAttribute('aArc', new THREE.BufferAttribute(arcs, 1));
  geom.setIndex(new THREE.BufferAttribute(indices, 1));
  return geom;
}

const _mid = new THREE.Vector3();
const _curvePts: THREE.Vector3[] = [];
const _tanTmp = new THREE.Vector3();

/**
 * Updates a preallocated ribbon strip geometry in-place along an arc-length-uniform
 * quadratic curve from `start` to `end` (called only on cast/anchor change, never per particle).
 */
export function writeRibbonPathInPlace(
  geometry: THREE.BufferGeometry,
  start: THREE.Vector3,
  end: THREE.Vector3,
  arcHeight: number,
  lateralBend: number,
): void {
  const posAttr = geometry.getAttribute('position');
  const tanAttr = geometry.getAttribute('aTangent');
  const segCount = Math.max(1, posAttr.count / 2 - 1);

  _mid.copy(start).add(end).multiplyScalar(0.5);
  _mid.y += arcHeight;

  if (Math.abs(lateralBend) > 1e-4) {
    const dx = end.x - start.x;
    const dz = end.z - start.z;
    const len = Math.max(Math.hypot(dx, dz), 1e-4);
    _mid.x += (-dz / len) * lateralBend;
    _mid.z += (dx / len) * lateralBend;
  }

  const curve = new THREE.QuadraticBezierCurve3(start.clone(), _mid.clone(), end.clone());
  const spaced = curve.getSpacedPoints(segCount);

  _curvePts.length = 0;
  for (let i = 0; i < spaced.length; i += 1) {
    _curvePts.push(spaced[i]);
  }

  for (let i = 0; i <= segCount; i += 1) {
    const pt = _curvePts[i];
    const prev = _curvePts[Math.max(0, i - 1)];
    const next = _curvePts[Math.min(segCount, i + 1)];
    _tanTmp.copy(next).sub(prev);
    if (_tanTmp.lengthSq() < 1e-6) {
      _tanTmp.set(0, 0, 1);
    } else {
      _tanTmp.normalize();
    }

    const v0 = i * 2;
    const v1 = v0 + 1;
    posAttr.setXYZ(v0, pt.x, pt.y, pt.z);
    posAttr.setXYZ(v1, pt.x, pt.y, pt.z);
    tanAttr.setXYZ(v0, _tanTmp.x, _tanTmp.y, _tanTmp.z);
    tanAttr.setXYZ(v1, _tanTmp.x, _tanTmp.y, _tanTmp.z);
  }

  posAttr.needsUpdate = true;
  tanAttr.needsUpdate = true;
  geometry.computeBoundingSphere();
}

/**
 * Deterministic kinked lightning path writer using `Curve.computeFrenetFrames`
 * into a preallocated ribbon geometry buffer (rerolled at 15-30 Hz only when active).
 */
export function writeKinkedBoltInPlace(
  geometry: THREE.BufferGeometry,
  start: THREE.Vector3,
  end: THREE.Vector3,
  arcHeight: number,
  seed: number,
  kinkAmplitude: number,
): void {
  const posAttr = geometry.getAttribute('position');
  const tanAttr = geometry.getAttribute('aTangent');
  const segCount = Math.max(2, posAttr.count / 2 - 1);

  _mid.copy(start).add(end).multiplyScalar(0.5);
  _mid.y += arcHeight;

  const curve = new THREE.QuadraticBezierCurve3(start.clone(), _mid.clone(), end.clone());
  const pts = curve.getSpacedPoints(segCount);
  const frames = curve.computeFrenetFrames(segCount, false);

  const displaced: THREE.Vector3[] = [];
  for (let i = 0; i <= segCount; i += 1) {
    const s = i / segCount;
    const gate = Math.sin(s * Math.PI);
    // Quantize kinks into sharp lightning segments
    const kinkBucket = Math.floor(s * 9);
    const jN = seededVariationAt(seed, kinkBucket * 3.1 + 1.0, -1, 1) * kinkAmplitude * gate;
    const jB = seededVariationAt(seed, kinkBucket * 5.7 + 2.0, -1, 1) * kinkAmplitude * gate;
    const p = pts[i]
      .clone()
      .addScaledVector(frames.normals[i], jN)
      .addScaledVector(frames.binormals[i], jB);
    displaced.push(p);
  }

  for (let i = 0; i <= segCount; i += 1) {
    const pt = displaced[i];
    const prev = displaced[Math.max(0, i - 1)];
    const next = displaced[Math.min(segCount, i + 1)];
    _tanTmp.copy(next).sub(prev);
    if (_tanTmp.lengthSq() < 1e-6) {
      _tanTmp.set(0, 0, 1);
    } else {
      _tanTmp.normalize();
    }

    const v0 = i * 2;
    const v1 = v0 + 1;
    posAttr.setXYZ(v0, pt.x, pt.y, pt.z);
    posAttr.setXYZ(v1, pt.x, pt.y, pt.z);
    tanAttr.setXYZ(v0, _tanTmp.x, _tanTmp.y, _tanTmp.z);
    tanAttr.setXYZ(v1, _tanTmp.x, _tanTmp.y, _tanTmp.z);
  }

  posAttr.needsUpdate = true;
  tanAttr.needsUpdate = true;
  geometry.computeBoundingSphere();
}
