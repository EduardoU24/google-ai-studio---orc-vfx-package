import * as THREE from 'three/webgpu';
import {
  abs,
  atan,
  attribute,
  clamp,
  cos,
  exp,
  float,
  floor,
  length,
  max,
  mix,
  mod,
  pow,
  sin,
  smoothstep,
  texture,
  uv,
  vec2,
  vec3,
} from 'three/tsl';
import { EVfxEnergy } from '../contracts/types';
import { EArcaneTextureSlot, getArcaneTexture } from './arcaneTextures';
import type { IVfxClock, IVfxShapeArgs, TslFloat, TslVec2 } from './types';

function resolveCorePlateForLook(look: EVfxEnergy): EArcaneTextureSlot {
  switch (look) {
    case EVfxEnergy.Holy:
    case EVfxEnergy.Nature:
      return EArcaneTextureSlot.DivineMandala;
    case EVfxEnergy.Fire:
    case EVfxEnergy.Lightning:
    case EVfxEnergy.Frost:
    case EVfxEnergy.Acid:
      return EArcaneTextureSlot.ElementalCrest;
    case EVfxEnergy.Arcane:
    case EVfxEnergy.Force:
    case EVfxEnergy.Shadow:
    case EVfxEnergy.Smoke:
    default:
      return EArcaneTextureSlot.SacredCore;
  }
}

/**
 * Samples a single centered circular arcane alpha-mask plate with UV rotation,
 * radial scaling (`invScale > 1` nests the plate cleanly inside outer rings),
 * pure-black floor rejection, and circular aperture clip (zero quad-edge artifacts).
 */
function sampleRotatedArcanePlate(
  tex: THREE.Texture,
  centered: TslVec2,
  angle: TslFloat,
  invScale: TslFloat,
): TslFloat {
  const c = cos(angle);
  const s = sin(angle);
  const rotated = vec2(
    centered.x.mul(c).sub(centered.y.mul(s)),
    centered.x.mul(s).add(centered.y.mul(c)),
  ).mul(invScale);

  const rLayer = length(rotated);
  const clip = smoothstep(float(0.995), float(0.93), rLayer);
  const sampleUv = clamp(rotated.mul(0.5).add(0.5), float(0.002), float(0.998));
  const texel = texture(tex, sampleUv);
  const lum = max(texel.r, max(texel.g, texel.b));

  // Crisp black-floor rejection preserves hair-thin filigree while keeping pitch-black 100% transparent
  const cleanMask = smoothstep(float(0.11), float(0.74), lum);
  return cleanMask.mul(clip);
}

/**
 * Multi-layer counter-rotating animated arcane circle shader evaluated in a SINGLE
 * WebGPU TSL fragment pass (1 draw call):
 *  - Layer 1 (Outer): Zodiac & Elder-Futhark runic astrolabe ring rotating clockwise
 *  - Layer 2 (Mid): Interlocking Gothic clockwork gear & orbital ring counter-rotating with harmonic breathing
 *  - Layer 3 (Core): Tailored sacred dodecagram eye / draconic elemental crest / cathedral seraphic mandala
 *  - Traveling angular mana waves + soft luminous band glow
 */
export function layeredArcaneCircleShape(
  look: EVfxEnergy,
  clock: IVfxClock,
  spinSpeed: TslFloat = float(0.45),
): IVfxShapeArgs {
  const centered = uv().sub(0.5).mul(2.0);
  const r = length(centered);
  const angle = atan(centered.y, centered.x);
  const t = clock.seconds.mul(clock.motion);
  const rotBase = t.mul(spinSpeed);

  const outerTex = getArcaneTexture(EArcaneTextureSlot.OuterRing);
  const gearTex = getArcaneTexture(EArcaneTextureSlot.GearRing);
  const coreTex = getArcaneTexture(resolveCorePlateForLook(look));

  // Layer 1: Outer runic zodiac astrolabe ring (clockwise)
  const outerPlate = sampleRotatedArcanePlate(outerTex, centered, rotBase.mul(0.52), float(1.01));
  const outerWave = sin(angle.mul(2.0).sub(t.mul(2.3))).mul(0.24).add(0.86);
  const outerLayer = clamp(outerPlate.mul(outerWave), float(0), float(1));

  // Layer 2: Middle clockwork gear & orbital astrolabe ring (counter-rotating + harmonic breath)
  const gearBreath = float(1.46).add(sin(t.mul(2.1)).mul(0.045));
  const gearPlate = sampleRotatedArcanePlate(gearTex, centered, rotBase.negate().mul(0.94), gearBreath);
  const gearWave = sin(angle.mul(-3.0).add(t.mul(3.1))).mul(0.22).add(0.9);
  const gearLayer = clamp(gearPlate.mul(gearWave), float(0), float(1));

  // Layer 3: Inner sacred / elemental / divine core seal (gentle clockwise + inverse breath)
  const coreBreath = float(2.04).sub(sin(t.mul(2.5).add(1.1)).mul(0.06));
  const corePlate = sampleRotatedArcanePlate(coreTex, centered, rotBase.mul(0.36), coreBreath);
  const corePulse = sin(t.mul(3.4).sub(r.mul(7.0))).mul(0.18).add(0.96);
  const coreLayer = clamp(corePlate.mul(corePulse), float(0), float(1));

  // Traveling outward mana resonance wave illuminating filigree lines as it sweeps across
  const sweepR = mod(t.mul(0.55), float(1.15));
  const sweepBand = exp(pow(r.sub(sweepR).mul(5.4), float(2.0)).negate());

  // Subtle ambient mana halo kissing the runic track so the circle anchors organically to stone
  const softHalo = exp(pow(r.sub(0.76).mul(4.8), float(2.0)).negate()).mul(0.14);
  const innerAura = exp(pow(r.mul(2.6), float(2.0)).negate()).mul(0.12);
  const aperture = smoothstep(float(0.995), float(0.91), r);

  const filigree = max(outerLayer, max(gearLayer, coreLayer));
  const mask = clamp(
    filigree.mul(float(1.0).add(sweepBand.mul(0.28))).add(softHalo).add(innerAura).mul(aperture),
    float(0),
    float(1),
  );

  // Hot white-gold/cyan core peaks on fine filigree + sweeping wave highlights
  const gradient = clamp(
    coreLayer.mul(1.05).add(gearLayer.mul(0.92)).add(outerLayer.mul(0.84)).add(filigree.mul(sweepBand).mul(0.45)),
    float(0),
    float(1),
  );

  return {
    mask,
    gradient,
    domain: vec3(centered.x, centered.y, r),
  };
}

/**
 * Expanding arcane mandala shockwave (`RingWave` with `EVfxDecalShape.RuneCircle`, e.g. Radiant Smite).
 * Sweeps a bright circular ignition frontier outward, revealing the 3-layer arcane mandala behind it.
 */
export function arcaneRingWaveShape(
  look: EVfxEnergy,
  age: TslFloat,
  clock: IVfxClock,
  spinSpeed: TslFloat = float(0.55),
): IVfxShapeArgs {
  const base = layeredArcaneCircleShape(look, clock, spinSpeed);
  const centered = uv().sub(0.5).mul(2.0);
  const r = length(centered);

  const waveRadius = mix(float(0.14), float(0.96), smoothstep(float(0), float(0.86), age));
  const reveal = smoothstep(waveRadius.add(0.1), waveRadius.sub(0.06), r);
  const shockBand = exp(pow(r.sub(waveRadius).mul(10.5), float(2.0)).negate()).mul(
    float(1.0).sub(smoothstep(float(0.65), float(1.0), age)),
  );
  const aperture = smoothstep(float(0.995), float(0.91), r);

  const mask = clamp(base.mask.mul(reveal).add(shockBand.mul(0.85)).mul(aperture), float(0), float(1));
  const gradient = clamp(base.gradient.mul(reveal).add(shockBand.mul(1.1)), float(0), float(1));

  return {
    mask,
    gradient,
    domain: vec3(centered.x, centered.y, r),
  };
}

/**
 * Standalone floating arcane gear-halo ring (e.g., levitating mid-air counter-rotating caster ring).
 * Composes `GearRing` + outer border trim with hollow pitch-black center so the actor stands cleanly inside.
 */
export function floatingArcaneHaloShape(
  clock: IVfxClock,
  spinSpeed: TslFloat = float(-0.85),
): IVfxShapeArgs {
  const centered = uv().sub(0.5).mul(2.0);
  const r = length(centered);
  const angle = atan(centered.y, centered.x);
  const t = clock.seconds.mul(clock.motion);

  const gearTex = getArcaneTexture(EArcaneTextureSlot.GearRing);
  const outerTex = getArcaneTexture(EArcaneTextureSlot.OuterRing);

  const gear = sampleRotatedArcanePlate(gearTex, centered, t.mul(spinSpeed), float(1.05));
  const outer = sampleRotatedArcanePlate(outerTex, centered, t.mul(spinSpeed.negate().mul(0.45)), float(1.01));
  const wave = sin(angle.mul(3.0).add(t.mul(3.2))).mul(0.24).add(0.88);
  const hollowFade = smoothstep(float(0.36), float(0.48), r);
  const aperture = smoothstep(float(0.995), float(0.92), r);

  const filigree = max(gear, outer.mul(0.75)).mul(hollowFade).mul(aperture);
  const mask = clamp(filigree.mul(wave), float(0), float(1));
  const gradient = clamp(filigree.mul(1.08), float(0), float(1));

  return {
    mask,
    gradient,
    domain: vec3(centered.x, centered.y, r),
  };
}

/**
 * Standalone spinning arcane core seal plate (e.g., grimoire hovering crest above open spellbook pages).
 */
export function arcaneCorePlateShape(
  look: EVfxEnergy,
  clock: IVfxClock,
  spinSpeed: TslFloat = float(0.65),
): IVfxShapeArgs {
  const centered = uv().sub(0.5).mul(2.0);
  const r = length(centered);
  const t = clock.seconds.mul(clock.motion);
  const coreTex = getArcaneTexture(resolveCorePlateForLook(look));

  const core = sampleRotatedArcanePlate(coreTex, centered, t.mul(spinSpeed), float(1.04));
  const pulse = sin(t.mul(4.2).sub(r.mul(6.0))).mul(0.2).add(0.95);
  const softCenter = exp(pow(r.mul(2.4), float(2.0)).negate()).mul(0.18);
  const mask = clamp(core.mul(pulse).add(softCenter), float(0), float(1));
  const gradient = clamp(core.mul(1.12).add(softCenter.mul(0.6)), float(0), float(1));

  return {
    mask,
    gradient,
    domain: vec3(centered.x, centered.y, r),
  };
}

/**
 * Samples one of the 4 ornate floating arcane spell crests from the 2x2 `GlyphAtlas` texture:
 *  - Quadrant 0: Winged diamond arcane eye
 *  - Quadrant 1: Celestial crescent moon & clockwork astrolabe
 *  - Quadrant 2: Thorny runic storm-bolt crown ward
 *  - Quadrant 3: Winged Gothic cathedral sunburst medallion
 */
export function arcaneGlyphCrestShape(
  quadrantIndex: TslFloat,
  clock: IVfxClock,
  spinSpeed: TslFloat = float(0.0),
): IVfxShapeArgs {
  const centered = uv().sub(0.5).mul(2.0);
  const t = clock.seconds.mul(clock.motion);
  const ang = t.mul(spinSpeed);
  const c = cos(ang);
  const s = sin(ang);
  const rot = vec2(
    centered.x.mul(c).sub(centered.y.mul(s)),
    centered.x.mul(s).add(centered.y.mul(c)),
  );

  // Soft edge clip prevents rotated quad corners from bleeding into neighboring atlas quadrants
  const maxAxis = max(abs(rot.x), abs(rot.y));
  const edgeClip = smoothstep(float(0.98), float(0.84), maxAxis);
  const localUv = clamp(rot.mul(0.46).add(0.5), float(0.02), float(0.98));

  const q = mod(floor(quadrantIndex), float(4.0));
  const qx = mod(q, float(2.0));
  const qy = floor(q.mul(0.5));
  // Three.js TextureLoader uses flipY = true, so qy = 0 maps to top half [0.5, 1.0]
  const atlasUv = vec2(
    qx.mul(0.5).add(localUv.x.mul(0.5)),
    float(1.0).sub(qy).mul(0.5).add(localUv.y.mul(0.5)),
  );

  const atlasTex = getArcaneTexture(EArcaneTextureSlot.GlyphAtlas);
  const texel = texture(atlasTex, atlasUv);
  const lum = max(texel.r, max(texel.g, texel.b));
  const cleanMask = smoothstep(float(0.12), float(0.72), lum).mul(edgeClip);

  const shimmer = sin(centered.y.mul(5.2).sub(t.mul(3.8))).mul(0.22).add(0.92);
  const mask = clamp(cleanMask.mul(shimmer), float(0), float(1));
  const gradient = clamp(cleanMask.mul(1.12), float(0), float(1));

  return {
    mask,
    gradient,
    domain: vec3(centered.x, centered.y, length(centered)),
  };
}

/**
 * Per-instance 3D floating arcane crest shape for `InstancedSparks` (`OrbitingMotes`).
 * Deterministically assigns each orbiting particle one of the 4 atlas spell crests
 * via per-instance `aSeed` with gentle individual sway/rotation at ZERO extra draw calls.
 */
export function instancedArcaneGlyphShape(clock: IVfxClock): IVfxShapeArgs {
  const aSeed = attribute('aSeed', 'float');
  const quadrant = floor(aSeed.mul(4.0));
  // Alternate gentle rock/spin direction per instance so orbiting crests feel alive
  const swaySpeed = sin(aSeed.mul(19.7)).mul(0.42);
  return arcaneGlyphCrestShape(quadrant, clock, swaySpeed);
}
