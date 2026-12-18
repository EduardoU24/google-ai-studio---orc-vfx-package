import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { EVfxEnergy, EVfxQualityTier, type IVfxStyle } from '../contracts/types';
import type {
  IVfxClock,
  IVfxEnergyArgs,
  IVfxEnergyUniforms,
  IVfxLifetime,
  IVfxShapeArgs,
  TslFloat,
} from './types';

export interface IEnergyLookPreset {
  coreHex: number;
  midHex: number;
  edgeHex: number;
  defaultIntensity: number;
  defaultTurbulence: number;
  defaultErosion: number;
  defaultRimPower: number;
  defaultBands: number;
  defaultSoftness: number;
  defaultSpeed: number;
}

export const ENERGY_PRESETS: Readonly<Record<EVfxEnergy, IEnergyLookPreset>> = {
  [EVfxEnergy.Fire]: {
    coreHex: 0xfff8dc,
    midHex: 0xff6210,
    edgeHex: 0x4a0b04,
    defaultIntensity: 2.1,
    defaultTurbulence: 0.85,
    defaultErosion: 0.2,
    defaultRimPower: 2.1,
    defaultBands: 4,
    defaultSoftness: 0.16,
    defaultSpeed: 1.25,
  },
  [EVfxEnergy.Lightning]: {
    coreHex: 0xffffff,
    midHex: 0x38b6ff,
    edgeHex: 0x1c14a8,
    defaultIntensity: 2.95,
    defaultTurbulence: 1.2,
    defaultErosion: 0.03,
    defaultRimPower: 2.6,
    defaultBands: 5,
    defaultSoftness: 0.14,
    defaultSpeed: 1.95,
  },
  [EVfxEnergy.Arcane]: {
    coreHex: 0xe2fbff,
    midHex: 0x8f4cff,
    edgeHex: 0x260c63,
    defaultIntensity: 1.95,
    defaultTurbulence: 0.52,
    defaultErosion: 0.15,
    defaultRimPower: 2.5,
    defaultBands: 4,
    defaultSoftness: 0.14,
    defaultSpeed: 0.88,
  },
  [EVfxEnergy.Frost]: {
    coreHex: 0xf4fdff,
    midHex: 0x4cc7f5,
    edgeHex: 0x0d2f66,
    defaultIntensity: 1.9,
    defaultTurbulence: 0.44,
    defaultErosion: 0.16,
    defaultRimPower: 2.8,
    defaultBands: 5,
    defaultSoftness: 0.08,
    defaultSpeed: 0.48,
  },
  [EVfxEnergy.Holy]: {
    coreHex: 0xfffff6,
    midHex: 0xffbe42,
    edgeHex: 0x6b3508,
    defaultIntensity: 2.05,
    defaultTurbulence: 0.24,
    defaultErosion: 0.05,
    defaultRimPower: 2.4,
    defaultBands: 5,
    defaultSoftness: 0.32,
    defaultSpeed: 0.55,
  },
  [EVfxEnergy.Smoke]: {
    coreHex: 0x6a6462,
    midHex: 0x2d292c,
    edgeHex: 0x0e0d12,
    defaultIntensity: 0.68,
    defaultTurbulence: 0.58,
    defaultErosion: 0.22,
    defaultRimPower: 1.5,
    defaultBands: 3,
    defaultSoftness: 0.36,
    defaultSpeed: 0.55,
  },
  [EVfxEnergy.Nature]: {
    coreHex: 0xe6f8a8,
    midHex: 0x4bc86b,
    edgeHex: 0x164a28,
    defaultIntensity: 1.5,
    defaultTurbulence: 0.44,
    defaultErosion: 0.2,
    defaultRimPower: 2.2,
    defaultBands: 4,
    defaultSoftness: 0.18,
    defaultSpeed: 0.7,
  },
  [EVfxEnergy.Acid]: {
    coreHex: 0xe9ff7a,
    midHex: 0x84d620,
    edgeHex: 0x244a10,
    defaultIntensity: 1.55,
    defaultTurbulence: 0.65,
    defaultErosion: 0.3,
    defaultRimPower: 2.1,
    defaultBands: 4,
    defaultSoftness: 0.14,
    defaultSpeed: 0.78,
  },
  [EVfxEnergy.Shadow]: {
    coreHex: 0xc299ff,
    midHex: 0x4c2473,
    edgeHex: 0x140d1d,
    defaultIntensity: 1.32,
    defaultTurbulence: 0.62,
    defaultErosion: 0.26,
    defaultRimPower: 2.9,
    defaultBands: 4,
    defaultSoftness: 0.2,
    defaultSpeed: 0.62,
  },
  [EVfxEnergy.Force]: {
    coreHex: 0xf4fdff,
    midHex: 0x48c2ff,
    edgeHex: 0x16388a,
    defaultIntensity: 1.85,
    defaultTurbulence: 0.32,
    defaultErosion: 0.06,
    defaultRimPower: 3.1,
    defaultBands: 5,
    defaultSoftness: 0.14,
    defaultSpeed: 0.9,
  },
};

export interface IClockOptions {
  seconds?: number;
  rate?: number;
  motion?: number;
}

export function createClock(options?: IClockOptions): IVfxClock {
  const opts = options ?? {};
  return {
    seconds: uniform(opts.seconds ?? 0),
    rate: uniform(opts.rate ?? 1),
    motion: uniform(opts.motion ?? 1),
  };
}

export interface ILifetimeOptions {
  bornAt?: number;
  duration?: number;
  fadeIn?: number;
  hold?: number;
  fadeOut?: number;
  seed?: number;
  looping?: boolean;
}

export function createLifetime(options?: ILifetimeOptions): IVfxLifetime {
  const opts = options ?? {};
  return {
    bornAt: uniform(opts.bornAt ?? 0),
    duration: uniform(opts.duration ?? 1),
    fadeIn: uniform(opts.fadeIn ?? 0.12),
    hold: uniform(opts.hold ?? 0.52),
    fadeOut: uniform(opts.fadeOut ?? 0.36),
    seed: uniform(opts.seed ?? 1),
    looping: uniform(opts.looping ? 1 : 0),
  };
}

export interface IRespawnOptions {
  bornAt: number;
  seed: number;
  duration?: number;
  fadeIn?: number;
  hold?: number;
  fadeOut?: number;
  looping?: boolean;
}

/**
 * Re-arms a pooled effect instance strictly through uniform writes (zero geometry or shader allocation).
 */
export function respawn(lifetime: IVfxLifetime, options: IRespawnOptions): void {
  lifetime.bornAt.value = options.bornAt;
  lifetime.seed.value = options.seed;
  if (options.duration !== undefined) {
    lifetime.duration.value = Math.max(options.duration, 0.01);
  }
  if (options.fadeIn !== undefined) {
    lifetime.fadeIn.value = options.fadeIn;
  }
  if (options.hold !== undefined) {
    lifetime.hold.value = options.hold;
  }
  if (options.fadeOut !== undefined) {
    lifetime.fadeOut.value = options.fadeOut;
  }
  if (options.looping !== undefined) {
    lifetime.looping.value = options.looping ? 1 : 0;
  }
}

export function isExpired(lifetime: IVfxLifetime, clock: IVfxClock): boolean {
  if (lifetime.looping.value > 0.5) {
    return false;
  }
  const elapsed = (clock.seconds.value - lifetime.bornAt.value) * Math.max(clock.rate.value, 0);
  return elapsed >= lifetime.duration.value;
}

export interface IEnergyUniformOverrides {
  intensity?: number;
  opacity?: number;
  turbulence?: number;
  erosion?: number;
  rimPower?: number;
  bands?: number;
  octaves?: number;
  speed?: number;
  softness?: number;
  scale?: number;
}

export function octavesForQuality(quality: EVfxQualityTier): number {
  if (quality === EVfxQualityTier.Low) return 1;
  if (quality === EVfxQualityTier.Medium) return 2;
  return 3;
}

export function createEnergyUniforms(
  look: EVfxEnergy,
  overrides?: IEnergyUniformOverrides,
): IVfxEnergyUniforms {
  const preset = ENERGY_PRESETS[look];
  const ov = overrides ?? {};
  return {
    colorCore: uniform(new THREE.Color(preset.coreHex)),
    colorMid: uniform(new THREE.Color(preset.midHex)),
    colorEdge: uniform(new THREE.Color(preset.edgeHex)),
    tint: uniform(new THREE.Color(1, 1, 1)),
    intensity: uniform(ov.intensity ?? preset.defaultIntensity),
    opacity: uniform(ov.opacity ?? 0.92),
    turbulence: uniform(ov.turbulence ?? preset.defaultTurbulence),
    erosion: uniform(ov.erosion ?? preset.defaultErosion),
    rimPower: uniform(ov.rimPower ?? preset.defaultRimPower),
    bands: uniform(ov.bands ?? preset.defaultBands),
    octaves: uniform(ov.octaves ?? 3),
    speed: uniform(ov.speed ?? preset.defaultSpeed),
    softness: uniform(ov.softness ?? preset.defaultSoftness),
    scale: uniform(ov.scale ?? 1),
  };
}

export function applyStyleToUniforms(
  u: IVfxEnergyUniforms,
  style: IVfxStyle,
  baseIntensity: number,
  baseOpacity: number,
  intensityMultiplier: number,
  quality: EVfxQualityTier,
): void {
  u.tint.value.setRGB(style.tint.r, style.tint.g, style.tint.b);
  u.intensity.value = Math.max(0.05, baseIntensity * intensityMultiplier);
  u.opacity.value = Math.min(1, Math.max(0, baseOpacity * style.opacity));
  u.scale.value = Math.max(0.1, style.scale);
  u.octaves.value = octavesForQuality(quality);
}

export function energyArgs(
  look: EVfxEnergy,
  shape: IVfxShapeArgs,
  clock: IVfxClock,
  lifetime: IVfxLifetime,
  uniforms: IVfxEnergyUniforms,
  envelope: TslFloat,
  rim: TslFloat,
): IVfxEnergyArgs {
  return {
    look,
    shape,
    clock,
    lifetime,
    uniforms,
    envelope,
    rim,
  };
}
