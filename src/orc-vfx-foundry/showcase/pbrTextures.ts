/**
 * APP-ONLY SHOWCASE MODULE — DO NOT IMPORT FROM `src/orc-vfx-foundry/index.ts`.
 *
 * Photorealistic PBR texture suite for the dark-fantasy courtyard diorama, CasterRig,
 * and TargetRig. Combines high-resolution generated albedo textures (`/assets/textures/*.jpg`)
 * with automatically derived Sobel tangent-space Normal Maps and Cavity/Roughness Maps,
 * plus crisp 512×512 seamless procedural oak timber, slate roof shingle, troweled plaster,
 * and woven embroidered robe textures so ZERO surfaces render as flat untextured primitives.
 */
import * as THREE from 'three/webgpu';
import {
  clamp,
  color,
  float,
  mix,
  normalMap,
  texture,
  uv,
  vec2,
} from 'three/tsl';
import { seededUnitAt } from '../index';

export interface IPbrMapSet {
  albedo: THREE.Texture;
  normal: THREE.Texture;
  roughness: THREE.Texture;
}

export interface IShowcasePbrPack {
  cobble: IPbrMapSet;
  moss: IPbrMapSet;
  stone: IPbrMapSet;
  metal: IPbrMapSet;
  timber: IPbrMapSet;
  slateRoof: IPbrMapSet;
  plaster: IPbrMapSet;
  fabric: IPbrMapSet;
  groundMacroMask: THREE.Texture;
  dispose: () => void;
}

function tileableValueNoise(x: number, y: number, period: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const wrap = (n: number) => ((n % period) + period) % period;
  const h = (cx: number, cy: number) => seededUnitAt(seed, wrap(cx) + wrap(cy) * 211 + 1);
  const a = h(xi, yi);
  const b = h(xi + 1, yi);
  const c = h(xi, yi + 1);
  const d = h(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbmTileable(u: number, v: number, basePeriod: number, seed: number): number {
  const n1 = tileableValueNoise(u * basePeriod, v * basePeriod, basePeriod, seed);
  const n2 = tileableValueNoise(u * basePeriod * 2, v * basePeriod * 2, basePeriod * 2, seed + 137);
  const n3 = tileableValueNoise(u * basePeriod * 4, v * basePeriod * 4, basePeriod * 4, seed + 313);
  return n1 * 0.56 + n2 * 0.3 + n3 * 0.14;
}

function createFlatDataTexture(r: number, g: number, b: number, isSrgb: boolean): THREE.DataTexture {
  const data = new Uint8Array([r, g, b, 255, r, g, b, 255, r, g, b, 255, r, g, b, 255]);
  const tex = new THREE.DataTexture(data, 2, 2, THREE.RGBAFormat);
  tex.colorSpace = isSrgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

function configureTexture(tex: THREE.Texture, isSrgb: boolean): THREE.Texture {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = isSrgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates seamless Sobel tangent-space normal map + height/cavity roughness map
 * from a square scalar height field `[0..1]`.
 */
function buildNormalAndRoughnessFromHeight(
  heightField: Float32Array,
  size: number,
  normalStrength: number,
  roughMin: number,
  roughMax: number,
  invertRoughness = true,
): { normalCanvas: HTMLCanvasElement; roughCanvas: HTMLCanvasElement } {
  const normCanvas = document.createElement('canvas');
  normCanvas.width = size;
  normCanvas.height = size;
  const normCtx = normCanvas.getContext('2d')!;
  const normImg = normCtx.createImageData(size, size);
  const nData = normImg.data;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const roughCtx = roughCanvas.getContext('2d')!;
  const roughImg = roughCtx.createImageData(size, size);
  const rData = roughImg.data;

  const sample = (x: number, y: number): number => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return heightField[wy * size + wx];
  };

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const c = sample(x, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dX = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dY = (bl + 2 * b + br) - (tl + 2 * t + tr);

      const nx = -dX * normalStrength;
      const ny = -dY * normalStrength;
      const nz = 1.0;
      const invLen = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);

      const idx = (y * size + x) * 4;
      nData[idx] = Math.min(255, Math.max(0, Math.round((nx * invLen * 0.5 + 0.5) * 255)));
      nData[idx + 1] = Math.min(255, Math.max(0, Math.round((-ny * invLen * 0.5 + 0.5) * 255)));
      nData[idx + 2] = Math.min(255, Math.max(0, Math.round((nz * invLen * 0.5 + 0.5) * 255)));
      nData[idx + 3] = 255;

      // R = roughness, G = height (for bump/AO modulation), B = cavity AO
      const roughT = invertRoughness ? 1 - c : c;
      const roughVal = roughMin + roughT * (roughMax - roughMin);
      const ao = Math.min(1, Math.max(0.32, 0.42 + c * 0.68));
      rData[idx] = Math.min(255, Math.max(0, Math.round(roughVal * 255)));
      rData[idx + 1] = Math.min(255, Math.max(0, Math.round(c * 255)));
      rData[idx + 2] = Math.min(255, Math.max(0, Math.round(ao * 255)));
      rData[idx + 3] = 255;
    }
  }

  normCtx.putImageData(normImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);
  return { normalCanvas: normCanvas, roughCanvas };
}

/**
 * Loads an external high-resolution seamless PBR albedo image and derives matching
 * 512×512 Sobel tangent-space Normal + Roughness/Height/AO maps automatically once decoded.
 */
function loadImagePbrSet(
  loader: THREE.TextureLoader,
  url: string,
  normalStrength: number,
  roughMin: number,
  roughMax: number,
  invertRoughness = true,
): IPbrMapSet {
  const normCanvas = document.createElement('canvas');
  normCanvas.width = 4;
  normCanvas.height = 4;
  const nCtx = normCanvas.getContext('2d')!;
  nCtx.fillStyle = 'rgb(128, 128, 255)';
  nCtx.fillRect(0, 0, 4, 4);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = 4;
  roughCanvas.height = 4;
  const rCtx = roughCanvas.getContext('2d')!;
  const midRough = Math.round(((roughMin + roughMax) * 0.5) * 255);
  rCtx.fillStyle = `rgb(${midRough}, 128, 215)`;
  rCtx.fillRect(0, 0, 4, 4);

  const normalTex = configureTexture(new THREE.CanvasTexture(normCanvas), false);
  const roughTex = configureTexture(new THREE.CanvasTexture(roughCanvas), false);

  const albedoTex = loader.load(url, (loadedTex) => {
    const img = loadedTex.image as HTMLImageElement | undefined;
    if (!img || !img.width || !img.height || typeof document === 'undefined') return;

    const sampleSize = 512;
    const tmp = document.createElement('canvas');
    tmp.width = sampleSize;
    tmp.height = sampleSize;
    const ctx = tmp.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(img, 0, 0, sampleSize, sampleSize);
    const pixels = ctx.getImageData(0, 0, sampleSize, sampleSize).data;
    const heights = new Float32Array(sampleSize * sampleSize);

    let minL = 1;
    let maxL = 0;
    for (let i = 0; i < heights.length; i += 1) {
      const p = i * 4;
      const lum = (pixels[p] * 0.299 + pixels[p + 1] * 0.587 + pixels[p + 2] * 0.114) / 255;
      heights[i] = lum;
      if (lum < minL) minL = lum;
      if (lum > maxL) maxL = lum;
    }

    // Normalize contrast gently so normal relief is crisp across dark basalt & hammered iron
    const invSpan = 1 / Math.max(0.18, maxL - minL);
    for (let i = 0; i < heights.length; i += 1) {
      heights[i] = Math.min(1, Math.max(0, (heights[i] - minL) * invSpan));
    }

    const derived = buildNormalAndRoughnessFromHeight(
      heights,
      sampleSize,
      normalStrength,
      roughMin,
      roughMax,
      invertRoughness,
    );
    normalTex.image = derived.normalCanvas;
    normalTex.needsUpdate = true;
    roughTex.image = derived.roughCanvas;
    roughTex.needsUpdate = true;
  });

  configureTexture(albedoTex, true);

  return {
    albedo: albedoTex,
    normal: normalTex,
    roughness: roughTex,
  };
}

/**
 * Synthesizes a 512×512 seamless dark weathered oak timber & bark PBR map set.
 */
function createWeatheredTimberSet(): IPbrMapSet {
  const size = 512;
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const ctx = albedoCanvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const heights = new Float32Array(size * size);

  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      // 4 vertical planks across U with weathered grooves & longitudinal grain fibers
      const plankPhase = (u * 4) % 1;
      const plankId = Math.floor(u * 4);
      const seam = Math.min(1, Math.min(plankPhase, 1 - plankPhase) / 0.045);
      const plankShift = seededUnitAt(6101, plankId + 1);

      const warp = fbmTileable(u, v, 4, 6211) * 0.25;
      const ring = Math.sin((u * 26 + warp * 8.5 + plankShift * 6.28) * Math.PI * 2) * 0.5 + 0.5;
      const fineFiber = tileableValueNoise(u * 64, v * 8, 64, 6317);
      const knotField = fbmTileable(u + plankShift, v, 6, 6449);
      const grain = (ring * 0.45 + fineFiber * 0.4 + knotField * 0.15) * (0.35 + 0.65 * seam);

      const h = Math.min(1, Math.max(0, grain * seam));
      heights[y * size + x] = h;

      const tone = 0.72 + plankShift * 0.24;
      const p = (y * size + x) * 4;
      data[p] = Math.round((44 + h * 54) * tone);
      data[p + 1] = Math.round((31 + h * 39) * tone);
      data[p + 2] = Math.round((22 + h * 26) * tone);
      data[p + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const { normalCanvas, roughCanvas } = buildNormalAndRoughnessFromHeight(heights, size, 3.2, 0.62, 0.94, true);
  return {
    albedo: configureTexture(new THREE.CanvasTexture(albedoCanvas), true),
    normal: configureTexture(new THREE.CanvasTexture(normalCanvas), false),
    roughness: configureTexture(new THREE.CanvasTexture(roughCanvas), false),
  };
}

/**
 * Synthesizes a 512×512 seamless medieval overlapping dark blue-grey slate roof shingle PBR set.
 */
function createSlateRoofSet(): IPbrMapSet {
  const size = 512;
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const ctx = albedoCanvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const heights = new Float32Array(size * size);

  const rows = 8;
  const cols = 8;

  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    const rowF = v * rows;
    const row = Math.floor(rowF);
    const localY = rowF - row;

    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const stagger = (row % 2) * 0.5;
      const colF = u * cols + stagger;
      const col = Math.floor(colF) % cols;
      const localX = colF - Math.floor(colF);

      const tileSeed = seededUnitAt(7103, row * 31 + col + 1);
      const edgeX = Math.min(1, Math.min(localX, 1 - localX) / 0.08);
      const lapDrop = Math.min(1, localY / 0.14);
      const slope = 0.45 + (1 - localY) * 0.42;
      const grit = fbmTileable(u, v, 8, 7219);
      const mossHint = Math.max(0, (fbmTileable(u + 0.3, v + 0.7, 6, 7331) - 0.62) / 0.38) * (1 - lapDrop * 0.5);

      const h = Math.min(1, Math.max(0, (slope * 0.75 + grit * 0.25) * edgeX * (0.25 + 0.75 * lapDrop)));
      heights[y * size + x] = h;

      const baseTone = 0.76 + tileSeed * 0.34;
      let r = (36 + h * 42) * baseTone;
      let g = (44 + h * 48) * baseTone;
      let b = (56 + h * 56) * baseTone;

      // Subtle damp green-moss crevices between slate tiles
      r = r * (1 - mossHint * 0.5) + 34 * mossHint * 0.5;
      g = g * (1 - mossHint * 0.5) + 54 * mossHint * 0.5;
      b = b * (1 - mossHint * 0.5) + 28 * mossHint * 0.5;

      const p = (y * size + x) * 4;
      data[p] = Math.min(255, Math.round(r));
      data[p + 1] = Math.min(255, Math.round(g));
      data[p + 2] = Math.min(255, Math.round(b));
      data[p + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const { normalCanvas, roughCanvas } = buildNormalAndRoughnessFromHeight(heights, size, 3.6, 0.34, 0.74, true);
  return {
    albedo: configureTexture(new THREE.CanvasTexture(albedoCanvas), true),
    normal: configureTexture(new THREE.CanvasTexture(normalCanvas), false),
    roughness: configureTexture(new THREE.CanvasTexture(roughCanvas), false),
  };
}

/**
 * Synthesizes a 512×512 seamless aged medieval wattle-and-daub lime plaster wall PBR set.
 */
function createAgedPlasterSet(): IPbrMapSet {
  const size = 512;
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const ctx = albedoCanvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const heights = new Float32Array(size * size);

  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const macro = fbmTileable(u, v, 4, 8111);
      const trowel = fbmTileable(u * 2, v, 8, 8221);
      const micro = tileableValueNoise(u * 32, v * 32, 32, 8353);
      const grime = Math.max(0, (fbmTileable(u + 0.4, v, 4, 8429) - 0.5) * 1.4);

      const h = Math.min(1, Math.max(0, macro * 0.38 + trowel * 0.42 + micro * 0.2));
      heights[y * size + x] = h;

      const damp = 1 - grime * 0.35;
      const p = (y * size + x) * 4;
      data[p] = Math.round((84 + h * 46) * damp);
      data[p + 1] = Math.round((75 + h * 40) * damp);
      data[p + 2] = Math.round((63 + h * 34) * damp);
      data[p + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const { normalCanvas, roughCanvas } = buildNormalAndRoughnessFromHeight(heights, size, 2.4, 0.78, 0.96, true);
  return {
    albedo: configureTexture(new THREE.CanvasTexture(albedoCanvas), true),
    normal: configureTexture(new THREE.CanvasTexture(normalCanvas), false),
    roughness: configureTexture(new THREE.CanvasTexture(roughCanvas), false),
  };
}

/**
 * Synthesizes a 512×512 seamless heavy woven wool/velvet cloth PBR set (neutral luminance so
 * materials can tint it to indigo mage robes, crimson cloak trim, or canvas market awnings).
 */
function createWovenFabricSet(): IPbrMapSet {
  const size = 256;
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const ctx = albedoCanvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const heights = new Float32Array(size * size);

  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      // Twill diagonal weave + soft fabric mottling
      const warp = Math.sin(u * 48 * Math.PI * 2) * 0.5 + 0.5;
      const weft = Math.sin(v * 48 * Math.PI * 2) * 0.5 + 0.5;
      const twill = Math.sin((u * 48 + v * 48) * Math.PI) * 0.5 + 0.5;
      const slub = fbmTileable(u, v, 6, 9103);
      const h = Math.min(1, Math.max(0, (warp * 0.35 + weft * 0.35 + twill * 0.3) * 0.65 + slub * 0.35));
      heights[y * size + x] = h;

      const shade = Math.round(168 + h * 82);
      const p = (y * size + x) * 4;
      data[p] = shade;
      data[p + 1] = shade;
      data[p + 2] = shade;
      data[p + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const { normalCanvas, roughCanvas } = buildNormalAndRoughnessFromHeight(heights, size, 2.2, 0.72, 0.94, true);
  return {
    albedo: configureTexture(new THREE.CanvasTexture(albedoCanvas), true),
    normal: configureTexture(new THREE.CanvasTexture(normalCanvas), false),
    roughness: configureTexture(new THREE.CanvasTexture(roughCanvas), false),
  };
}

/**
 * Generates a 512×512 seamless macro mask texture for the courtyard ground:
 * - R = organic boundary warp between plaza cobblestones & mossy outer forest
 * - G = rainwater puddle field on central wet cobblestones
 * - B = macro moisture/grime weathering variation
 */
function createGroundMacroMaskTexture(): THREE.Texture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const warp = fbmTileable(u, v, 3, 9341);
      const puddle = fbmTileable(u + 0.19, v - 0.31, 4, 8117);
      const grime = fbmTileable(u - 0.42, v + 0.13, 6, 8731);
      const p = (y * size + x) * 4;
      data[p] = Math.round(warp * 255);
      data[p + 1] = Math.round(puddle * 255);
      data[p + 2] = Math.round(grime * 255);
      data[p + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return configureTexture(new THREE.CanvasTexture(canvas), false);
}

let cachedPack: IShowcasePbrPack | null = null;

function createHeadlessFallbackSet(r: number, g: number, b: number): IPbrMapSet {
  return {
    albedo: createFlatDataTexture(r, g, b, true),
    normal: createFlatDataTexture(128, 128, 255, false),
    roughness: createFlatDataTexture(175, 128, 210, false),
  };
}

/**
 * Returns the shared AAA PBR texture pack for the showcase diorama & character pawns.
 */
export function getShowcasePbrPack(): IShowcasePbrPack {
  if (cachedPack) {
    return cachedPack;
  }

  if (typeof document === 'undefined' || typeof Image !== 'function') {
    const fallback: IShowcasePbrPack = {
      cobble: createHeadlessFallbackSet(70, 74, 82),
      moss: createHeadlessFallbackSet(48, 62, 38),
      stone: createHeadlessFallbackSet(72, 74, 78),
      metal: createHeadlessFallbackSet(96, 98, 104),
      timber: createHeadlessFallbackSet(68, 50, 36),
      slateRoof: createHeadlessFallbackSet(58, 66, 78),
      plaster: createHeadlessFallbackSet(108, 98, 84),
      fabric: createHeadlessFallbackSet(205, 205, 205),
      groundMacroMask: createFlatDataTexture(128, 128, 128, false),
      dispose: () => {},
    };
    cachedPack = fallback;
    return fallback;
  }

  const loader = new THREE.TextureLoader();

  const cobble = loadImagePbrSet(loader, '/assets/textures/cobblestone-wet.jpg', 3.4, 0.34, 0.88, true);
  const moss = loadImagePbrSet(loader, '/assets/textures/moss-earth.jpg', 2.6, 0.74, 0.96, true);
  const stone = loadImagePbrSet(loader, '/assets/textures/medieval-stone.jpg', 3.6, 0.56, 0.94, true);
  const metal = loadImagePbrSet(loader, '/assets/textures/aged-metal-armor.jpg', 2.8, 0.22, 0.58, true);

  const timber = createWeatheredTimberSet();
  const slateRoof = createSlateRoofSet();
  const plaster = createAgedPlasterSet();
  const fabric = createWovenFabricSet();
  const groundMacroMask = createGroundMacroMaskTexture();

  const sets = [cobble, moss, stone, metal, timber, slateRoof, plaster, fabric];

  cachedPack = {
    cobble,
    moss,
    stone,
    metal,
    timber,
    slateRoof,
    plaster,
    fabric,
    groundMacroMask,
    dispose: () => {
      for (const s of sets) {
        s.albedo.dispose();
        s.normal.dispose();
        s.roughness.dispose();
      }
      groundMacroMask.dispose();
      cachedPack = null;
    },
  };

  return cachedPack;
}

export interface ITexturedPbrOptions {
  mapSet: IPbrMapSet;
  tintHex?: number;
  repeatX?: number;
  repeatY?: number;
  normalScale?: number;
  roughnessMin?: number;
  roughnessMax?: number;
  metalness?: number;
  emissiveHex?: number;
  emissiveIntensity?: number;
  /** Physical clearcoat sheen for wet stone, lacquered wood, or oiled plate armor [0..1]. */
  clearcoat?: number;
  clearcoatRoughness?: number;
  /** Thin-film iridescence for arcane brass, enchanted steel, or oil-slick metal [0..1]. */
  iridescence?: number;
  iridescenceIOR?: number;
  /** Cloth/velvet grazing sheen [0..1]. */
  sheen?: number;
  sheenRoughness?: number;
  sheenColorHex?: number;
  /** Subtle high-point edge-wear specular brightening [0..1]. */
  edgeWear?: number;
}

/**
 * Creates a full normal-mapped, roughness-mapped WebGPU TSL `MeshPhysicalNodeMaterial`
 * supporting clearcoat, thin-film iridescence, cloth sheen, and curvature/edge-wear highlights.
 */
export function createTexturedPbrMaterial(opts: ITexturedPbrOptions): THREE.MeshPhysicalNodeMaterial {
  const mat = new THREE.MeshPhysicalNodeMaterial();
  const tiledUv = uv().mul(vec2(opts.repeatX ?? 1, opts.repeatY ?? 1));

  const albedoTex = texture(opts.mapSet.albedo, tiledUv);
  const roughSample = texture(opts.mapSet.roughness, tiledUv);

  // Multiply subtle cavity AO (B channel) into albedo for grounded crevice depth
  const aoFactor = mix(float(0.68), float(1.0), roughSample.b);
  const edgeHighlight = opts.edgeWear
    ? float(1.0).add(clamp(roughSample.g.sub(0.62).mul(2.4), float(0.0), float(1.0)).mul(opts.edgeWear))
    : float(1.0);

  const baseColor = opts.tintHex !== undefined
    ? albedoTex.rgb.mul(color(opts.tintHex))
    : albedoTex.rgb;

  mat.colorNode = baseColor.mul(aoFactor).mul(edgeHighlight);

  const nStrength = opts.normalScale ?? 1.25;
  mat.normalNode = normalMap(texture(opts.mapSet.normal, tiledUv), vec2(nStrength, nStrength));

  const rMin = opts.roughnessMin ?? 0.25;
  const rMax = opts.roughnessMax ?? 0.92;
  const edgeRoughDrop = opts.edgeWear ? roughSample.g.mul(opts.edgeWear * 0.14) : float(0.0);
  mat.roughnessNode = clamp(
    mix(float(rMin), float(rMax), roughSample.r).sub(edgeRoughDrop),
    float(0.06),
    float(0.98),
  );
  mat.metalnessNode = float(opts.metalness ?? 0.08);

  if (opts.clearcoat !== undefined && opts.clearcoat > 0) {
    mat.clearcoat = opts.clearcoat;
    mat.clearcoatRoughness = opts.clearcoatRoughness ?? 0.22;
  }
  if (opts.iridescence !== undefined && opts.iridescence > 0) {
    mat.iridescence = opts.iridescence;
    mat.iridescenceIOR = opts.iridescenceIOR ?? 1.38;
  }
  if (opts.sheen !== undefined && opts.sheen > 0) {
    mat.sheen = opts.sheen;
    mat.sheenRoughness = opts.sheenRoughness ?? 0.65;
    if (opts.sheenColorHex !== undefined) {
      mat.sheenColor = new THREE.Color(opts.sheenColorHex);
    }
  }

  if (opts.emissiveHex !== undefined) {
    mat.emissiveNode = color(opts.emissiveHex).mul(float(opts.emissiveIntensity ?? 1));
  }

  return mat;
}
