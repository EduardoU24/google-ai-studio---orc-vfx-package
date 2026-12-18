import {
  Fn,
  abs,
  clamp,
  cos,
  float,
  floor,
  fract,
  length,
  max,
  mix,
  pow,
  sin,
  smoothstep,
  texture,
  vec2,
  vec3,
} from 'three/tsl';
import { EVfxEnergy } from '../contracts/types';
import { seededUnit } from './envelope';
import { tripleRamp } from './flatkit';
import { dissolveMask, hash21 } from './math';
import { getVfxPlasmaTexture, getVfxPyroTexture } from './vfxTextures';
import type { IVfxEnergyArgs, IVfxEnergyOutput, TslFloat, TslVec2, TslVec3 } from './types';

/**
 * Dual-layer counter-advected texture turbulence sampler driven by high-resolution
 * Houdini-style pyroclastic fire/smoke & Niagara-style plasma/caustic maps.
 * Delivers razor-crisp volumetric detail at a fraction of procedural fBm ALU cost.
 */
function sampleEnergyPattern(
  look: EVfxEnergy,
  domain: TslVec3,
  gradient: TslFloat,
  animTime: TslFloat,
  seedOffset: TslFloat,
  turbulence: TslFloat,
): TslFloat {
  const uv2: TslVec2 = domain.xy;
  const seedShift = vec2(seedOffset.mul(0.73), seedOffset.mul(0.41));
  const pyroTex = getVfxPyroTexture();
  const plasmaTex = getVfxPlasmaTexture();

  switch (look) {
    case EVfxEnergy.Fire: {
      // Dual-layer advected Houdini pyroclastic flames: base billow warps fine upward flame licks
      const baseUv = vec2(
        uv2.x.mul(0.42),
        uv2.y.mul(0.36).sub(animTime.mul(0.55)),
      ).add(seedShift);
      const basePyro = texture(pyroTex, baseUv).r;
      const warpAmt = basePyro.sub(0.45).mul(0.24).mul(turbulence);
      const fineUv = vec2(
        uv2.x.mul(0.82).add(warpAmt),
        uv2.y.mul(0.68).sub(animTime.mul(1.05)).sub(warpAmt.mul(0.5)),
      ).add(seedShift.mul(1.7));
      const finePyro = texture(pyroTex, fineUv).r;
      const wisps = pow(clamp(basePyro.mul(0.52).add(finePyro.mul(0.64)), float(0), float(1)), float(1.15));
      return clamp(wisps.mul(0.78).add(gradient.mul(0.42)), float(0), float(1));
    }

    case EVfxEnergy.Lightning: {
      // High-voltage crackling plasma web + strobing ionization surge
      const strobeStep = floor(animTime.mul(22.0));
      const strobe = float(0.86).add(sin(strobeStep.mul(17.3).add(seedOffset.mul(11.0))).mul(0.14));
      const uvA = vec2(
        uv2.x.mul(0.55).sub(animTime.mul(1.1)),
        uv2.y.mul(0.55).add(strobeStep.mul(0.19)),
      ).add(seedShift);
      const uvB = vec2(
        uv2.x.mul(1.05).add(strobeStep.mul(0.27)),
        uv2.y.mul(0.95).sub(animTime.mul(1.6)),
      ).add(seedShift.mul(1.4));
      const pA = texture(plasmaTex, uvA).r;
      const pB = texture(plasmaTex, uvB).r;
      const crackle = pow(clamp(pA.mul(0.68).add(pB.mul(0.54)), float(0), float(1)), float(1.25));
      return clamp(gradient.mul(0.72).add(crackle.mul(0.52).mul(strobe)), float(0), float(1));
    }

    case EVfxEnergy.Arcane: {
      // Counter-rotating luminous plasma caustics + ethereal mist
      const ang = animTime.mul(0.45);
      const c = cos(ang);
      const s = sin(ang);
      const rot = vec2(uv2.x.mul(c).sub(uv2.y.mul(s)), uv2.x.mul(s).add(uv2.y.mul(c)));
      const caustics = texture(plasmaTex, rot.mul(0.52).add(seedShift)).r;
      const mist = texture(
        pyroTex,
        rot.mul(0.38).add(vec2(animTime.mul(0.14), animTime.negate().mul(0.18))).add(seedShift),
      ).r;
      const radial = length(rot);
      const pulse = sin(radial.mul(10.0).sub(animTime.mul(2.4))).mul(0.5).add(0.5);
      return clamp(
        caustics.mul(0.52).add(mist.mul(0.34)).add(pulse.mul(0.18)).add(gradient.mul(0.34)),
        float(0),
        float(1),
      );
    }

    case EVfxEnergy.Frost: {
      // Razor-crisp crystalline fracture lattice + cold glacial mist drift
      const uvCrack = uv2.mul(0.58).add(vec2(animTime.mul(0.06), animTime.negate().mul(0.08))).add(seedShift);
      const uvSub = uv2.mul(1.12).sub(vec2(animTime.mul(0.09), animTime.mul(0.05))).add(seedShift.mul(1.9));
      const crystal = texture(plasmaTex, uvCrack).r;
      const frostMist = texture(pyroTex, uvSub).r;
      const shardEdge = smoothstep(float(0.08), float(0.74), crystal);
      return clamp(
        shardEdge.mul(0.62).add(frostMist.mul(0.34)).add(gradient.mul(0.36)),
        float(0),
        float(1),
      );
    }

    case EVfxEnergy.Holy: {
      // Layered cathedral god-rays + fine volumetric light dust + delicate radiant caustics
      const mistUv = vec2(uv2.x.mul(0.35), uv2.y.mul(0.28).sub(animTime.mul(0.22))).add(seedShift);
      const softMist = texture(pyroTex, mistUv).r;
      const causticVeil = texture(
        plasmaTex,
        vec2(uv2.x.mul(0.45), uv2.y.mul(0.32).sub(animTime.mul(0.32))).add(seedShift),
      ).r;

      const rayA = pow(
        sin(uv2.x.mul(5.8).add(uv2.y.mul(0.55)).add(animTime.mul(0.42)).add(seedOffset.mul(6.28)))
          .mul(0.5)
          .add(0.5),
        float(2.4),
      );
      const rayB = pow(
        sin(uv2.x.mul(11.3).sub(uv2.y.mul(0.35)).sub(animTime.mul(0.31)).add(seedOffset.mul(11.4)))
          .mul(0.5)
          .add(0.5),
        float(3.2),
      );
      const godRays = rayA.mul(0.54).add(rayB.mul(0.36));

      const moteGrid = vec2(uv2.x.mul(11.0), uv2.y.mul(14.0).sub(animTime.mul(1.4))).add(seedShift);
      const moteCell = floor(moteGrid);
      const moteLocal = fract(moteGrid).sub(0.5);
      const moteRand = hash21(moteCell);
      const moteSpot = smoothstep(float(0.24), float(0.03), length(moteLocal)).mul(
        smoothstep(float(0.84), float(0.98), moteRand),
      );

      return clamp(
        gradient.mul(0.52).add(godRays.mul(0.32)).add(softMist.mul(0.24)).add(causticVeil.mul(0.18)).add(moteSpot.mul(0.44)),
        float(0),
        float(1),
      );
    }

    case EVfxEnergy.Smoke: {
      // Volumetric billowing pyroclastic smoke with rolling eddies
      const uvA = vec2(
        uv2.x.mul(0.34).add(sin(uv2.y.mul(1.8).sub(animTime.mul(0.4))).mul(0.08)),
        uv2.y.mul(0.3).sub(animTime.mul(0.28)),
      ).add(seedShift);
      const pA = texture(pyroTex, uvA).r;
      const uvB = vec2(
        uv2.x.mul(0.68).add(pA.sub(0.5).mul(0.18)),
        uv2.y.mul(0.58).sub(animTime.mul(0.46)),
      ).add(seedShift.mul(1.5));
      const pB = texture(pyroTex, uvB).r;
      const billow = smoothstep(float(0.06), float(0.86), pA.mul(0.62).add(pB.mul(0.48)));
      return clamp(billow.mul(0.84).add(gradient.mul(0.26)), float(0), float(1));
    }

    case EVfxEnergy.Nature: {
      // Organic bioluminescent vine veins + swirling spore wisps
      const uvVein = vec2(uv2.x.mul(0.48), uv2.y.mul(0.42).sub(animTime.mul(0.28))).add(seedShift);
      const uvSpore = vec2(uv2.x.mul(0.62).add(animTime.mul(0.12)), uv2.y.mul(0.52).sub(animTime.mul(0.36))).add(seedShift);
      const veins = texture(plasmaTex, uvVein).r;
      const wisps = texture(pyroTex, uvSpore).r;
      return clamp(wisps.mul(0.52).add(veins.mul(0.44)).add(gradient.mul(0.28)), float(0), float(1));
    }

    case EVfxEnergy.Acid: {
      // Corrosive boiling venom tendrils + incandescent caustic veins
      const uvA = vec2(uv2.x.mul(0.46), uv2.y.mul(0.46).sub(animTime.mul(0.34))).add(seedShift);
      const base = texture(pyroTex, uvA).r;
      const uvB = vec2(
        uv2.x.mul(0.76).add(base.sub(0.5).mul(0.22)),
        uv2.y.mul(0.72).sub(animTime.mul(0.52)),
      ).add(seedShift.mul(1.3));
      const caustic = texture(plasmaTex, uvB).r;
      return clamp(base.mul(0.52).add(caustic.mul(0.56)).add(gradient.mul(0.24)), float(0), float(1));
    }

    case EVfxEnergy.Shadow: {
      // Abyssal curling dark smoke tendrils with ghostly eldritch edge filaments
      const uvA = vec2(
        uv2.x.mul(0.38).add(cos(uv2.y.mul(2.4).add(animTime.mul(0.5))).mul(0.1)),
        uv2.y.mul(0.38).sub(animTime.mul(0.28)),
      ).add(seedShift);
      const wispA = texture(pyroTex, uvA).r;
      const uvB = vec2(
        uv2.x.mul(0.74).sub(wispA.sub(0.5).mul(0.2)),
        uv2.y.mul(0.66).sub(animTime.mul(0.44)),
      ).add(seedShift.mul(1.8));
      const veins = texture(plasmaTex, uvB).r;
      return clamp(wispA.mul(0.68).add(veins.mul(0.34)).add(gradient.mul(0.22)), float(0), float(1));
    }

    case EVfxEnergy.Force: {
      // Telekinetic refractive caustic ripples + crisp kinetic shockwave bands
      const r = length(uv2);
      const ripple = sin(r.mul(14.0).sub(animTime.mul(3.2))).mul(0.5).add(0.5);
      const caustic = texture(
        plasmaTex,
        uv2.mul(0.55).add(vec2(animTime.mul(0.22), animTime.negate().mul(0.18))).add(seedShift),
      ).r;
      const lattice = abs(cos(uv2.x.mul(7.5).add(animTime.mul(0.5)))).mul(
        abs(cos(uv2.y.mul(7.5).sub(animTime.mul(0.5)))),
      );
      return clamp(
        caustic.mul(0.46).add(ripple.mul(0.34)).add(lattice.mul(0.22)).add(gradient.mul(0.34)),
        float(0),
        float(1),
      );
    }

    default: {
      const fallback = texture(pyroTex, uv2.mul(0.45).add(seedShift)).r;
      return clamp(fallback.mul(0.75).add(gradient.mul(0.3)), float(0), float(1));
    }
  }
}

/**
 * Continuous AAA volumetric elemental compositor (replaces legacy cel-banded shading).
 * Preserves deep moody edge contrast, textured mid-tone detail, and smooth HDR peak luminance
 * for Frost, Smoke, Nature, Acid, and Shadow without flat cartoon posterization.
 */
const composeVolumetricElementalColorFn = Fn(
  ([edgeColor, midColor, coreColor, tintColor, field, gradient, rim, intensity]: [
    TslVec3,
    TslVec3,
    TslVec3,
    TslVec3,
    TslFloat,
    TslFloat,
    TslFloat,
    TslFloat,
  ]) => {
    const combined = clamp(field.mul(0.56).add(gradient.mul(0.54)).add(rim.mul(0.36)), float(0), float(1));
    const shaped = smoothstep(float(0.05), float(0.96), combined);
    const deepShadow = edgeColor.mul(0.32);
    const c0 = mix(deepShadow, edgeColor, smoothstep(float(0.0), float(0.3), shaped));
    const c1 = mix(c0, midColor, smoothstep(float(0.24), float(0.66), shaped));
    const c2 = mix(c1, coreColor, smoothstep(float(0.6), float(0.96), shaped));
    const tinted = c2.mul(tintColor);
    const hot = pow(smoothstep(float(0.64), float(1.0), combined), float(2.1));
    return tinted
      .mul(intensity)
      .mul(float(0.72).add(shaped.mul(0.48)).add(hot.mul(1.32)))
      .add(coreColor.mul(hot.mul(0.42).mul(intensity)));
  },
).setLayout({
  name: 'orc_compose_volumetric_elemental_color',
  type: 'vec3',
  inputs: [
    { name: 'edgeColor', type: 'vec3' },
    { name: 'midColor', type: 'vec3' },
    { name: 'coreColor', type: 'vec3' },
    { name: 'tintColor', type: 'vec3' },
    { name: 'field', type: 'float' },
    { name: 'gradient', type: 'float' },
    { name: 'rim', type: 'float' },
    { name: 'intensity', type: 'float' },
  ],
});

/**
 * Physically-inspired high-contrast Blackbody Pyroclastic Fire ramp:
 * preserves full tonal separation across dark volcanic soot -> deep magma crimson
 * -> vivid roaring inferno orange -> golden solar plasma -> blinding white-gold HDR veins.
 */
const composePyroclasticFireColorFn = Fn(
  ([edgeColor, midColor, coreColor, tintColor, field, gradient, rim, intensity]: [
    TslVec3,
    TslVec3,
    TslVec3,
    TslVec3,
    TslFloat,
    TslFloat,
    TslFloat,
    TslFloat,
  ]) => {
    // Keep wide dynamic range [0..1] so dark carbon crevices and blinding solar cores coexist cleanly
    const rawHeat = gradient.mul(0.68).add(field.mul(0.44)).sub(rim.mul(0.32));
    const heat = clamp(rawHeat, float(0), float(1));
    const sootColor = vec3(0.035, 0.005, 0.002);
    const deepRed = vec3(0.52, 0.038, 0.005);
    const blazeOrange = vec3(1.0, 0.28, 0.015);
    const solarGold = vec3(1.0, 0.72, 0.12);

    const c0 = mix(sootColor, edgeColor.mul(0.48).add(deepRed.mul(0.62)), smoothstep(float(0.05), float(0.28), heat));
    const c1 = mix(c0, midColor.mul(0.52).add(blazeOrange.mul(0.6)), smoothstep(float(0.24), float(0.56), heat));
    const c2 = mix(c1, solarGold, smoothstep(float(0.52), float(0.8), heat));
    const c3 = mix(c2, coreColor, smoothstep(float(0.76), float(0.97), heat));

    const tinted = c3.mul(tintColor);
    const incandescent = pow(smoothstep(float(0.64), float(1.0), heat), float(2.15));
    const flameBody = smoothstep(float(0.14), float(0.78), heat);
    return tinted
      .mul(intensity)
      .mul(float(0.36).add(flameBody.mul(0.94)).add(incandescent.mul(2.65)))
      .add(coreColor.mul(incandescent.mul(0.95).mul(intensity)));
  },
).setLayout({
  name: 'orc_compose_pyroclastic_fire_color',
  type: 'vec3',
  inputs: [
    { name: 'edgeColor', type: 'vec3' },
    { name: 'midColor', type: 'vec3' },
    { name: 'coreColor', type: 'vec3' },
    { name: 'tintColor', type: 'vec3' },
    { name: 'field', type: 'float' },
    { name: 'gradient', type: 'float' },
    { name: 'rim', type: 'float' },
    { name: 'intensity', type: 'float' },
  ],
});

/**
 * Continuous cinema-grade HDR luminous compositor for Lightning, Holy, Force, and Arcane:
 * eliminates posterization so volumetric god-rays, optical flares, and razor plasma arcs
 * bloom naturally through ACES Filmic tone mapping.
 */
const composeLuminousColorFn = Fn(
  ([edgeColor, midColor, coreColor, tintColor, field, gradient, rim, intensity]: [
    TslVec3,
    TslVec3,
    TslVec3,
    TslVec3,
    TslFloat,
    TslFloat,
    TslFloat,
    TslFloat,
  ]) => {
    const energy = clamp(gradient.mul(0.66).add(field.mul(0.4)).add(rim.mul(0.46)), float(0), float(1));
    const shaped = smoothstep(float(0.05), float(0.96), energy);
    const ramped = tripleRamp(edgeColor, midColor, coreColor, shaped);
    const tinted = ramped.mul(tintColor);
    const hot = pow(smoothstep(float(0.56), float(1.0), energy), float(2.05));
    return tinted
      .mul(intensity)
      .mul(float(0.92).add(hot.mul(1.85)))
      .add(coreColor.mul(hot.mul(0.78).mul(intensity)));
  },
).setLayout({
  name: 'orc_compose_luminous_color',
  type: 'vec3',
  inputs: [
    { name: 'edgeColor', type: 'vec3' },
    { name: 'midColor', type: 'vec3' },
    { name: 'coreColor', type: 'vec3' },
    { name: 'tintColor', type: 'vec3' },
    { name: 'field', type: 'float' },
    { name: 'gradient', type: 'float' },
    { name: 'rim', type: 'float' },
    { name: 'intensity', type: 'float' },
  ],
});

/**
 * Shared energy compositor — single signature for all 10 looks.
 * Invariants:
 *  - Consumes only `IVfxShapeArgs` (`mask`, `gradient`, `domain`).
 *  - `clock.motion = 0` freezes internal turbulence/flicker while preserving full visibility/color.
 *  - `clock.rate` controls playback rate without shifting color or alpha curves.
 */
export function composeEnergy(args: IVfxEnergyArgs): IVfxEnergyOutput {
  const { look, shape, clock, lifetime, uniforms, envelope, rim, fastMode } = args;
  const seedOffset = seededUnit(lifetime.seed, float(1.7));

  // Motion uniform strictly gates internal animation phase; alpha/color remain intact when motion == 0.
  const animTime = clock.seconds.mul(clock.motion).mul(uniforms.speed);

  const isLuminousLook =
    look === EVfxEnergy.Lightning ||
    look === EVfxEnergy.Holy ||
    look === EVfxEnergy.Force ||
    look === EVfxEnergy.Arcane;

  // Preserve full dark-to-bright tonal range in fastMode so Fire trails/bursts never wash out pale
  const field = fastMode
    ? clamp(
        texture(
          isLuminousLook ? getVfxPlasmaTexture() : getVfxPyroTexture(),
          shape.domain.xy.mul(0.52).add(vec2(animTime.mul(0.24), animTime.negate().mul(0.32))).add(seedOffset),
        )
          .r.mul(0.48)
          .add(shape.gradient.mul(0.62)),
        float(0),
        float(1),
      )
    : sampleEnergyPattern(
        look,
        shape.domain,
        shape.gradient,
        animTime,
        seedOffset,
        uniforms.turbulence,
      );

  // Preserve crisp sprite/atlas/shockwave/crater/trail silhouettes at full envelope; erode organically on fade-out
  const fadeOutProgress = float(1.0).sub(envelope);
  const fadeErosion = uniforms.erosion.mul(fastMode ? 0.32 : 0.65).add(fadeOutProgress.mul(isLuminousLook ? 0.24 : 0.42));
  const dissolved =
    fastMode || look === EVfxEnergy.Lightning
      ? clamp(
          shape.mask.mul(
            smoothstep(
              fadeErosion.mul(0.52),
              fadeErosion.mul(0.52).add(0.2),
              shape.mask.add(field.mul(0.24)),
            ),
          ),
          float(0),
          float(1),
        )
      : look === EVfxEnergy.Holy
        ? clamp(
            shape.mask
              .mul(float(0.72).add(field.mul(0.48)))
              .mul(smoothstep(fadeErosion.mul(0.48), fadeErosion.mul(0.48).add(0.26), shape.mask.add(0.16))),
            float(0),
            float(1),
          )
        : dissolveMask(shape.mask, field, fadeErosion, uniforms.softness);

  // Rim reinforcement for shells/domes/force fields
  const rimContrib = clamp(rim, float(0), float(1)).mul(0.75);
  const alpha = clamp(
    max(dissolved, shape.mask.mul(rimContrib)).mul(envelope).mul(uniforms.opacity),
    float(0),
    float(1),
  );

  const edgeVec = vec3(uniforms.colorEdge.r, uniforms.colorEdge.g, uniforms.colorEdge.b);
  const midVec = vec3(uniforms.colorMid.r, uniforms.colorMid.g, uniforms.colorMid.b);
  const coreVec = vec3(uniforms.colorCore.r, uniforms.colorCore.g, uniforms.colorCore.b);
  const tintVec = vec3(uniforms.tint.r, uniforms.tint.g, uniforms.tint.b);

  const finalColor =
    look === EVfxEnergy.Fire
      ? composePyroclasticFireColorFn(
          edgeVec,
          midVec,
          coreVec,
          tintVec,
          field,
          shape.gradient,
          rim,
          uniforms.intensity,
        )
      : isLuminousLook
        ? composeLuminousColorFn(
            edgeVec,
            midVec,
            coreVec,
            tintVec,
            field,
            shape.gradient,
            rim,
            uniforms.intensity,
          )
        : composeVolumetricElementalColorFn(
            edgeVec,
            midVec,
            coreVec,
            tintVec,
            field,
            shape.gradient,
            rim,
            uniforms.intensity,
          );

  return {
    color: finalColor,
    alpha,
  };
}

/**
 * ORC-named alias for the shared energy compositor.
 */
export function energyNode(args: IVfxEnergyArgs): IVfxEnergyOutput {
  return composeEnergy(args);
}
