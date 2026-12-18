import * as THREE from 'three/webgpu';
import {
  abs,
  bumpMap,
  clamp,
  color,
  dot,
  float,
  fract,
  length,
  mix,
  positionWorld,
  sin,
  smoothstep,
  texture,
  uniform,
  vec2,
  vec3,
} from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { seededVariationAt } from '../index';
import {
  createTexturedPbrMaterial,
  getShowcasePbrPack,
  type IShowcasePbrPack,
} from './pbrTextures';

export interface IHexCell {
  q: number;
  r: number;
  x: number;
  z: number;
}

export interface ICourtyardBuildResult {
  hexCells: IHexCell[];
  hexMesh: THREE.InstancedMesh;
  torchLights: THREE.PointLight[];
  torchEmbers: THREE.Mesh[];
  setWeatherSurface: (wetness: number, snowAccumulation: number, rainRipples: number) => void;
  updateSurfaceTime: (elapsedSec: number) => void;
  dispose: () => void;
}

export const HEX_RADIUS = 0.56;
const SQRT3 = Math.sqrt(3);

export function axialToWorld(q: number, r: number): { x: number; z: number } {
  const x = HEX_RADIUS * SQRT3 * (q + r * 0.5);
  const z = HEX_RADIUS * 1.5 * r;
  return { x, z };
}

function freezeStatic(obj: THREE.Object3D): void {
  obj.updateMatrix();
  obj.matrixAutoUpdate = false;
}

interface IGroundSurfaceController {
  material: THREE.MeshPhysicalNodeMaterial;
  setWeatherSurface: (wetness: number, snowAccumulation: number, rainRipples: number) => void;
  updateTime: (elapsedSec: number) => void;
}

/**
 * AAA Dark-Fantasy Wet Obsidian & Volcanic Basalt Arena Floor (`MeshPhysicalNodeMaterial`):
 * - Deep charcoal-obsidian stone albedo engineered for maximum HDR spell glow & reflection contrast
 * - Dual-scale rotated UV stochastic anti-tiling (zero repetition grid)
 * - Mirror-gloss clearcoat rainwater puddles with live animated raindrop micro-ripples
 * - Subtle engraved concentric sanctum bronze inlay ring + Sobel micro-bump relief
 * - Height-based snow accumulation frosting for Blizzard weather
 */
function createObsidianSanctumGroundMaterial(pack: IShowcasePbrPack): IGroundSurfaceController {
  const mat = new THREE.MeshPhysicalNodeMaterial();
  const uWetness = uniform(0.58);
  const uSnowAccum = uniform(0.0);
  const uRainRipples = uniform(0.24);
  const uTime = uniform(0.0);

  const wp = vec2(positionWorld.x, positionWorld.z);
  const distFromCenter = length(wp);

  // World-space tiling + rotated secondary tap for stochastic anti-tiling
  const cobbleUvA = wp.mul(0.56);
  const cobbleUvB = vec2(
    wp.x.mul(0.43).sub(wp.y.mul(0.36)),
    wp.x.mul(0.36).add(wp.y.mul(0.43)),
  ).add(vec2(0.37, 0.61));
  const basaltUv = wp.mul(0.34);
  const macroUv = wp.mul(0.088).add(vec2(0.27, -0.19));

  const macroMask = texture(pack.groundMacroMask, macroUv);
  const antiTileBlend = smoothstep(float(0.34), float(0.68), macroMask.b);

  const cobbleAlbA = texture(pack.cobble.albedo, cobbleUvA);
  const cobbleAlbB = texture(pack.cobble.albedo, cobbleUvB);
  const cobbleAlbedo = mix(cobbleAlbA.rgb, cobbleAlbB.rgb, antiTileBlend.mul(0.4));

  const cobbleRoughA = texture(pack.cobble.roughness, cobbleUvA);
  const cobbleRoughB = texture(pack.cobble.roughness, cobbleUvB);
  const cobbleRough = mix(cobbleRoughA, cobbleRoughB, antiTileBlend.mul(0.36));

  const outerAlbedo = texture(pack.stone.albedo, basaltUv);
  const outerRough = texture(pack.stone.roughness, basaltUv);

  // Smooth transition from carved inner obsidian hex sanctum (~5.6m) into dark volcanic basalt shore
  const boundaryWarp = macroMask.r.sub(0.5).mul(1.85);
  const plazaMask = float(1).sub(smoothstep(float(4.8), float(6.8), distFromCenter.add(boundaryWarp)));

  // Mirror-gloss rainwater puddles that dramatically reflect dynamic Fireball/Lightning/Arcane PointLights
  const puddleThreshold = mix(float(0.62), float(0.28), uWetness);
  const puddleBase = smoothstep(puddleThreshold, puddleThreshold.add(0.18), macroMask.g).mul(plazaMask);
  const puddleMask = clamp(
    puddleBase.mul(float(1.18).sub(cobbleRough.g.mul(0.42))).mul(float(0.52).add(uWetness.mul(0.75))),
    float(0),
    float(1),
  );

  // Animated concentric micro-raindrop ripples inside rainwater puddles
  const rGrid = wp.mul(3.2);
  const rCell = rGrid.floor();
  const rLocal = fract(rGrid).sub(0.5);
  const rSeed = fract(sin(dot(rCell, vec2(43.1, 271.9))).mul(8191.7));
  const rPhase = fract(uTime.mul(1.9).add(rSeed));
  const rRing = smoothstep(float(0.06), float(0.0), abs(length(rLocal).sub(rPhase.mul(0.46))))
    .mul(float(1.0).sub(rPhase))
    .mul(puddleMask)
    .mul(uRainRipples);

  // Subtle carved antique-bronze sanctum compass rings inlaid in the obsidian stone at r = 3.2m & r = 6.2m
  const ringInner = smoothstep(float(0.045), float(0.008), abs(distFromCenter.sub(3.35)));
  const ringOuter = smoothstep(float(0.06), float(0.012), abs(distFromCenter.sub(6.25)));
  const bronzeInlay = clamp(ringInner.add(ringOuter), float(0), float(1)).mul(float(1.0).sub(puddleMask.mul(0.7)));

  // Deep dark-fantasy obsidian/slate grading: keeps value range low & moody so HDR VFX pop like Diablo IV / UE5
  const macroTone = mix(float(0.72), float(1.08), macroMask.b);
  const obsidianTint = vec3(0.44, 0.49, 0.58);
  const cobbleLit = cobbleAlbedo
    .mul(obsidianTint)
    .mul(mix(float(0.54), float(1.02), cobbleRough.b))
    .mul(macroTone);
  const basaltLit = outerAlbedo.rgb
    .mul(vec3(0.32, 0.36, 0.44))
    .mul(mix(float(0.58), float(0.96), outerRough.b))
    .mul(macroTone);

  const stoneBase = mix(basaltLit, cobbleLit, plazaMask);
  const bronzeColor = vec3(0.28, 0.21, 0.11);
  const surfaceColor = mix(stoneBase, bronzeColor, bronzeInlay.mul(0.82));

  // Wetness deepens porous obsidian albedo + adds moonlit steel-blue puddle reflectance
  const dampFactor = mix(float(1.0), float(0.66), uWetness.mul(0.8));
  const wetColor = mix(
    surfaceColor.mul(dampFactor),
    surfaceColor.mul(0.38).add(vec3(0.014, 0.026, 0.048)),
    puddleMask,
  ).add(vec3(0.14, 0.22, 0.34).mul(rRing).mul(0.5));

  // Height-based Snow Accumulation frosting high stone ridges in Blizzard weather
  const combinedHeight = mix(outerRough.g.mul(0.76), cobbleRough.g, plazaMask);
  const snowMask = smoothstep(float(0.34), float(0.74), combinedHeight.add(macroMask.r.mul(0.3)))
    .mul(uSnowAccum)
    .mul(float(1.0).sub(puddleMask.mul(0.85)));
  const finalColor = mix(wetColor, color(0xc6d8ee), snowMask.mul(0.8));

  // Crisp Sobel micro-bump relief flattened inside mirror puddles + perturbed by live rain ripples
  const dampFlatten = float(1.0).sub(puddleMask.mul(0.94));
  const bumpHeight = combinedHeight.mul(dampFlatten).add(rRing.mul(0.35)).add(bronzeInlay.mul(0.08));
  mat.normalNode = bumpMap(bumpHeight, float(0.24));

  const baseRoughness = mix(
    mix(float(0.66), float(0.92), outerRough.r),
    mix(float(0.22), float(0.72), cobbleRough.r),
    plazaMask,
  ).mul(mix(float(1.0), float(0.62), uWetness));

  const roughWithInlay = mix(baseRoughness, float(0.24), bronzeInlay);
  const finalRoughness = clamp(
    mix(mix(roughWithInlay, float(0.04), puddleMask), float(0.72), snowMask),
    float(0.04),
    float(0.96),
  );
  const finalMetalness = clamp(
    mix(float(0.14), float(0.36), puddleMask).add(bronzeInlay.mul(0.68)),
    float(0.0),
    float(0.92),
  );

  mat.colorNode = finalColor;
  mat.roughnessNode = finalRoughness;
  mat.metalnessNode = finalMetalness;
  mat.clearcoatNode = clamp(puddleMask.mul(1.0).add(uWetness.mul(0.38)).sub(snowMask), float(0.0), float(1.0));
  mat.clearcoatRoughnessNode = mix(float(0.24), float(0.03), puddleMask);

  return {
    material: mat,
    setWeatherSurface: (wetness: number, snowAccumulation: number, rainRipples: number) => {
      uWetness.value = wetness;
      uSnowAccum.value = snowAccumulation;
      uRainRipples.value = rainRipples;
    },
    updateTime: (elapsedSec: number) => {
      uTime.value = elapsedSec;
    },
  };
}

/**
 * Helper to collect static meshes by material and batch them into 1 merged draw call per material
 * with real-time shadow casting & receiving enabled.
 */
class StaticGeometryBatcher {
  private readonly buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();

  public addGeometry(
    geom: THREE.BufferGeometry,
    material: THREE.Material,
    matrix: THREE.Matrix4,
  ): void {
    const nonIndexed = geom.index ? geom.toNonIndexed() : geom.clone();
    nonIndexed.applyMatrix4(matrix);
    if (!nonIndexed.getAttribute('normal')) {
      nonIndexed.computeVertexNormals();
    }
    if (!nonIndexed.getAttribute('uv')) {
      const count = nonIndexed.getAttribute('position').count;
      nonIndexed.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    for (const key of Object.keys(nonIndexed.attributes)) {
      if (key !== 'position' && key !== 'normal' && key !== 'uv') {
        nonIndexed.deleteAttribute(key);
      }
    }

    let list = this.buckets.get(material);
    if (!list) {
      list = [];
      this.buckets.set(material, list);
    }
    list.push(nonIndexed);
  }

  public addGroup(group: THREE.Group): void {
    group.updateWorldMatrix(true, true);
    group.traverse((child) => {
      if (child instanceof THREE.Mesh && child.geometry && child.material && !Array.isArray(child.material)) {
        this.addGeometry(child.geometry, child.material, child.matrixWorld);
      }
    });
  }

  public buildAndMount(scene: THREE.Scene, castShadow = true): THREE.BufferGeometry[] {
    const mergedGeoms: THREE.BufferGeometry[] = [];
    for (const [material, list] of this.buckets.entries()) {
      if (list.length === 0) continue;
      const merged = mergeGeometries(list, false);
      for (const g of list) g.dispose();
      if (!merged) continue;
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, material);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = true;
      freezeStatic(mesh);
      scene.add(mesh);
      mergedGeoms.push(merged);
    }
    this.buckets.clear();
    return mergedGeoms;
  }
}

/**
 * Generates an organic fractured volcanic basalt rock outcrop with crisp faceted planes.
 */
function createBasaltOutcropGeometry(radius: number, seed: number): THREE.BufferGeometry {
  const geom = new THREE.IcosahedronGeometry(radius, 2);
  const pos = geom.getAttribute('position');
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n1 = Math.sin(x * 4.8 + seed) * Math.cos(y * 4.2 - seed * 0.7) * Math.sin(z * 4.6 + seed * 0.5);
    const n2 = Math.cos(x * 9.5 - z * 8.1 + seed * 1.4) * 0.32;
    const scale = 1.0 + n1 * 0.24 + n2 * 0.1;
    pos.setXYZ(i, x * scale, y * scale * (y < 0 ? 0.65 : 1.15), z * scale);
  }
  geom.computeVertexNormals();
  return geom;
}

/**
 * Builds a monumental sculpted Gothic Obsidian Monolith Obelisk with stepped chamfered plinth,
 * tapered dark-basalt shaft, forged bronze tension bands, subtle glowing rune channel, and
 * angular gothic crown finial.
 */
function buildObsidianMonolith(
  obsidianMat: THREE.Material,
  bronzeMat: THREE.Material,
  ironMat: THREE.Material,
  runeMat: THREE.Material,
  heightScale: number,
  tempGeoms: THREE.BufferGeometry[],
): THREE.Group {
  const g = new THREE.Group();
  const track = <T extends THREE.BufferGeometry>(geom: T): T => {
    tempGeoms.push(geom);
    return geom;
  };

  // Stepped octagonal foundation dais
  const baseA = new THREE.Mesh(track(new THREE.CylinderGeometry(0.84, 0.98, 0.24, 8)), obsidianMat);
  baseA.position.y = 0.12;
  g.add(baseA);

  const baseB = new THREE.Mesh(track(new THREE.CylinderGeometry(0.64, 0.76, 0.22, 8)), obsidianMat);
  baseB.position.y = 0.35;
  g.add(baseB);

  const collarLow = new THREE.Mesh(track(new THREE.CylinderGeometry(0.67, 0.67, 0.06, 8)), bronzeMat);
  collarLow.position.y = 0.46;
  g.add(collarLow);

  // Tapered beveled monolithic shaft
  const shaftH = 3.15 * heightScale;
  const shaft = new THREE.Mesh(track(new THREE.CylinderGeometry(0.28, 0.52, shaftH, 8)), obsidianMat);
  shaft.position.y = 0.48 + shaftH * 0.5;
  g.add(shaft);

  // Vertical bronze reinforcement ribs & subtle arcane energy channel facing the arena center
  const ribGeom = track(new THREE.BoxGeometry(0.06, shaftH * 0.88, 0.09));
  for (let i = 0; i < 4; i += 1) {
    const ang = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const rib = new THREE.Mesh(ribGeom, ironMat);
    const r = 0.39;
    rib.position.set(Math.cos(ang) * r, 0.48 + shaftH * 0.48, Math.sin(ang) * r);
    rib.rotation.y = -ang;
    g.add(rib);
  }

  // Subtle vertical luminous rune slit inlaid on the inward-facing facet
  const runeSlit = new THREE.Mesh(track(new THREE.BoxGeometry(0.045, shaftH * 0.62, 0.04)), runeMat);
  runeSlit.position.set(0, 0.58 + shaftH * 0.46, 0.39);
  g.add(runeSlit);

  // Upper bronze binding ring & sharp gothic pyramidion apex
  const collarTop = new THREE.Mesh(track(new THREE.CylinderGeometry(0.36, 0.34, 0.09, 8)), bronzeMat);
  collarTop.position.y = 0.48 + shaftH;
  g.add(collarTop);

  const apex = new THREE.Mesh(track(new THREE.ConeGeometry(0.32, 0.82, 8)), obsidianMat);
  apex.position.y = 0.48 + shaftH + 0.45;
  g.add(apex);

  const finialRing = new THREE.Mesh(track(new THREE.TorusGeometry(0.18, 0.022, 6, 16)), bronzeMat);
  finialRing.rotation.x = Math.PI / 2;
  finialRing.position.y = 0.48 + shaftH + 0.24;
  g.add(finialRing);

  return g;
}

/**
 * Builds a monumental ruined Dark-Fantasy Gothic Sanctum Archway framing the far northern
 * horizon behind the arena (no boxy roofs or cartoon windows — pure sculpted stone & iron).
 */
function buildGothicSanctumArch(
  obsidianMat: THREE.Material,
  bronzeMat: THREE.Material,
  ironMat: THREE.Material,
  runeMat: THREE.Material,
  tempGeoms: THREE.BufferGeometry[],
): THREE.Group {
  const g = new THREE.Group();
  const track = <T extends THREE.BufferGeometry>(geom: T): T => {
    tempGeoms.push(geom);
    return geom;
  };

  // Wide stepped basalt dais spanning both piers
  const dais = new THREE.Mesh(track(new THREE.BoxGeometry(7.2, 0.36, 1.85)), obsidianMat);
  dais.position.y = 0.18;
  g.add(dais);

  // Left & Right chamfered gothic clustered piers
  for (const sx of [-2.45, 2.45]) {
    const plinth = new THREE.Mesh(track(new THREE.CylinderGeometry(0.76, 0.88, 0.42, 8)), obsidianMat);
    plinth.position.set(sx, 0.56, 0);
    g.add(plinth);

    const pier = new THREE.Mesh(track(new THREE.CylinderGeometry(0.46, 0.62, 4.1, 8)), obsidianMat);
    pier.position.set(sx, 2.8, 0);
    g.add(pier);

    const capital = new THREE.Mesh(track(new THREE.CylinderGeometry(0.68, 0.48, 0.34, 8)), bronzeMat);
    capital.position.set(sx, 4.92, 0);
    g.add(capital);

    const spire = new THREE.Mesh(track(new THREE.ConeGeometry(0.42, 1.35, 8)), obsidianMat);
    spire.position.set(sx, 5.72, 0);
    g.add(spire);

    const runeCore = new THREE.Mesh(track(new THREE.BoxGeometry(0.06, 2.6, 0.06)), runeMat);
    runeCore.position.set(sx, 2.85, 0.53);
    g.add(runeCore);
  }

  // Sweeping gothic stone arch ring + bronze keystone crest
  const arch = new THREE.Mesh(track(new THREE.TorusGeometry(2.45, 0.34, 8, 28, Math.PI)), obsidianMat);
  arch.position.set(0, 4.75, 0);
  g.add(arch);

  const innerTrim = new THREE.Mesh(track(new THREE.TorusGeometry(2.14, 0.08, 6, 28, Math.PI)), ironMat);
  innerTrim.position.set(0, 4.75, 0);
  g.add(innerTrim);

  const keystone = new THREE.Mesh(track(new THREE.OctahedronGeometry(0.36, 0)), runeMat);
  keystone.position.set(0, 7.22, 0);
  g.add(keystone);

  const crestHalo = new THREE.Mesh(track(new THREE.TorusGeometry(0.58, 0.045, 8, 24)), bronzeMat);
  crestHalo.position.set(0, 7.22, 0);
  g.add(crestHalo);

  return g;
}

/**
 * Populates the AAA Dark-Fantasy Obsidian Sanctum VFX Studio Arena:
 * - Wet volcanic-basalt & obsidian hex battlefield with mirror rainwater puddles & bronze inlays
 * - Monumental chamfered obsidian monolith obelisks & gothic archway framing the sky
 * - High-contrast dark-fantasy moonlit studio lighting engineered so HDR VFX spells pop vividly
 * - Zero blocky cottages, zero cartoon stalls, zero lollipop trees
 */
export function buildCourtyardDiorama(scene: THREE.Scene): ICourtyardBuildResult {
  const ownedGeoms: THREE.BufferGeometry[] = [];
  const ownedMaterials: THREE.Material[] = [];
  const tempGeoms: THREE.BufferGeometry[] = [];

  const pack = getShowcasePbrPack();

  scene.background = new THREE.Color(0x04070d);
  scene.fog = new THREE.FogExp2(0x050911, 0.022);

  // High-contrast AAA dark-fantasy 3-point lighting: deep velvet shadows + crisp silver moonlight + rim edge light
  const hemi = new THREE.HemisphereLight(0x3a5480, 0x090c12, 0.24);
  scene.add(hemi);

  const moonKey = new THREE.DirectionalLight(0x9abbf0, 1.08);
  moonKey.position.set(-9, 17, 8);
  moonKey.castShadow = true;
  moonKey.shadow.mapSize.set(2048, 2048);
  moonKey.shadow.camera.near = 2;
  moonKey.shadow.camera.far = 40;
  moonKey.shadow.camera.left = -14;
  moonKey.shadow.camera.right = 14;
  moonKey.shadow.camera.top = 14;
  moonKey.shadow.camera.bottom = -14;
  moonKey.shadow.bias = -0.0005;
  moonKey.shadow.normalBias = 0.03;
  scene.add(moonKey);

  // Cool sapphire-silver rim backlight carves razor metallic highlights across obsidian stone & armor
  const rimLight = new THREE.DirectionalLight(0x5282c8, 0.54);
  rimLight.position.set(11, 9.5, -10);
  scene.add(rimLight);

  // Dark wet obsidian & volcanic basalt arena ground shared by hex dais and outer shore
  const groundSurface = createObsidianSanctumGroundMaterial(pack);
  const groundMat = groundSurface.material;
  ownedMaterials.push(groundMat);

  const apronGeom = new THREE.RingGeometry(8.15, 32, 48, 1);
  ownedGeoms.push(apronGeom);
  const apron = new THREE.Mesh(apronGeom, groundMat);
  apron.rotation.x = -Math.PI / 2;
  apron.position.y = -0.14;
  apron.receiveShadow = true;
  freezeStatic(apron);
  scene.add(apron);

  // 15x15 hex battlefield (axial radius 7 -> 169 bevelled obsidian stone hexes in 1 InstancedMesh)
  const cells: IHexCell[] = [];
  const radius = 7;
  for (let q = -radius; q <= radius; q += 1) {
    const r1 = Math.max(-radius, -q - radius);
    const r2 = Math.min(radius, -q + radius);
    for (let r = r1; r <= r2; r += 1) {
      const w = axialToWorld(q, r);
      cells.push({ q, r, x: w.x, z: w.z });
    }
  }

  const hexGeom = new THREE.CylinderGeometry(HEX_RADIUS * 0.968, HEX_RADIUS * 0.996, 0.18, 6);
  ownedGeoms.push(hexGeom);
  const hexMesh = new THREE.InstancedMesh(hexGeom, groundMat, cells.length);
  hexMesh.receiveShadow = true;
  const dummy = new THREE.Object3D();

  for (let i = 0; i < cells.length; i += 1) {
    const c = cells[i];
    const elev = seededVariationAt(901, i + 1, -0.006, 0.006);
    dummy.position.set(c.x, -0.09 + elev, c.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    hexMesh.setMatrixAt(i, dummy.matrix);
  }
  hexMesh.instanceMatrix.needsUpdate = true;
  hexMesh.computeBoundingSphere();
  freezeStatic(hexMesh);
  scene.add(hexMesh);

  // Sculpted AAA dark-fantasy architectural PBR materials (obsidian stone, blackened steel, antique bronze, arcane runes)
  const obsidianMat = createTexturedPbrMaterial({
    mapSet: pack.stone,
    tintHex: 0x3b4252,
    repeatX: 2.2,
    repeatY: 2.6,
    normalScale: 1.75,
    roughnessMin: 0.28,
    roughnessMax: 0.76,
    metalness: 0.16,
    clearcoat: 0.28,
    clearcoatRoughness: 0.34,
    edgeWear: 0.28,
  });
  const ironMat = createTexturedPbrMaterial({
    mapSet: pack.metal,
    tintHex: 0x4b5364,
    repeatX: 2,
    repeatY: 2,
    normalScale: 1.45,
    roughnessMin: 0.2,
    roughnessMax: 0.5,
    metalness: 0.92,
    clearcoat: 0.38,
    clearcoatRoughness: 0.22,
    iridescence: 0.28,
    iridescenceIOR: 1.44,
    edgeWear: 0.32,
  });
  const bronzeMat = createTexturedPbrMaterial({
    mapSet: pack.metal,
    tintHex: 0x8a6d42,
    repeatX: 2,
    repeatY: 2,
    normalScale: 1.25,
    roughnessMin: 0.22,
    roughnessMax: 0.48,
    metalness: 0.88,
    clearcoat: 0.24,
    clearcoatRoughness: 0.28,
    edgeWear: 0.26,
  });
  const basaltRockMat = createTexturedPbrMaterial({
    mapSet: pack.stone,
    tintHex: 0x303644,
    repeatX: 1.8,
    repeatY: 1.8,
    normalScale: 1.85,
    roughnessMin: 0.46,
    roughnessMax: 0.88,
    metalness: 0.1,
    edgeWear: 0.22,
  });
  const runeMat = new THREE.MeshStandardNodeMaterial();
  runeMat.colorNode = color(0x4b9fff);
  runeMat.roughnessNode = float(0.18);
  runeMat.metalnessNode = float(0.2);
  runeMat.emissiveNode = color(0x3a88ff).mul(float(1.65));

  const emberMat = new THREE.MeshStandardNodeMaterial();
  emberMat.colorNode = color(0xff8424);
  emberMat.roughnessNode = float(0.22);
  emberMat.metalnessNode = float(0.05);
  emberMat.emissiveNode = color(0xff6b14).mul(float(2.6));

  ownedMaterials.push(obsidianMat, ironMat, bronzeMat, basaltRockMat, runeMat, emberMat);

  // Batch all static perimeter architecture into 1 draw call per material
  const batcher = new StaticGeometryBatcher();

  // Monumental Northern Gothic Sanctum Archway framing the dark-fantasy skyline
  const northArch = buildGothicSanctumArch(obsidianMat, bronzeMat, ironMat, runeMat, tempGeoms);
  northArch.position.set(0, -0.14, -10.8);
  batcher.addGroup(northArch);

  // 8 Sculpted Beveled Obsidian Monolith Obelisks encircling the wide outer sanctum ring
  const monolithSpecs: Array<[number, number, number]> = [
    [-7.4, -7.8, 1.18],
    [7.4, -7.8, 1.15],
    [-10.2, -2.2, 1.06],
    [10.2, -2.2, 1.08],
    [-9.6, 4.4, 0.98],
    [9.6, 4.4, 1.02],
    [-5.8, 9.2, 0.92],
    [5.8, 9.2, 0.94],
  ];
  for (const [mx, mz, hScale] of monolithSpecs) {
    const monolith = buildObsidianMonolith(obsidianMat, bronzeMat, ironMat, runeMat, hScale, tempGeoms);
    monolith.position.set(mx, -0.12, mz);
    monolith.rotation.y = Math.atan2(-mx, -mz);
    batcher.addGroup(monolith);
  }

  // 4 Sleek Forged-Iron Gothic Sanctum Braziers at the outer arena perimeter (subtle moody rim warmth)
  const torchCoords: Array<[number, number]> = [
    [-5.2, -4.2],
    [5.2, -4.2],
    [-5.4, 3.8],
    [5.4, 3.8],
  ];
  const torchLights: THREE.PointLight[] = [];
  const torchEmbers: THREE.Mesh[] = [];
  const plinthGeom = new THREE.CylinderGeometry(0.24, 0.34, 0.22, 8);
  const pillarGeom = new THREE.CylinderGeometry(0.11, 0.17, 1.24, 8);
  const collarGeom = new THREE.TorusGeometry(0.22, 0.026, 8, 16);
  const bowlGeom = new THREE.CylinderGeometry(0.32, 0.14, 0.22, 8);
  const flameGeom = new THREE.OctahedronGeometry(0.12, 1);
  tempGeoms.push(plinthGeom, pillarGeom, collarGeom, bowlGeom);
  ownedGeoms.push(flameGeom);

  const brazierGroup = new THREE.Group();
  for (const [tx, tz] of torchCoords) {
    const base = new THREE.Mesh(plinthGeom, obsidianMat);
    base.position.set(tx, 0.11, tz);
    brazierGroup.add(base);

    const pillar = new THREE.Mesh(pillarGeom, ironMat);
    pillar.position.set(tx, 0.82, tz);
    brazierGroup.add(pillar);

    const collar = new THREE.Mesh(collarGeom, bronzeMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.set(tx, 1.44, tz);
    brazierGroup.add(collar);

    const bowl = new THREE.Mesh(bowlGeom, ironMat);
    bowl.position.set(tx, 1.54, tz);
    brazierGroup.add(bowl);

    const ember = new THREE.Mesh(flameGeom, emberMat);
    ember.position.set(tx, 1.68, tz);
    scene.add(ember);
    torchEmbers.push(ember);

    // Restrained warm amber rim fill (never overpowers VFX spell lighting!)
    const pt = new THREE.PointLight(0xff7d26, 2.4, 8.2, 2.0);
    pt.position.set(tx, 2.0, tz);
    freezeStatic(pt);
    scene.add(pt);
    torchLights.push(pt);
  }
  batcher.addGroup(brazierGroup);

  const mergedStaticGeoms = batcher.buildAndMount(scene, true);
  ownedGeoms.push(...mergedStaticGeoms);
  for (const g of tempGeoms) g.dispose();

  // Sculpted Volcanic Basalt Outcrops framing the outer water moat edge (1 InstancedMesh)
  const rockCount = 28;
  const rockGeom = createBasaltOutcropGeometry(0.52, 4.3);
  ownedGeoms.push(rockGeom);
  const rockInst = new THREE.InstancedMesh(rockGeom, basaltRockMat, rockCount);
  rockInst.castShadow = true;
  rockInst.receiveShadow = true;
  for (let i = 0; i < rockCount; i += 1) {
    const ang = (i / rockCount) * Math.PI * 2 + seededVariationAt(55, i, -0.1, 0.1);
    const rad = seededVariationAt(77, i, 8.5, 11.8);
    dummy.position.set(Math.cos(ang) * rad, -0.06, Math.sin(ang) * rad);
    dummy.rotation.set(seededVariationAt(11, i, 0, 3), seededVariationAt(13, i, 0, 3), 0);
    dummy.scale.set(
      seededVariationAt(17, i, 0.85, 1.95),
      seededVariationAt(19, i, 0.52, 1.38),
      seededVariationAt(23, i, 0.85, 1.85),
    );
    dummy.updateMatrix();
    rockInst.setMatrixAt(i, dummy.matrix);
  }
  rockInst.instanceMatrix.needsUpdate = true;
  rockInst.computeBoundingSphere();
  freezeStatic(rockInst);
  scene.add(rockInst);

  return {
    hexCells: cells,
    hexMesh,
    torchLights,
    torchEmbers,
    setWeatherSurface: groundSurface.setWeatherSurface,
    updateSurfaceTime: groundSurface.updateTime,
    dispose: () => {
      for (const g of ownedGeoms) g.dispose();
      for (const m of ownedMaterials) m.dispose();
    },
  };
}
