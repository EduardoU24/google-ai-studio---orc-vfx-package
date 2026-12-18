import * as THREE from 'three/webgpu';

/**
 * High-resolution AAA VFX sprite, atlas, ribbon, decal, and noise texture suite
 * served from `/assets/textures/` and sampled linearly in WebGPU TSL shaders.
 *
 * - Tileable fields (`RepeatWrapping`): `PyroNoise`, `PlasmaCaustic`, `PropStone`, `PropMetal`
 * - Directional ribbon streak (`RepeatWrapping` on U, `ClampToEdgeWrapping` on V): `BeamStreak`
 * - Isolated sprites & 2×2 atlases (`ClampToEdgeWrapping`):
 *   `ImpactBurst`, `ShockwaveRing`, `GroundCrater`, `SmokeAtlas`, `SparkAtlas`
 */
export enum EVfxTextureSlot {
  PyroNoise = 'vfx-pyro-noise',
  PlasmaCaustic = 'vfx-plasma-caustic',
  ImpactBurst = 'vfx-impact-burst',
  ShockwaveRing = 'vfx-shockwave-ring',
  GroundCrater = 'vfx-ground-crater',
  SmokeAtlas = 'vfx-smoke-atlas',
  SparkAtlas = 'vfx-spark-atlas',
  BeamStreak = 'vfx-beam-streak',
  PropStone = 'medieval-stone',
  PropMetal = 'aged-metal-armor',
}

export const VFX_TEXTURE_PATHS: Readonly<Record<EVfxTextureSlot, string>> = {
  [EVfxTextureSlot.PyroNoise]: '/assets/textures/vfx-pyro-noise.jpg',
  [EVfxTextureSlot.PlasmaCaustic]: '/assets/textures/vfx-plasma-caustic.jpg',
  [EVfxTextureSlot.ImpactBurst]: '/assets/textures/vfx-impact-burst.jpg',
  [EVfxTextureSlot.ShockwaveRing]: '/assets/textures/vfx-shockwave-ring.jpg',
  [EVfxTextureSlot.GroundCrater]: '/assets/textures/vfx-ground-crater.jpg',
  [EVfxTextureSlot.SmokeAtlas]: '/assets/textures/vfx-smoke-atlas.jpg',
  [EVfxTextureSlot.SparkAtlas]: '/assets/textures/vfx-spark-atlas.jpg',
  [EVfxTextureSlot.BeamStreak]: '/assets/textures/vfx-beam-streak.jpg',
  [EVfxTextureSlot.PropStone]: '/assets/textures/medieval-stone.jpg',
  [EVfxTextureSlot.PropMetal]: '/assets/textures/aged-metal-armor.jpg',
};

const textureCache = new Map<EVfxTextureSlot, THREE.Texture>();
let sharedLoader: THREE.TextureLoader | null = null;

function isColorSlot(slot: EVfxTextureSlot): boolean {
  return slot === EVfxTextureSlot.PropStone || slot === EVfxTextureSlot.PropMetal;
}

function isClampedPlate(slot: EVfxTextureSlot): boolean {
  return (
    slot === EVfxTextureSlot.ImpactBurst ||
    slot === EVfxTextureSlot.ShockwaveRing ||
    slot === EVfxTextureSlot.GroundCrater ||
    slot === EVfxTextureSlot.SmokeAtlas ||
    slot === EVfxTextureSlot.SparkAtlas
  );
}

function createFallbackTexture(slot: EVfxTextureSlot): THREE.DataTexture {
  const size = 4;
  const data = new Uint8Array(size * size * 4);
  const colorTex = isColorSlot(slot);
  for (let i = 0; i < size * size; i += 1) {
    const v = colorTex ? 110 + ((i * 29) % 55) : 140 + ((i * 43) % 95);
    data[i * 4] = v;
    data[i * 4 + 1] = v;
    data[i * 4 + 2] = v;
    data[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = colorTex ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = isClampedPlate(slot) ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.wrapT =
    isClampedPlate(slot) || slot === EVfxTextureSlot.BeamStreak
      ? THREE.ClampToEdgeWrapping
      : THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Returns a shared singleton `THREE.Texture` for the requested VFX/prop texture slot.
 * Safe in both browser WebGPU runtime and headless Node.js unit tests.
 */
export function getVfxTexture(slot: EVfxTextureSlot): THREE.Texture {
  const existing = textureCache.get(slot);
  if (existing) {
    return existing;
  }

  let tex: THREE.Texture;
  if (typeof Image === 'function') {
    if (!sharedLoader) {
      sharedLoader = new THREE.TextureLoader();
    }
    tex = sharedLoader.load(VFX_TEXTURE_PATHS[slot]);
    tex.colorSpace = isColorSlot(slot) ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.wrapS = isClampedPlate(slot) ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    tex.wrapT =
      isClampedPlate(slot) || slot === EVfxTextureSlot.BeamStreak
        ? THREE.ClampToEdgeWrapping
        : THREE.RepeatWrapping;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = 8;
  } else {
    tex = createFallbackTexture(slot);
  }

  textureCache.set(slot, tex);
  return tex;
}

export function getVfxPyroTexture(): THREE.Texture {
  return getVfxTexture(EVfxTextureSlot.PyroNoise);
}

export function getVfxPlasmaTexture(): THREE.Texture {
  return getVfxTexture(EVfxTextureSlot.PlasmaCaustic);
}

export function getVfxImpactBurstTexture(): THREE.Texture {
  return getVfxTexture(EVfxTextureSlot.ImpactBurst);
}

export function getVfxShockwaveRingTexture(): THREE.Texture {
  return getVfxTexture(EVfxTextureSlot.ShockwaveRing);
}

export function getVfxGroundCraterTexture(): THREE.Texture {
  return getVfxTexture(EVfxTextureSlot.GroundCrater);
}

export function getVfxSmokeAtlasTexture(): THREE.Texture {
  return getVfxTexture(EVfxTextureSlot.SmokeAtlas);
}

export function getVfxSparkAtlasTexture(): THREE.Texture {
  return getVfxTexture(EVfxTextureSlot.SparkAtlas);
}

export function getVfxBeamStreakTexture(): THREE.Texture {
  return getVfxTexture(EVfxTextureSlot.BeamStreak);
}

export function getPropStoneTexture(): THREE.Texture {
  return getVfxTexture(EVfxTextureSlot.PropStone);
}

export function getPropMetalTexture(): THREE.Texture {
  return getVfxTexture(EVfxTextureSlot.PropMetal);
}

/**
 * Eagerly preloads all 10 VFX sprite, atlas, ribbon, decal, noise & prop textures during boot.
 */
export function preloadVfxTextures(): void {
  for (const slot of Object.values(EVfxTextureSlot)) {
    getVfxTexture(slot);
  }
}

export function disposeVfxTextures(): void {
  for (const tex of textureCache.values()) {
    tex.dispose();
  }
  textureCache.clear();
}
