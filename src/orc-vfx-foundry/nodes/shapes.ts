import * as THREE from 'three/webgpu';
import {
  TWO_PI,
  abs,
  attribute,
  cameraPosition,
  cameraProjectionMatrix,
  clamp,
  cos,
  float,
  floor,
  fract,
  length,
  max,
  min,
  mix,
  modelViewMatrix,
  normalLocal,
  normalWorld,
  positionLocal,
  positionWorld,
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
import { EVfxDecalShape, EVfxEnergy, EVfxSparkPattern } from '../contracts/types';
import { fresnelRim } from './flatkit';
import { runeSigilPattern, sdBox2D, sdCircle, sdCone2D, softstep } from './math';
import {
  getVfxBeamStreakTexture,
  getVfxGroundCraterTexture,
  getVfxImpactBurstTexture,
  getVfxPlasmaTexture,
  getVfxPyroTexture,
  getVfxShockwaveRingTexture,
  getVfxSmokeAtlasTexture,
  getVfxSparkAtlasTexture,
} from './vfxTextures';
import type {
  IVfxClock,
  IVfxLifetime,
  IVfxShapeArgs,
  IVfxSparkUniforms,
  TslFloat,
  TslVec2,
  TslVec3,
  TslVec4,
} from './types';

function rotateCenteredUv(centered: TslVec2, angle: TslFloat): TslVec2 {
  const c = cos(angle);
  const s = sin(angle);
  return vec2(
    centered.x.mul(c).sub(centered.y.mul(s)),
    centered.x.mul(s).add(centered.y.mul(c)),
  );
}

/**
 * Samples a single cell from a 2x2 VFX sprite atlas with clean inner padding
 * so adjacent cells never bleed even across mip levels.
 * `cellIndex` in [0, 3]: 0 = top-left, 1 = top-right, 2 = bottom-left, 3 = bottom-right.
 */
function sampleAtlas2x2(
  atlasTex: THREE.Texture,
  localUv: TslVec2,
  col: TslFloat,
  rowFromBottom: TslFloat,
): TslFloat {
  const safeLocal = clamp(localUv, float(0.0), float(1.0));
  const padded = safeLocal.mul(0.45).add(0.025);
  const atlasUv = vec2(padded.x.add(col.mul(0.5)), padded.y.add(rowFromBottom.mul(0.5)));
  return texture(atlasTex, atlasUv).r;
}

/**
 * Pure CPU coordinate helper for a 4x4 (16-frame) flipbook spritesheet (flipY = true:
 * frame 0 = top-left col 0 / rowFromBottom 3, frame 15 = bottom-right col 3 / rowFromBottom 0).
 */
export function computeFlipbook4x4Cell(frameIndex: number): {
  col: number;
  rowFromBottom: number;
} {
  const clamped = Math.max(0, Math.min(15, Math.floor(frameIndex)));
  const rowFromTop = Math.floor(clamped / 4);
  const col = clamped - rowFromTop * 4;
  return { col, rowFromBottom: 3 - rowFromTop };
}

/**
 * True 4x4 (16-frame) Houdini pyroclastic flipbook sampler with sub-frame linear crossfade
 * interpolation between frame N and frame N+1 and clean cell padding to prevent mip bleed.
 */
export function sampleFlipbook4x4(
  atlasTex: THREE.Texture,
  localUv: TslVec2,
  progress01: TslFloat,
): TslFloat {
  const safeLocal = clamp(localUv, float(0.0), float(1.0));
  const padded = safeLocal.mul(0.236).add(0.007);
  const frameFloat = clamp(progress01, float(0.0), float(0.999)).mul(15.0);
  const f0 = floor(frameFloat);
  const f1 = min(f0.add(1.0), float(15.0));
  const blend = fract(frameFloat);

  const rowTop0 = floor(f0.mul(0.25));
  const col0 = f0.sub(rowTop0.mul(4.0));
  const rowBot0 = float(3.0).sub(rowTop0);
  const uv0 = vec2(col0.mul(0.25).add(padded.x), rowBot0.mul(0.25).add(padded.y));

  const rowTop1 = floor(f1.mul(0.25));
  const col1 = f1.sub(rowTop1.mul(4.0));
  const rowBot1 = float(3.0).sub(rowTop1);
  const uv1 = vec2(col1.mul(0.25).add(padded.x), rowBot1.mul(0.25).add(padded.y));

  const s0 = texture(atlasTex, uv0).r;
  const s1 = texture(atlasTex, uv1).r;
  return mix(s0, s1, blend);
}

export function withDomain(shape: IVfxShapeArgs, domain: TslVec3): IVfxShapeArgs {
  return {
    mask: shape.mask,
    gradient: shape.gradient,
    domain,
  };
}

export function withMask(shape: IVfxShapeArgs, mask: TslFloat): IVfxShapeArgs {
  return {
    mask: clamp(shape.mask.mul(mask), float(0), float(1)),
    gradient: shape.gradient,
    domain: shape.domain,
  };
}

/**
 * Camera-facing AAA volumetric impact starburst & cast flash (`EVfxRole.BillboardFlash`).
 * Combines dual counter-rotating samples of `vfx-impact-burst.jpg` with dynamic pyro/plasma
 * UV distortion and an incandescent inverse-square optical core (zero quad-edge clipping).
 */
export function radialShape(
  _softness: TslFloat = float(0.28),
  clock?: IVfxClock,
  look?: EVfxEnergy,
): IVfxShapeArgs {
  const centered = uv().sub(0.5).mul(2.0);
  const r = length(centered);
  const r2 = r.mul(r);
  const t = clock ? clock.seconds.mul(clock.motion) : float(0);

  const burstTex = getVfxImpactBurstTexture();
  const isFlowLook =
    look === EVfxEnergy.Fire ||
    look === EVfxEnergy.Smoke ||
    look === EVfxEnergy.Shadow ||
    look === EVfxEnergy.Acid;

  // Subtle flow warp on organic/fire flashes keeps starburst wisps dynamically alive
  const flowWarp = isFlowLook
    ? texture(getVfxPyroTexture(), uv().mul(0.85).sub(vec2(t.mul(0.22), t.mul(0.42)))).r.sub(0.5).mul(0.08)
    : float(0.0);

  const rotA = rotateCenteredUv(centered, t.mul(0.45));
  const rotB = rotateCenteredUv(centered.mul(1.18), t.negate().mul(0.68).add(0.95));

  const uvA = rotA.mul(0.5).add(0.5).add(vec2(flowWarp, flowWarp.negate()));
  const uvB = rotB.mul(0.5).add(0.5);

  const burstA = texture(burstTex, uvA).r;
  const burstB = texture(burstTex, uvB).r;
  const spriteBurst = clamp(burstA.mul(0.86).add(burstB.mul(0.52)), float(0), float(1));

  // Smooth circular aperture guarantees zero quad border clipping
  const aperture = smoothstep(float(1.0), float(0.76), r);
  const hotCore = float(1.0).div(float(1.0).add(r2.mul(20.0))).mul(aperture);

  const mask = clamp(spriteBurst.mul(1.18).add(hotCore.mul(0.55)).mul(aperture), float(0), float(1));
  const gradient = clamp(hotCore.mul(0.92).add(spriteBurst.mul(0.82)), float(0), float(1));
  return {
    mask,
    gradient,
    domain: vec3(centered.x, centered.y, r),
  };
}

/**
 * AAA GPU-atlas particle sprite shape for `EVfxRole.InstancedSparks`.
 * Automatically selects between:
 *  - `vfx-smoke-atlas.jpg`: true 4×4 (16-frame) animated Houdini volumetric pyroclastic
 *    explosion & rolling smoke flipbook with smooth sub-frame crossfade blending synchronized
 *    to each particle's live lifecycle age (`particleAge`).
 *  - `vfx-spark-atlas.jpg`: 4 distinct razor combat masks (faceted ice crystal spear,
 *    blazing comet spark streak, jagged branching electric arc cluster, liquid splash).
 */
export function sparkShape(
  pattern: EVfxSparkPattern,
  look?: EVfxEnergy,
  clock?: IVfxClock,
  particleAge?: TslFloat,
): IVfxShapeArgs {
  const centered = uv().sub(0.5).mul(2.0);
  const r = length(centered);
  const aSeed = attribute('aSeed', 'float');
  const aParams = attribute('aParams', 'vec4');
  const t = clock ? clock.seconds.mul(clock.motion) : float(0);
  const aperture = smoothstep(float(1.0), float(0.84), r);

  const useVolumetricCloud =
    look === EVfxEnergy.Smoke ||
    look === EVfxEnergy.Shadow ||
    (look === EVfxEnergy.Fire &&
      (pattern === EVfxSparkPattern.RisingEmbers ||
        pattern === EVfxSparkPattern.ConeSpray)) ||
    (look === EVfxEnergy.Acid && pattern === EVfxSparkPattern.Bubbles);

  if (useVolumetricCloud) {
    const flipbookTex = getVfxSmokeAtlasTexture();
    // Play full 16-frame Houdini explosion/billow sequence over each particle's lifetime
    const pAge = particleAge ?? fract(t.mul(0.75).add(aParams.w));
    const flipProgress = look === EVfxEnergy.Smoke
      ? clamp(pAge.mul(0.82).add(0.14), float(0.0), float(1.0))
      : clamp(pAge.mul(0.95).add(aSeed.mul(0.06)), float(0.0), float(1.0));

    const spinDir = select(aSeed.greaterThan(float(0.5)), float(1.0), float(-1.0));
    const spinAngle = aSeed.mul(TWO_PI).add(pAge.mul(1.15).mul(spinDir));
    const rotLocal = rotateCenteredUv(centered, spinAngle).mul(0.5).add(0.5);

    const puff = sampleFlipbook4x4(flipbookTex, rotLocal, flipProgress);
    const softCenter = pow(clamp(float(1.0).sub(r), float(0), float(1)), float(1.5));
    // Thermal cooling curve: blazing incandescent early frames -> glowing crimson/soot mid -> dark wisps late
    const lifeCool = clamp(float(1.0).sub(pAge.mul(0.78)), float(0.12), float(1.0));
    const mask = clamp(smoothstep(float(0.06), float(0.76), puff).mul(1.18).mul(aperture), float(0), float(1));
    const gradient = clamp(
      puff.mul(0.78).add(softCenter.mul(0.36)).mul(look === EVfxEnergy.Fire ? lifeCool : float(0.92)),
      float(0),
      float(1),
    );
    return {
      mask,
      gradient,
      domain: vec3(centered.x, centered.y, pAge),
    };
  }

  // Dedicated 2×2 sharp combat particle atlas (`vfx-spark-atlas.jpg`)
  // Cell layout (flipY = true):
  //   (col=0, row=1) Top-Left:     Faceted Crystal Ice/Arcane Shard
  //   (col=1, row=1) Top-Right:    Blazing Comet Spark Streak
  //   (col=0, row=0) Bottom-Left:  Branching High-Voltage Electric Arc Cluster
  //   (col=1, row=0) Bottom-Right: Organic Liquid Splash / Ember Splatter
  const sparkAtlas = getVfxSparkAtlasTexture();

  let colNode: TslFloat = float(1.0);
  let rowNode: TslFloat = float(1.0);
  let rotSpeed = float(1.2);

  if (pattern === EVfxSparkPattern.IceShards || look === EVfxEnergy.Frost) {
    colNode = float(0.0);
    rowNode = float(1.0);
    rotSpeed = float(0.45);
  } else if (look === EVfxEnergy.Lightning) {
    colNode = float(0.0);
    rowNode = float(0.0);
    rotSpeed = float(4.2);
  } else if (
    pattern === EVfxSparkPattern.Bubbles ||
    pattern === EVfxSparkPattern.VineStrands ||
    look === EVfxEnergy.Acid ||
    look === EVfxEnergy.Nature
  ) {
    colNode = float(1.0);
    rowNode = float(0.0);
    rotSpeed = float(0.95);
  } else {
    // Blazing comet spark streak + occasional splatter/electric variation by instance seed
    colNode = float(1.0);
    rowNode = select(aSeed.greaterThan(float(0.76)), float(0.0), float(1.0));
    rotSpeed = float(1.65);
  }

  const spinDir = select(aSeed.greaterThan(float(0.5)), float(1.0), float(-1.0));
  const angle = aSeed.mul(TWO_PI).add(t.mul(rotSpeed).mul(spinDir));
  const rotLocal = rotateCenteredUv(centered, angle).mul(0.5).add(0.5);

  const spriteVal = sampleAtlas2x2(sparkAtlas, rotLocal, colNode, rowNode);
  const coreBoost = float(1.0).div(float(1.0).add(r.mul(r).mul(26.0))).mul(0.32).mul(aperture);

  const mask = clamp(spriteVal.mul(1.25).add(coreBoost).mul(aperture), float(0), float(1));
  const gradient = clamp(spriteVal.mul(0.92).add(coreBoost.mul(1.1)), float(0), float(1));
  return {
    mask,
    gradient,
    domain: vec3(centered.x, centered.y, r),
  };
}

/**
 * Expanding AAA blast shockwave ring (`EVfxRole.RingWave`) driven by `vfx-shockwave-ring.jpg`.
 * Expands radially with jagged blast spikes, turbulent trailing smoke wisps, and a secondary echo.
 */
export function ringShape(
  age: TslFloat,
  _thickness: TslFloat = float(0.14),
  clock?: IVfxClock,
): IVfxShapeArgs {
  const centered = uv().sub(0.5).mul(2.0);
  const r = length(centered);
  const t = clock ? clock.seconds.mul(clock.motion) : float(0);

  // Smooth ease-out expansion from inner core (0.24) to outer blast perimeter (1.02)
  const expand = mix(float(0.24), float(1.02), pow(clamp(age, float(0), float(1)), float(0.62)));
  const scaled = centered.div(max(expand, float(0.12)));

  const ringTex = getVfxShockwaveRingTexture();
  const rotPrimary = rotateCenteredUv(scaled, t.mul(0.55));
  const rotEcho = rotateCenteredUv(scaled.mul(1.22), t.negate().mul(0.75).add(1.4));

  const primary = texture(ringTex, rotPrimary.mul(0.5).add(0.5)).r;
  const echo = texture(ringTex, rotEcho.mul(0.5).add(0.5)).r;

  const insideBounds = smoothstep(float(1.0), float(0.86), length(scaled));
  const quadAperture = smoothstep(float(1.0), float(0.88), r);

  const combined = clamp(primary.mul(1.05).add(echo.mul(0.42)), float(0), float(1));
  const mask = clamp(combined.mul(insideBounds).mul(quadAperture), float(0), float(1));
  const gradient = clamp(primary.mul(0.95).add(echo.mul(0.35)), float(0), float(1));
  return {
    mask,
    gradient,
    domain: vec3(scaled.x, scaled.y, r),
  };
}

/**
 * Texture-driven AAA ground decal shapes:
 * - `Circle` / `Square`: Shattered glowing impact crater & magma/frost fissure cracks (`vfx-ground-crater.jpg`)
 * - `Ring`: Jagged circular shockwave energy ring (`vfx-shockwave-ring.jpg`)
 * - `Cone` / `Sector` / `Line`: Directional flowing elemental blast jet (`vfx-beam-streak.jpg`)
 * - `RuneCircle`: Procedural fallback rune sigil (primary arcane circles use `layeredArcaneCircleShape`)
 */
export function decalShape(
  kind: EVfxDecalShape,
  clock: IVfxClock,
  coneAngleRad: TslFloat = float(0.78),
  spinSpeed: TslFloat = float(0.45),
  look?: EVfxEnergy,
): IVfxShapeArgs {
  const centered = uv().sub(0.5).mul(2.0);
  const r = length(centered);
  const t = clock.seconds.mul(clock.motion);
  const rotPhase = t.mul(spinSpeed);

  switch (kind) {
    case EVfxDecalShape.Ring: {
      const ringTex = getVfxShockwaveRingTexture();
      const rot = rotateCenteredUv(centered, rotPhase.mul(0.65));
      const waveA = texture(ringTex, rot.mul(0.5).add(0.5)).r;
      const waveB = texture(
        ringTex,
        rotateCenteredUv(centered.mul(1.16), rotPhase.negate().mul(0.45).add(1.1)).mul(0.5).add(0.5),
      ).r;
      const aperture = smoothstep(float(1.0), float(0.86), r);
      const mask = clamp(waveA.mul(1.05).add(waveB.mul(0.42)).mul(aperture), float(0), float(1));
      const grad = clamp(waveA.mul(0.92).add(waveB.mul(0.35)), float(0), float(1));
      return { mask, gradient: grad, domain: vec3(centered.x, centered.y, r) };
    }

    case EVfxDecalShape.Sector:
    case EVfxDecalShape.Cone: {
      // Cone originates at bottom-center (uv.y = 0) and blasts outward toward +Y (uv.y = 1)
      const conePos = vec2(centered.x, uv().y);
      const coneDist = length(conePos);
      const d = sdCone2D(conePos, coneAngleRad.mul(0.5), float(0.96));
      const coneMask = softstep(float(0), float(0.08), d);

      // Stream directional flame/frost/acid jet texture radially outward along the cone
      const beamTex = getVfxBeamStreakTexture();
      const pyroTex = getVfxPyroTexture();
      const warp = texture(pyroTex, vec2(centered.x.mul(1.4), uv().y.mul(1.6).sub(t.mul(1.4)))).r;
      const lateralNorm = clamp(
        centered.x.div(max(uv().y.mul(0.95), float(0.18))).mul(0.5).add(0.5),
        float(0.02),
        float(0.98),
      );
      const jet = texture(
        beamTex,
        vec2(uv().y.mul(1.5).sub(t.mul(2.1)), lateralNorm.add(warp.sub(0.5).mul(0.18))),
      ).r;

      const radialFalloff = clamp(float(1.0).sub(coneDist.mul(0.75)), float(0.12), float(1.0));
      const mask = clamp(coneMask.mul(jet.mul(0.95).add(warp.mul(0.45))), float(0), float(1));
      const grad = clamp(jet.mul(0.78).add(radialFalloff.mul(0.48)), float(0), float(1));
      return {
        mask,
        gradient: grad,
        domain: vec3(conePos.x, conePos.y, coneDist),
      };
    }

    case EVfxDecalShape.Line: {
      const d = sdBox2D(centered, vec2(0.92, 0.72));
      const boxMask = softstep(float(0), float(0.12), d);
      const beamTex = getVfxBeamStreakTexture();
      const stream = texture(beamTex, vec2(uv().x.mul(2.2).sub(t.mul(2.4)), uv().y)).r;
      const mask = clamp(boxMask.mul(stream.mul(1.15).add(0.12)), float(0), float(1));
      const grad = clamp(stream.mul(0.88).add(float(1).sub(abs(centered.y)).mul(0.32)), float(0), float(1));
      return { mask, gradient: grad, domain: vec3(centered.x, centered.y, abs(centered.y)) };
    }

    case EVfxDecalShape.RuneCircle: {
      const outerCut = softstep(float(0), float(0.025), sdCircle(centered, float(0.97)));
      const rune = runeSigilPattern(centered, rotPhase);
      const mask = clamp(rune.mul(outerCut), float(0), float(1));
      const grad = clamp(rune.mul(0.92).add(float(1).sub(r).mul(0.12)), float(0), float(1));
      return { mask, gradient: grad, domain: vec3(centered.x, centered.y, r) };
    }

    case EVfxDecalShape.Square:
    case EVfxDecalShape.Circle:
    default: {
      // Shattered glowing ground impact crater & branching elemental fissure cracks (`vfx-ground-crater.jpg`)
      const craterTex = getVfxGroundCraterTexture();
      const rot = rotateCenteredUv(centered, rotPhase.mul(0.15));
      const crater = texture(craterTex, rot.mul(0.5).add(0.5)).r;
      const subTex =
        look === EVfxEnergy.Frost || look === EVfxEnergy.Lightning || look === EVfxEnergy.Arcane
          ? getVfxPlasmaTexture()
          : getVfxPyroTexture();
      const shimmer = texture(subTex, centered.mul(0.75).sub(vec2(t.mul(0.18), t.mul(0.24)))).r;

      const aperture =
        kind === EVfxDecalShape.Square
          ? softstep(float(0), float(0.12), sdBox2D(centered, vec2(0.88, 0.88)))
          : smoothstep(float(1.0), float(0.84), r);

      const centerHeat = pow(clamp(float(1.0).sub(r), float(0), float(1)), float(2.2)).mul(0.42);
      const mask = clamp(crater.mul(1.24).add(shimmer.mul(centerHeat)).mul(aperture), float(0), float(1));
      const grad = clamp(crater.mul(0.88).add(centerHeat.mul(0.85)).add(shimmer.mul(0.22)), float(0), float(1));
      return { mask, gradient: grad, domain: vec3(centered.x, centered.y, r) };
    }
  }
}

export interface IMeshShapeResult {
  shape: IVfxShapeArgs;
  rim: TslFloat;
}

/**
 * True 3-axis triplanar texture sampler using `abs(normalLocal)` blend weights.
 * Eliminates all sphere pole pinching and diagonal UV smearing from every camera angle.
 */
function sampleTriplanarGray(
  tex: THREE.Texture,
  p: TslVec3,
  scale: number,
  drift: TslVec3,
): TslFloat {
  const nAbs = pow(abs(normalLocal).add(0.001), float(2.5));
  const wSum = nAbs.x.add(nAbs.y).add(nAbs.z);
  const wX = nAbs.x.div(wSum);
  const wY = nAbs.y.div(wSum);
  const wZ = nAbs.z.div(wSum);

  const q = p.mul(scale).add(drift);
  const sX = texture(tex, vec2(q.z, q.y)).r;
  const sY = texture(tex, vec2(q.x, q.z)).r;
  const sZ = texture(tex, vec2(q.x, q.y)).r;
  return sX.mul(wX).add(sY.mul(wY)).add(sZ.mul(wZ));
}

/**
 * Closed mesh shell / vertical energy pillar shape driven by true 3-axis triplanar
 * `vfx-pyro-noise.jpg`, `vfx-plasma-caustic.jpg`, and directional `vfx-beam-streak.jpg`.
 */
export function meshShape(
  rimPower: TslFloat,
  isPillar: boolean = false,
  look?: EVfxEnergy,
  clock?: IVfxClock,
  isProjectile: boolean = false,
  isAdditive: boolean = true,
): IMeshShapeResult {
  const viewDir = cameraPosition.sub(positionWorld).normalize();
  const ndotv = abs(normalWorld.dot(viewDir));
  const rim = fresnelRim(ndotv, rimPower);
  const texUv = uv();
  const t = clock ? clock.seconds.mul(clock.motion) : float(0);

  if (isPillar) {
    // Roaring vertical flame column / holy cathedral beam / elemental vortex pillar
    const beamTex = getVfxBeamStreakTexture();
    const pyroTex = getVfxPyroTexture();
    const plasmaTex = getVfxPlasmaTexture();
    const isPlasmaPillar =
      look === EVfxEnergy.Lightning ||
      look === EVfxEnergy.Arcane ||
      look === EVfxEnergy.Frost ||
      look === EVfxEnergy.Force ||
      look === EVfxEnergy.Holy;
    const flowTex = isPlasmaPillar ? plasmaTex : pyroTex;

    const warp = texture(flowTex, vec2(texUv.x.mul(2.0), texUv.y.mul(1.2).sub(t.mul(1.05)))).r;
    const streakBandV = fract(texUv.x.mul(2.0)).mul(0.62).add(0.19).add(warp.sub(0.5).mul(0.15));
    const streakA = texture(beamTex, vec2(texUv.y.mul(1.45).sub(t.mul(1.95)), clamp(streakBandV, float(0.05), float(0.95)))).r;
    const streakB = texture(flowTex, vec2(texUv.x.mul(3.2).add(0.31), texUv.y.mul(2.2).sub(t.mul(1.55)))).r;
    const pillarDetail = clamp(streakA.mul(0.78).add(streakB.mul(0.54)), float(0), float(1));

    const bottomFade = smoothstep(float(0), float(0.1), texUv.y);
    const topFade = pow(clamp(float(1).sub(smoothstep(float(0.14), float(0.98), texUv.y)), float(0), float(1)), float(1.45));
    const edgeSoft = pow(clamp(ndotv, float(0), float(1)), float(1.55));
    const axisCore = pow(clamp(ndotv, float(0), float(1)), float(3.2));
    const mask = clamp(bottomFade.mul(topFade).mul(edgeSoft).mul(float(0.38).add(pillarDetail.mul(0.96))), float(0), float(1));
    const verticalFalloff = clamp(float(1).sub(texUv.y.mul(0.64)), float(0.18), float(1));
    const gradient = clamp(
      verticalFalloff.mul(edgeSoft.mul(0.28).add(axisCore.mul(0.68)).add(pillarDetail.mul(0.58))),
      float(0),
      float(1),
    );
    return {
      shape: {
        mask,
        gradient,
        domain: vec3(texUv.x.mul(2).sub(1), texUv.y, positionLocal.y),
      },
      rim: float(0),
    };
  }

  if (look === EVfxEnergy.Fire) {
    // True 3-axis triplanar Houdini pyroclastic fireball core & licking flame mantle
    const p = positionLocal;
    const pyroTex = getVfxPyroTexture();
    const beamTex = getVfxBeamStreakTexture();

    // Advect boiling fire backward along -Z on projectiles, upward along +Y on volcanic explosion domes
    const driftCoarse = isProjectile
      ? vec3(t.mul(0.18), t.negate().mul(0.28), t.negate().mul(1.75))
      : vec3(t.mul(0.14), t.negate().mul(1.15), t.negate().mul(0.18));
    const coarseFire = sampleTriplanarGray(pyroTex, p, 1.35, driftCoarse);

    // Stage 2: curl-warped fine incandescent flame tongues
    const warpShift = coarseFire.sub(0.5).mul(0.38);
    const driftFine = isProjectile
      ? vec3(warpShift, warpShift.negate(), t.negate().mul(2.85))
      : vec3(warpShift, t.negate().mul(2.05), warpShift.negate());
    const fineFire = sampleTriplanarGray(pyroTex, p, 2.55, driftFine);

    // High-contrast Houdini pyroclastic curl turbulence density in [0..1]
    const fireDensity = clamp(
      smoothstep(float(0.22), float(0.84), coarseFire.mul(0.46).add(fineFire.mul(0.62))),
      float(0),
      float(1),
    );

    if (!isAdditive) {
      // SOLID BOILING FIREBALL CORE / VOLCANIC DOME (`FrontSide`, NormalBlending):
      // Incandescent white-gold convection core -> roaring magma orange -> dark carbon-crimson crevices
      const facingCore = pow(clamp(ndotv, float(0), float(1)), float(0.82));
      const hotCenter = pow(clamp(ndotv, float(0), float(1)), float(2.25));
      const noseHeat = isProjectile
        ? smoothstep(float(-0.4), float(0.45), p.z)
        : smoothstep(float(0.55), float(-0.05), p.y);

      // Solid opaque fiery interior with organically tattered blazing silhouette rim
      const mask = smoothstep(float(0.06), float(0.32), facingCore.mul(0.9).add(fireDensity.mul(0.56)));
      // Wide thermal dynamic range: preserves dark soot/crimson fissures beside blinding solar veins
      const gradient = clamp(
        hotCenter.mul(0.54).add(fireDensity.mul(0.62)).add(noseHeat.mul(0.16)).sub(rim.mul(0.42)),
        float(0),
        float(1),
      );
      return {
        shape: {
          mask,
          gradient,
          domain: vec3(p.x.mul(1.6), p.y.mul(1.6), p.z.mul(1.6)),
        },
        rim: rim.mul(0.32),
      };
    }

    // OUTER ADDITIVE ROARING FLAME-LICK CORONA / COMET JACKET:
    // Licking directional flame tongues peeling backward off the blazing ball with zero hard sphere edge
    const tailStreak = isProjectile
      ? texture(
          beamTex,
          vec2(
            p.z.mul(1.25).sub(t.mul(2.85)),
            clamp(p.y.mul(0.68).add(0.5).add(warpShift.mul(0.45)), float(0.06), float(0.94)),
          ),
        ).r
      : float(0.0);

    const flameLicks = smoothstep(
      float(0.24),
      float(0.85),
      fireDensity.mul(0.72).add(tailStreak.mul(0.62)),
    );
    const softSilhouette = pow(clamp(ndotv, float(0), float(1)), float(1.22));
    const tailErode = isProjectile
      ? smoothstep(float(-0.98), float(-0.04), p.z).mul(0.78).add(0.22)
      : float(1.0);
    const mask = clamp(flameLicks.mul(softSilhouette.mul(0.88).add(0.18)).mul(tailErode), float(0), float(1));
    const gradient = clamp(
      flameLicks.mul(0.74).add(softSilhouette.mul(0.32)).sub(float(1.0).sub(tailErode).mul(0.42)),
      float(0),
      float(1),
    );
    return {
      shape: {
        mask,
        gradient,
        domain: vec3(p.x.mul(1.8), p.z.mul(1.6).sub(t.mul(1.8)), p.y.mul(1.8)),
      },
      rim: rim.mul(0.18),
    };
  }

  // Non-fire 3D energy shells (Arcane, Lightning, Frost, Force, Shadow, Acid): seamless 3-axis triplanar caustics
  const p = positionLocal;
  const usePyroShell =
    look === EVfxEnergy.Smoke || look === EVfxEnergy.Shadow || look === EVfxEnergy.Nature;
  const shellTex = usePyroShell ? getVfxPyroTexture() : getVfxPlasmaTexture();
  const sA = sampleTriplanarGray(shellTex, p, 1.45, vec3(t.mul(0.25), t.negate().mul(0.42), t.mul(0.3)));
  const sB = sampleTriplanarGray(shellTex, p, 2.35, vec3(t.negate().mul(0.35), t.mul(0.28), t.negate().mul(0.55)));
  const shellDetail = clamp(sA.mul(0.62).add(sB.mul(0.56)), float(0), float(1));
  const facing = pow(clamp(ndotv, float(0), float(1)), float(0.9));
  const mask = !isAdditive
    ? smoothstep(float(0.08), float(0.36), facing.mul(0.82).add(shellDetail.mul(0.54)))
    : clamp(rim.mul(0.74).add(shellDetail.mul(0.58)).add(0.12), float(0), float(1));
  const gradient = clamp(rim.mul(0.52).add(shellDetail.mul(0.64)).add(facing.mul(0.22)), float(0), float(1));
  return {
    shape: {
      mask,
      gradient,
      domain: vec3(p.x.mul(1.6), p.y.mul(1.6), p.z.mul(1.6)),
    },
    rim,
  };
}

/**
 * 100% GPU 3D vertex displacement kernel for `EVfxRole.Shell` (`material.positionNode`).
 * - Solid Fireball Core (`!isAdditive`): keeps a dense, unmistakable SPHERICAL ball silhouette
 *   with high-frequency organic solar-magma surface boiling.
 * - Outer Flame Mantle (`isAdditive`): hugs the sphere nose and sweeps aerodynamic licking flame
 *   tongues smoothly backward into the wake.
 * - Explosion Domes: erupt into rolling pyroclastic cauliflower billows.
 */
export function applyVolumetricShellKernel(
  material: THREE.MeshBasicNodeMaterial,
  look: EVfxEnergy,
  clock: IVfxClock,
  lifetime: IVfxLifetime,
  turbulence: TslFloat,
  isProjectile: boolean,
  isHemisphere: boolean,
  isAdditive: boolean = true,
): void {
  const t = clock.seconds.mul(clock.motion);
  const seedShift = lifetime.seed.mul(0.17);
  const p = positionLocal;

  if (look === EVfxEnergy.Fire) {
    if (isProjectile) {
      const stream = p.z.mul(5.8).sub(t.mul(10.5)).add(seedShift);
      const w1 = sin(p.x.mul(7.2).add(stream)).mul(cos(p.y.mul(7.0).sub(stream.mul(0.82))));
      const w2 = sin(p.x.mul(13.5).sub(p.y.mul(12.8)).add(stream.mul(1.6)));
      const boil = w1.mul(0.6).add(w2.mul(0.4));

      if (!isAdditive) {
        // Dense blazing SPHERE of fire: authentic spherical silhouette + violent organic convection boil
        const radialBoil = boil.mul(0.068).mul(clamp(turbulence, float(0.45), float(1.35)));
        material.positionNode = p.add(normalLocal.mul(radialBoil));
        return;
      }

      // Outer additive roaring flame-lick mantle sweeping smoothly backward off the blazing sphere
      const tailFactor = smoothstep(float(0.16), float(-0.48), p.z);
      const ridge = float(1.0).sub(abs(w1));
      const tongue = ridge.mul(0.65).add(w2.mul(0.35));
      const swirlX = sin(stream.mul(0.95).add(p.y.mul(4.5))).mul(0.16).mul(tailFactor);
      const swirlY = cos(stream.mul(0.88).add(p.x.mul(4.5))).mul(0.16).mul(tailFactor);
      const radialDisp = tongue.mul(float(0.065).add(tailFactor.mul(0.16))).mul(clamp(turbulence, float(0.4), float(1.35)));
      const tailStretch = pow(tailFactor, float(1.65)).mul(float(0.42).add(tongue.mul(0.28))).negate();

      material.positionNode = p
        .add(normalLocal.mul(radialDisp))
        .add(vec3(swirlX, swirlY, tailStretch));
      return;
    }

    // Volcanic explosion dome: boiling rising cauliflower billows pinned cleanly at floor base
    const rise = t.mul(5.2).add(seedShift);
    const w1 = sin(p.x.mul(6.8).add(rise)).mul(cos(p.z.mul(6.4).sub(rise.mul(0.8)))).mul(sin(p.y.mul(5.8).sub(rise)));
    const w2 = sin(p.x.mul(13.2).sub(p.y.mul(12.4)).add(p.z.mul(12.8)).sub(rise.mul(1.5)));
    const cauliflower = abs(w1).mul(0.68).add(w2.mul(0.32));
    const baseGate = isHemisphere ? smoothstep(float(0.02), float(0.2), p.y) : float(1.0);
    const amp = float(0.16).mul(clamp(turbulence, float(0.45), float(1.3))).mul(baseGate);
    material.positionNode = p.add(normalLocal.mul(cauliflower.mul(amp)));
    return;
  }

  const pulseSpeed = look === EVfxEnergy.Lightning ? float(14.0) : float(4.2);
  const freq = look === EVfxEnergy.Lightning ? float(12.5) : float(6.8);
  const ripple = sin(p.x.mul(freq).add(t.mul(pulseSpeed)).add(seedShift))
    .mul(cos(p.y.mul(freq).sub(t.mul(pulseSpeed.mul(0.82)))))
    .mul(sin(p.z.mul(freq).add(t.mul(pulseSpeed.mul(0.64)))));
  const baseGate = isHemisphere ? smoothstep(float(0.02), float(0.18), p.y) : float(1.0);
  const amp = (look === EVfxEnergy.Lightning ? float(0.085) : float(0.055))
    .mul(clamp(turbulence, float(0.3), float(1.25)))
    .mul(baseGate);
  material.positionNode = p.add(normalLocal.mul(ripple.mul(amp)));
}

/**
 * Camera-facing billboard vertex position in clip space (`billboardClipPosition`).
 */
export function billboardClipPosition(sizeNode: TslFloat): TslVec4 {
  const mvOrigin = modelViewMatrix.mul(vec4(0, 0, 0, 1));
  const offsetView = vec4(
    mvOrigin.x.add(positionLocal.x.mul(sizeNode)),
    mvOrigin.y.add(positionLocal.y.mul(sizeNode)),
    mvOrigin.z,
    float(1),
  );
  return cameraProjectionMatrix.mul(offsetView);
}

/**
 * Uniformly scaled mesh clip position (`scaledClipPosition`).
 */
export function scaledClipPosition(scaleNode: TslFloat): TslVec4 {
  const scaled = vec4(positionLocal.xyz.mul(scaleNode), float(1));
  return cameraProjectionMatrix.mul(modelViewMatrix.mul(scaled));
}

export function createSparkUniforms(
  pattern: EVfxSparkPattern,
  spread: number,
  speed: number,
  size: number,
  coneAngle: number,
): IVfxSparkUniforms {
  return {
    spread: uniform(spread),
    speed: uniform(speed),
    size: uniform(size),
    activeRatio: uniform(1),
    pattern: uniform(pattern),
    coneAngle: uniform(coneAngle),
    gravity: uniform(pattern === EVfxSparkPattern.RadialBurst || pattern === EVfxSparkPattern.FallingDebris ? 1.8 : -0.35),
    scale: uniform(1),
  };
}

/**
 * Shared deterministic particle age [0, 1] used by both `applyInstancedSparkKernel` and
 * `sparkShape` so 4×4 Houdini flipbooks animate in exact sync with each particle's lifetime.
 */
export function computeSparkParticleAge(
  clock: IVfxClock,
  lifetime: IVfxLifetime,
  age: TslFloat,
  sparkUniforms: IVfxSparkUniforms,
  isWakeTrail: boolean = false,
): TslFloat {
  const aParams = attribute('aParams', 'vec4');
  const loopPhase = fract(
    clock.seconds
      .mul(clock.motion)
      .mul(sparkUniforms.speed)
      .mul(isWakeTrail ? 1.35 : 0.55)
      .add(aParams.w),
  );
  return isWakeTrail
    ? loopPhase
    : select(
        lifetime.looping.greaterThan(float(0.5)),
        loopPhase,
        clamp(age.mul(1.15).sub(aParams.w.mul(0.22)), float(0), float(1)),
      );
}

/**
 * Single-draw instanced particle vertex kernel (`InstancedSparks`).
 * Supports:
 *  - `isWakeTrail`: true 3D aerodynamic wake streaming backward along `-Z` behind flying projectiles
 *    with vortex swirl & thermal buoyancy!
 *  - `isGatherPreVfx`: Pre-VFX inward-spiraling energy implosion collapsing into the caster's hands!
 *  - Standard directional patterns (RisingEmbers, OrbitingMotes, ConeSpray, IceShards, Bubbles,
 *    VineStrands, FallingDebris, RadialBurst).
 */
export function applyInstancedSparkKernel(
  material: THREE.MeshBasicNodeMaterial,
  pattern: EVfxSparkPattern,
  clock: IVfxClock,
  lifetime: IVfxLifetime,
  age: TslFloat,
  sparkUniforms: IVfxSparkUniforms,
  isWakeTrail: boolean = false,
  isGatherPreVfx: boolean = false,
): TslFloat {
  const aSeed = attribute('aSeed', 'float');
  const aDir = attribute('aDir', 'vec3');
  const aParams = attribute('aParams', 'vec4'); // x: index01, y: speedMul, z: sizeMul, w: phaseOffset

  const visible = select(aParams.x.lessThanEqual(sparkUniforms.activeRatio), float(1), float(0));
  const pAge = computeSparkParticleAge(clock, lifetime, age, sparkUniforms, isWakeTrail);

  const dist = sparkUniforms.spread.mul(pAge).mul(aParams.y).mul(sparkUniforms.scale);
  let centerLocal: TslVec3;

  if (isWakeTrail) {
    // Projectile object +Z is aligned to instantaneous velocity: stream particles backward along -Z
    const backZ = pAge.mul(sparkUniforms.spread).mul(aParams.y.mul(1.55).add(1.45)).mul(sparkUniforms.scale).negate();
    const vortexAngle = aSeed.mul(TWO_PI).add(pAge.mul(6.4)).add(clock.seconds.mul(clock.motion).mul(4.2));
    const wakeRad = float(0.14).add(pAge.mul(sparkUniforms.spread.mul(0.58).add(0.24))).mul(sparkUniforms.scale);
    const wakeX = cos(vortexAngle).mul(wakeRad).add(aDir.x.mul(0.18).mul(pAge));
    const wakeY = sin(vortexAngle).mul(wakeRad).add(pAge.mul(pAge).mul(0.52));
    centerLocal = vec3(wakeX, wakeY, backZ);
  } else if (isGatherPreVfx) {
    // Pre-VFX imploding energy spiral: particles pull inward from outer halo directly into cast center
    const inv = clamp(float(1.0).sub(pAge), float(0), float(1));
    const pullRad = pow(inv, float(1.35)).mul(sparkUniforms.spread).mul(aParams.y).mul(sparkUniforms.scale);
    const swirlAng = aSeed.mul(TWO_PI).add(pAge.mul(7.5));
    const gx = cos(swirlAng).mul(pullRad);
    const gz = sin(swirlAng).mul(pullRad);
    const gy = aDir.y.sub(0.5).mul(pullRad.mul(1.15));
    centerLocal = vec3(gx, gy, gz);
  } else {
    switch (pattern) {
      case EVfxSparkPattern.RisingEmbers: {
        const swayX = sin(pAge.mul(5.8).add(aSeed.mul(17.0))).mul(0.22).mul(sparkUniforms.spread);
        const swayZ = cos(pAge.mul(5.1).add(aSeed.mul(23.0))).mul(0.22).mul(sparkUniforms.spread);
        const baseX = aDir.x.mul(sparkUniforms.spread).mul(0.46);
        const baseZ = aDir.z.mul(sparkUniforms.spread).mul(0.46);
        const riseY = pAge.mul(sparkUniforms.spread.mul(0.85).add(0.42)).mul(aParams.y);
        centerLocal = vec3(baseX.add(swayX), riseY, baseZ.add(swayZ));
        break;
      }

      case EVfxSparkPattern.OrbitingMotes: {
        const angle = aSeed.mul(TWO_PI).add(clock.seconds.mul(clock.motion).mul(sparkUniforms.speed).mul(1.35));
        const rad = sparkUniforms.spread.mul(float(0.45).add(aParams.y.mul(0.45))).mul(sparkUniforms.scale);
        const bob = sin(angle.mul(2.0).add(aSeed.mul(11.0))).mul(0.32);
        centerLocal = vec3(cos(angle).mul(rad), bob.add(aDir.y.mul(0.45)), sin(angle).mul(rad));
        break;
      }

      case EVfxSparkPattern.ConeSpray: {
        const forward = pAge.mul(sparkUniforms.spread).mul(aParams.y).mul(sparkUniforms.scale);
        const fan = forward.mul(sin(sparkUniforms.coneAngle.mul(0.55)));
        const sideX = aDir.x.mul(fan);
        const liftY = aDir.y.mul(fan).mul(0.45).add(pAge.mul(0.25));
        centerLocal = vec3(sideX, liftY, forward);
        break;
      }

      case EVfxSparkPattern.IceShards: {
        const rad = sparkUniforms.spread.mul(float(0.25).add(aParams.y.mul(0.75))).mul(sparkUniforms.scale);
        const pop = smoothstep(float(0), float(0.22), pAge).mul(float(1).sub(smoothstep(float(0.72), float(1.0), pAge)));
        const ySpike = pop.mul(float(0.45).add(aParams.z.mul(0.75)));
        centerLocal = vec3(aDir.x.mul(rad), ySpike, aDir.z.mul(rad));
        break;
      }

      case EVfxSparkPattern.Bubbles: {
        const baseX = aDir.x.mul(sparkUniforms.spread).mul(0.78);
        const baseZ = aDir.z.mul(sparkUniforms.spread).mul(0.78);
        const riseY = pAge.mul(0.95).mul(aParams.y);
        centerLocal = vec3(baseX, riseY, baseZ);
        break;
      }

      case EVfxSparkPattern.VineStrands: {
        const rad = sparkUniforms.spread.mul(float(0.22).add(aParams.y.mul(0.72))).mul(sparkUniforms.scale);
        const grow = smoothstep(float(0), float(0.3), pAge).mul(float(1).sub(smoothstep(float(0.75), float(1.0), pAge)));
        const curlX = sin(pAge.mul(4.5).add(aSeed.mul(13.0))).mul(0.18);
        centerLocal = vec3(aDir.x.mul(rad).add(curlX), grow.mul(float(0.55).add(aParams.z.mul(0.55))), aDir.z.mul(rad));
        break;
      }

      case EVfxSparkPattern.FallingDebris: {
        const spreadX = aDir.x.mul(dist);
        const spreadZ = aDir.z.mul(dist);
        const dropY = aDir.y.mul(dist).sub(pAge.mul(pAge).mul(1.4));
        centerLocal = vec3(spreadX, dropY, spreadZ);
        break;
      }

      case EVfxSparkPattern.RadialBurst:
      default: {
        const vx = aDir.x.mul(dist);
        const vz = aDir.z.mul(dist);
        const vy = abs(aDir.y).mul(dist.mul(1.15)).sub(pAge.mul(pAge).mul(sparkUniforms.gravity).mul(0.48));
        centerLocal = vec3(vx, max(vy, float(-0.35)), vz);
        break;
      }
    }
  }

  const particleFade = smoothstep(float(0), float(0.12), pAge).mul(float(1).sub(smoothstep(float(0.58), float(1.0), pAge)));
  const vis = particleFade.mul(visible);
  // Volumetric smoke/flame billows expand organically over life while sharp sparks & gather orbs taper cleanly
  const growOverLife = isGatherPreVfx
    ? float(0.35).add(pAge.mul(0.65))
    : isWakeTrail ||
        pattern === EVfxSparkPattern.RisingEmbers ||
        pattern === EVfxSparkPattern.ConeSpray ||
        pattern === EVfxSparkPattern.Bubbles
      ? float(0.52).add(pAge.mul(0.95))
      : particleFade.mul(0.72).add(0.32);
  const quadScale = sparkUniforms.size.mul(aParams.z).mul(sparkUniforms.scale).mul(growOverLife).mul(visible);

  const mvCenter = modelViewMatrix.mul(vec4(centerLocal, float(1)));
  const viewPos = vec4(
    mvCenter.x.add(positionLocal.x.mul(quadScale)),
    mvCenter.y.add(positionLocal.y.mul(quadScale)),
    mvCenter.z,
    float(1),
  );
  const clipPos = cameraProjectionMatrix.mul(viewPos);
  material.vertexNode = select(vis.greaterThan(float(0.001)), clipPos, vec4(0.0, 0.0, -2.0, 1.0));
  material.side = THREE.DoubleSide;

  return vis;
}
