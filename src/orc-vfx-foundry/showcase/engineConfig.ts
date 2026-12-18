/**
 * APP-ONLY SHOWCASE MODULE — DO NOT IMPORT FROM `src/orc-vfx-foundry/index.ts`.
 *
 * Pure configuration contracts, weather physical parameters, EV100 camera exposure
 * math, and spell-element accent mapping for the AAA WebGPU showcase engine.
 */

export enum EWeatherPreset {
  ClearNight = 0,
  StormRain = 1,
  BlizzardSnow = 2,
  EmberAsh = 3,
}

export enum EToneMappingPreset {
  ACES = 0,
  AgX = 1,
  Neutral = 2,
}

export interface IRenderEngineSettings {
  weather: EWeatherPreset;
  toneMapping: EToneMappingPreset;
  /** Physical camera EV offset (-1.5 .. +1.5). 0.0 maps to nominal exposure 1.15. */
  exposureEv: number;
  /** White balance shift (-1.0 cool moonlit .. +1.0 warm tungsten). */
  whiteBalance: number;
  /** Filmic saturation multiplier (0.65 .. 1.45). */
  saturation: number;
  bloomEnabled: boolean;
  bloomStrength: number;
  anamorphicFlare: boolean;
  chromaticAberration: boolean;
  dofEnabled: boolean;
  vignette: boolean;
  filmGrain: boolean;
  fxaaEnabled: boolean;
  /** Dynamic render scale (0.65 .. 1.25). */
  resolutionScale: number;
  gpuParticles: boolean;
  impactDebris: boolean;
  cameraShake: boolean;
  gerstnerWater: boolean;
  windFoliage: boolean;
  volumetricSky: boolean;
}

export const DEFAULT_RENDER_SETTINGS: IRenderEngineSettings = {
  weather: EWeatherPreset.ClearNight,
  toneMapping: EToneMappingPreset.ACES,
  exposureEv: 0.0,
  whiteBalance: 0.0,
  saturation: 1.12,
  bloomEnabled: true,
  bloomStrength: 0.56,
  anamorphicFlare: true,
  chromaticAberration: true,
  dofEnabled: false,
  vignette: true,
  filmGrain: true,
  fxaaEnabled: true,
  resolutionScale: 1.0,
  gpuParticles: true,
  impactDebris: true,
  cameraShake: true,
  gerstnerWater: true,
  windFoliage: true,
  volumetricSky: true,
};

export interface IWeatherPhysicalParams {
  label: string;
  /** Surface puddle / rain wetness factor [0..1]. */
  wetness: number;
  /** Wind gust strength multiplier [0.3..2.6]. */
  windStrength: number;
  /** Wind direction XZ unit vector. */
  windDirX: number;
  windDirZ: number;
  /** Exponential height-fog density. */
  fogDensity: number;
  /** Fog RGB hex color. */
  fogColorHex: number;
  /** Cloud cover density [0..1]. */
  cloudCover: number;
  /** Rain ripple agitation on puddles and water [0..1]. */
  rainRippleStrength: number;
  /** Snow frost tinting on ground/rocks [0..1]. */
  snowAccumulation: number;
  /** Volumetric god-ray visibility [0..1]. */
  godRayStrength: number;
  /** Particle gravity (m/s^2). */
  particleGravity: number;
  /** Particle base RGB hex color. */
  particleColorHex: number;
  /** Particle size multiplier. */
  particleSize: number;
  /** Particle velocity stretch factor. */
  particleStretch: number;
}

export function getWeatherParameters(preset: EWeatherPreset): IWeatherPhysicalParams {
  switch (preset) {
    case EWeatherPreset.StormRain:
      return {
        label: 'Storm Rain',
        wetness: 1.0,
        windStrength: 2.15,
        windDirX: 0.84,
        windDirZ: 0.54,
        fogDensity: 0.032,
        fogColorHex: 0x070d17,
        cloudCover: 0.86,
        rainRippleStrength: 1.0,
        snowAccumulation: 0.0,
        godRayStrength: 0.35,
        particleGravity: -18.5,
        particleColorHex: 0x9cc8f5,
        particleSize: 0.022,
        particleStretch: 1.0,
      };
    case EWeatherPreset.BlizzardSnow:
      return {
        label: 'Blizzard',
        wetness: 0.32,
        windStrength: 1.85,
        windDirX: -0.78,
        windDirZ: 0.62,
        fogDensity: 0.036,
        fogColorHex: 0x0b1320,
        cloudCover: 0.78,
        rainRippleStrength: 0.14,
        snowAccumulation: 0.78,
        godRayStrength: 0.52,
        particleGravity: -1.85,
        particleColorHex: 0xdceeff,
        particleSize: 0.044,
        particleStretch: 0.08,
      };
    case EWeatherPreset.EmberAsh:
      return {
        label: 'Ember Ash',
        wetness: 0.18,
        windStrength: 1.45,
        windDirX: 0.68,
        windDirZ: -0.73,
        fogDensity: 0.029,
        fogColorHex: 0x130a08,
        cloudCover: 0.64,
        rainRippleStrength: 0.08,
        snowAccumulation: 0.0,
        godRayStrength: 0.42,
        particleGravity: 0.82,
        particleColorHex: 0xff8c38,
        particleSize: 0.042,
        particleStretch: 0.22,
      };
    case EWeatherPreset.ClearNight:
    default:
      return {
        label: 'Clear Night',
        wetness: 0.48,
        windStrength: 0.85,
        windDirX: 0.72,
        windDirZ: 0.69,
        fogDensity: 0.023,
        fogColorHex: 0x060a12,
        cloudCover: 0.42,
        rainRippleStrength: 0.22,
        snowAccumulation: 0.0,
        godRayStrength: 1.0,
        particleGravity: 0.12,
        particleColorHex: 0x8cc2ff,
        particleSize: 0.036,
        particleStretch: 0.06,
      };
  }
}

/**
 * Converts physical camera EV100 offset to Three.js toneMappingExposure scalar.
 * Nominal EV 0 maps to 1.15 so HDR dark-fantasy courtyard lighting pops cleanly.
 */
export function ev100ToExposure(exposureEv: number): number {
  const clamped = Math.max(-2.0, Math.min(2.0, exposureEv));
  return 1.15 * Math.pow(2, clamped * 0.65);
}

export function clampRenderSettings(next: IRenderEngineSettings): IRenderEngineSettings {
  return {
    ...next,
    exposureEv: Math.max(-1.5, Math.min(1.5, next.exposureEv)),
    whiteBalance: Math.max(-1.0, Math.min(1.0, next.whiteBalance)),
    saturation: Math.max(0.65, Math.min(1.45, next.saturation)),
    bloomStrength: Math.max(0.0, Math.min(1.25, next.bloomStrength)),
    resolutionScale: Math.max(0.65, Math.min(1.25, next.resolutionScale)),
  };
}

/**
 * Resolves a vibrant physical glow color for fracture cracks, GPU spark bursts,
 * and impact shockwave tinting from a recipe ID.
 */
export function resolveImpactElementColor(recipeId: string): number {
  const id = recipeId.toLowerCase();
  if (id.includes('fire') || id.includes('meteor') || id.includes('flame') || id.includes('inferno')) {
    return 0xff6e1c;
  }
  if (id.includes('frost') || id.includes('ice') || id.includes('blizzard') || id.includes('cold')) {
    return 0x58d4ff;
  }
  if (id.includes('lightning') || id.includes('tesla') || id.includes('thunder') || id.includes('shock')) {
    return 0x7cb8ff;
  }
  if (id.includes('poison') || id.includes('acid') || id.includes('venom') || id.includes('nature') || id.includes('heal')) {
    return 0x4ef082;
  }
  if (id.includes('shadow') || id.includes('void') || id.includes('curse') || id.includes('necro')) {
    return 0xb452ff;
  }
  if (id.includes('holy') || id.includes('radiant') || id.includes('smite') || id.includes('divine')) {
    return 0xffe07a;
  }
  return 0x62b4ff;
}

export interface IDynamicSpellLightInput {
  recipeId: string;
  isLoopProp: boolean;
  isBetween: boolean;
  hasImpact: boolean;
  elapsedSec: number;
  anticipationSec: number;
  impactSec: number;
  arcHeight: number;
  casterX: number;
  casterZ: number;
  targetX: number;
  targetZ: number;
  transportSec: number;
  motion: number;
  intensityMul: number;
}

export interface IDynamicSpellLightOutput {
  colorHex: number;
  castIntensity: number;
  castX: number;
  castY: number;
  castZ: number;
  projectileIntensity: number;
  projectileX: number;
  projectileY: number;
  projectileZ: number;
  impactIntensity: number;
  impactX: number;
  impactY: number;
  impactZ: number;
}

/**
 * Pure deterministic evaluator for real-time dynamic HDR VFX PointLights illuminating
 * the wet obsidian floor, rainwater puddles, monoliths, and hero armor during spell casting,
 * projectile flight, impact detonation, and looping world props.
 */
export function evaluateDynamicSpellLightState(
  input: IDynamicSpellLightInput,
): IDynamicSpellLightOutput {
  const colorHex = resolveImpactElementColor(input.recipeId);
  const scale = Math.max(0.2, Math.min(2.5, input.intensityMul));
  const flickerA = 0.88 + Math.sin(input.transportSec * 23.0 * input.motion) * 0.08 + Math.sin(input.transportSec * 41.0 * input.motion) * 0.04;
  const flickerB = 0.9 + Math.cos(input.transportSec * 17.5 * input.motion + 1.2) * 0.1;

  if (input.isLoopProp) {
    return {
      colorHex,
      castIntensity: 0,
      castX: input.casterX,
      castY: 1.25,
      castZ: input.casterZ,
      projectileIntensity: 0,
      projectileX: input.targetX,
      projectileY: 1.1,
      projectileZ: input.targetZ,
      impactIntensity: 11.5 * flickerA * scale,
      impactX: input.targetX,
      impactY: 1.35,
      impactZ: input.targetZ,
    };
  }

  const antSec = Math.max(0.01, input.anticipationSec);
  const elapsed = Math.max(0, input.elapsedSec);

  // 1. Caster hand ignition & release glow
  let castIntensity = 0;
  if (input.anticipationSec > 0.02) {
    if (elapsed < antSec) {
      const antU = elapsed / antSec;
      castIntensity = (1.5 + Math.pow(antU, 1.35) * 12.5) * flickerA * scale;
    } else {
      const afterAnt = elapsed - antSec;
      castIntensity = 14.0 * Math.exp(-afterAnt * 5.2) * flickerA * scale;
      if (castIntensity < 0.05) castIntensity = 0;
    }
  }

  // 2. Traveling spell projectile / beam mid-air dynamic light sweeping across wet obsidian puddles
  let projectileIntensity = 0;
  let projX = input.casterX;
  let projY = 1.25;
  let projZ = input.casterZ;

  if (input.isBetween && elapsed >= input.anticipationSec) {
    const flightDur = Math.max(0.18, input.impactSec - input.anticipationSec);
    const flightU = (elapsed - input.anticipationSec) / flightDur;
    if (flightU >= 0 && flightU <= 1.05) {
      const u = Math.max(0, Math.min(1, flightU));
      const inv = 1 - u;
      const midX = (input.casterX + input.targetX) * 0.5;
      const midY = 1.15 + Math.max(0.35, input.arcHeight);
      const midZ = (input.casterZ + input.targetZ) * 0.5;
      projX = inv * inv * input.casterX + 2 * inv * u * midX + u * u * input.targetX;
      projY = inv * inv * 1.18 + 2 * inv * u * midY + u * u * 0.82;
      projZ = inv * inv * input.casterZ + 2 * inv * u * midZ + u * u * input.targetZ;
      const env = Math.sin(Math.min(1, u * 4.5) * (Math.PI * 0.5)) * (1 - Math.max(0, (flightU - 0.92) / 0.13));
      projectileIntensity = Math.max(0, env) * 18.5 * flickerB * scale;
    }
  }

  // 3. Impact detonation HDR flash with fast flickering exponential decay
  let impactIntensity = 0;
  if (input.hasImpact && elapsed >= input.impactSec) {
    const dtHit = elapsed - input.impactSec;
    const attack = Math.min(1, dtHit / 0.035);
    impactIntensity = 28.0 * attack * Math.exp(-dtHit * 3.15) * flickerA * scale;
    if (impactIntensity < 0.06) impactIntensity = 0;
  } else if (!input.isBetween && elapsed >= input.anticipationSec) {
    // Self-centered or target-area aura/burst spell
    const dtBurst = elapsed - input.anticipationSec;
    const attack = Math.min(1, dtBurst / 0.08);
    impactIntensity = 20.0 * attack * Math.exp(-dtBurst * 2.1) * flickerB * scale;
    if (impactIntensity < 0.06) impactIntensity = 0;
  }

  return {
    colorHex,
    castIntensity,
    castX: input.casterX,
    castY: 1.32,
    castZ: input.casterZ,
    projectileIntensity,
    projectileX: projX,
    projectileY: projY,
    projectileZ: projZ,
    impactIntensity,
    impactX: input.targetX,
    impactY: 1.15,
    impactZ: input.targetZ,
  };
}

