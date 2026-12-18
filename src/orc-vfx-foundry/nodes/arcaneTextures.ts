import * as THREE from 'three/webgpu';

/**
 * Generated dark-fantasy arcane alpha-mask plates served from `/assets/arcane/`.
 * Pure white calligraphic filigree on solid `#000000` pitch-black backgrounds,
 * sampled linearly in WebGPU TSL shaders with zero extra draw calls.
 */
export enum EArcaneTextureSlot {
  OuterRing = 'outer-ring',
  GearRing = 'gear-ring',
  SacredCore = 'sacred-core',
  ElementalCrest = 'elemental-crest',
  DivineMandala = 'divine-mandala',
  GlyphAtlas = 'glyph-atlas',
}

export const ARCANE_TEXTURE_PATHS: Readonly<Record<EArcaneTextureSlot, string>> = {
  [EArcaneTextureSlot.OuterRing]: '/assets/arcane/outer-ring.jpg',
  [EArcaneTextureSlot.GearRing]: '/assets/arcane/gear-ring.jpg',
  [EArcaneTextureSlot.SacredCore]: '/assets/arcane/sacred-core.jpg',
  [EArcaneTextureSlot.ElementalCrest]: '/assets/arcane/elemental-crest.jpg',
  [EArcaneTextureSlot.DivineMandala]: '/assets/arcane/divine-mandala.jpg',
  [EArcaneTextureSlot.GlyphAtlas]: '/assets/arcane/glyph-atlas.jpg',
};

const textureCache = new Map<EArcaneTextureSlot, THREE.Texture>();
let sharedLoader: THREE.TextureLoader | null = null;

function createFallbackMaskTexture(): THREE.DataTexture {
  // 2x2 white RGBA luminance mask for headless Node.js unit test execution
  const data = new Uint8Array([
    255, 255, 255, 255,
    255, 255, 255, 255,
    255, 255, 255, 255,
    255, 255, 255, 255,
  ]);
  const tex = new THREE.DataTexture(data, 2, 2, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Returns a shared singleton `THREE.Texture` for the requested arcane plate slot.
 * Safe in both browser WebGPU runtime and headless Node.js test environments.
 */
export function getArcaneTexture(slot: EArcaneTextureSlot): THREE.Texture {
  const existing = textureCache.get(slot);
  if (existing) {
    return existing;
  }

  let tex: THREE.Texture;
  if (typeof Image === 'function') {
    if (!sharedLoader) {
      sharedLoader = new THREE.TextureLoader();
    }
    tex = sharedLoader.load(ARCANE_TEXTURE_PATHS[slot]);
    tex.colorSpace = THREE.NoColorSpace;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = 4;
  } else {
    tex = createFallbackMaskTexture();
  }

  textureCache.set(slot, tex);
  return tex;
}

/**
 * Eagerly kicks off browser fetches for all 6 arcane plates during stage boot
 * so first-cast transitions never stall waiting for texture decode.
 */
export function preloadArcaneTextures(): void {
  const slots: EArcaneTextureSlot[] = [
    EArcaneTextureSlot.OuterRing,
    EArcaneTextureSlot.GearRing,
    EArcaneTextureSlot.SacredCore,
    EArcaneTextureSlot.ElementalCrest,
    EArcaneTextureSlot.DivineMandala,
    EArcaneTextureSlot.GlyphAtlas,
  ];
  for (const slot of slots) {
    getArcaneTexture(slot);
  }
}

export function disposeArcaneTextures(): void {
  for (const tex of textureCache.values()) {
    tex.dispose();
  }
  textureCache.clear();
}
