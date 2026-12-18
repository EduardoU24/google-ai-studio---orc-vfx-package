import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  abs,
  bumpMap,
  cameraPosition,
  clamp,
  color,
  float,
  mix,
  normalLocal,
  normalWorld,
  positionLocal,
  positionWorld,
  texture,
  uniform,
  vec2,
} from 'three/tsl';
import {
  EVfxAnchorKind,
  EVfxDecalShape,
  EVfxElementFlags,
  EVfxEnergy,
  EVfxPropKind,
  EVfxQualityTier,
  EVfxRole,
  EVfxShellShape,
  EVfxSparkPattern,
  EVfxTrajectoryKind,
  EVfxUsageKind,
  createDefaultUsage,
  type IVfxInstance,
  type IVfxRecipe,
  type IVfxRecipeElement,
  type IVfxUpdateContext,
} from '../contracts/types';
import {
  arcaneRingWaveShape,
  instancedArcaneGlyphShape,
  layeredArcaneCircleShape,
} from '../nodes/arcaneLayers';
import {
  applyBezierBarrageKernel,
  bezierBarrageShape,
  createBezierBarrageUniforms,
} from '../nodes/bezier';
import { energyNode } from '../nodes/energy';
import { normalizedAge, normalizedAgeAt, seededVariationAt, stageEnvelope } from '../nodes/envelope';
import { fresnelRim } from '../nodes/flatkit';
import {
  EVfxRibbonCamera,
  EVfxRibbonKind,
  EVfxRibbonThickness,
  applyRibbonKernel,
  buildUnitRibbonStripGeometry,
  createRibbonUniforms,
  ribbonShape,
  writeRibbonPathInPlace,
} from '../nodes/ribbon';
import {
  applyInstancedSparkKernel,
  applyVolumetricShellKernel,
  billboardClipPosition,
  computeSparkParticleAge,
  createSparkUniforms,
  decalShape,
  meshShape,
  radialShape,
  ringShape,
  sparkShape,
} from '../nodes/shapes';
import type {
  IVfxBezierBarrageUniforms,
  IVfxClock,
  IVfxEnergyUniforms,
  IVfxLifetime,
  IVfxRibbonUniforms,
  IVfxSparkUniforms,
  TslFloatUniform,
} from '../nodes/types';
import {
  ENERGY_PRESETS,
  applyStyleToUniforms,
  createClock,
  createEnergyUniforms,
  createLifetime,
  energyArgs,
} from '../nodes/uniforms';
import { getPropMetalTexture, getPropStoneTexture } from '../nodes/vfxTextures';
import {
  getSharedBarrageGeometry,
  getSharedSparkGeometry,
  getSharedUnitGeometries,
  type IPoolableRig,
} from './pool';

// Reusable scratch math objects — zero GC allocation inside per-frame update
const _start = new THREE.Vector3();
const _end = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _pos = new THREE.Vector3();
const _posNext = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _hopA = new THREE.Vector3();
const _hopB = new THREE.Vector3();
const _defaultUsage = createDefaultUsage();
const _scratchAgeCfg = {
  bornAt: 0,
  duration: 1,
  fadeIn: 0.1,
  hold: 0.5,
  fadeOut: 0.4,
  looping: false,
};

interface IBuiltPropHost {
  group: THREE.Group;
  ownedGeometries: THREE.BufferGeometry[];
  ownedMaterials: THREE.Material[];
}

function createPropPbrMaterial(
  hexColor: number,
  roughness: number,
  metalness: number,
  emissiveHex?: number,
  emissiveBoost?: number,
  surfaceTex?: THREE.Texture,
  texScale = 1.35,
  bumpStrength = 0.08,
): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial();
  const tex = surfaceTex ?? (metalness > 0.4 ? getPropMetalTexture() : getPropStoneTexture());

  // Object-space triplanar projection works seamlessly across merged UV-free prop primitives
  const nAbs = abs(normalLocal);
  const wSum = nAbs.x.add(nAbs.y).add(nAbs.z).add(0.0001);
  const wX = nAbs.x.div(wSum);
  const wY = nAbs.y.div(wSum);
  const wZ = nAbs.z.div(wSum);

  const uvX = vec2(positionLocal.z, positionLocal.y).mul(texScale);
  const uvY = vec2(positionLocal.x, positionLocal.z).mul(texScale);
  const uvZ = vec2(positionLocal.x, positionLocal.y).mul(texScale);

  const sampleRgb = texture(tex, uvX)
    .rgb.mul(wX)
    .add(texture(tex, uvY).rgb.mul(wY))
    .add(texture(tex, uvZ).rgb.mul(wZ));
  const luma = sampleRgb.r.mul(0.299).add(sampleRgb.g.mul(0.587)).add(sampleRgb.b.mul(0.114));

  // Lift sample contrast slightly and tint by prop material palette so stone/bronze/iron/wood read vividly
  const detailGain = mix(float(0.55), float(1.48), luma);
  mat.colorNode = color(hexColor).mul(detailGain).mul(0.55).add(sampleRgb.mul(color(hexColor)).mul(0.95));
  mat.normalNode = bumpMap(luma, float(bumpStrength));
  mat.roughnessNode = clamp(float(roughness).add(float(0.5).sub(luma).mul(0.32)), float(0.12), float(0.98));
  mat.metalnessNode = float(metalness);

  if (emissiveHex !== undefined && emissiveBoost !== undefined && emissiveBoost > 0) {
    const viewDir = cameraPosition.sub(positionWorld).normalize();
    const ndotv = normalWorld.dot(viewDir).saturate();
    const rim = fresnelRim(ndotv, float(2.2));
    const emberMask = mix(float(0.65), float(1.35), luma);
    mat.emissiveNode = color(emissiveHex).mul(float(emissiveBoost).mul(rim.mul(0.7).add(0.45)).mul(emberMask));
  }
  return mat;
}

/**
 * Builds original composite 3-8 part low-poly procedural host geometry for each prop.
 * Pivoted at bottom-center (Y = 0) so every prop sits flush on the hex floor.
 */
function buildProceduralPropHost(kind: EVfxPropKind, look: EVfxEnergy): IBuiltPropHost {
  const group = new THREE.Group();
  const ownedGeometries: THREE.BufferGeometry[] = [];
  const ownedMaterials: THREE.Material[] = [];

  const accentHex = ENERGY_PRESETS[look].midHex;
  const stoneTex = getPropStoneTexture();
  const metalTex = getPropMetalTexture();
  const stoneMat = createPropPbrMaterial(0x6e7380, 0.84, 0.08, undefined, undefined, stoneTex, 1.45, 0.14);
  const darkIronMat = createPropPbrMaterial(0x525764, 0.34, 0.86, undefined, undefined, metalTex, 1.6, 0.11);
  const bronzeMat = createPropPbrMaterial(0xb48a54, 0.28, 0.88, undefined, undefined, metalTex, 1.8, 0.09);
  const woodMat = createPropPbrMaterial(0x744d34, 0.86, 0.05, undefined, undefined, stoneTex, 2.2, 0.1);
  const emberMat = createPropPbrMaterial(0x4a190a, 0.62, 0.1, accentHex, 1.45, stoneTex, 2.4, 0.12);

  ownedMaterials.push(stoneMat, darkIronMat, bronzeMat, woodMat, emberMat);

  const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const eulerTmp = new THREE.Euler();
  const quatTmp = new THREE.Quaternion();
  const posTmp = new THREE.Vector3();
  const scaleTmp = new THREE.Vector3(1, 1, 1);
  const mat4Tmp = new THREE.Matrix4();

  const addPart = (
    geom: THREE.BufferGeometry,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ): void => {
    const nonIdx = geom.index ? geom.toNonIndexed() : geom;
    if (nonIdx !== geom) {
      geom.dispose();
    }
    if (!nonIdx.getAttribute('normal')) {
      nonIdx.computeVertexNormals();
    }
    // Keep only position + normal so heterogenous primitive types merge cleanly in WebGPU
    if (nonIdx.getAttribute('uv')) {
      nonIdx.deleteAttribute('uv');
    }
    eulerTmp.set(rx, ry, rz);
    quatTmp.setFromEuler(eulerTmp);
    posTmp.set(x, y, z);
    mat4Tmp.compose(posTmp, quatTmp, scaleTmp);
    nonIdx.applyMatrix4(mat4Tmp);

    let list = buckets.get(mat);
    if (!list) {
      list = [];
      buckets.set(mat, list);
    }
    list.push(nonIdx);
  };

  switch (kind) {
    case EVfxPropKind.Brazier: {
      // Octagonal plinth + tripod iron stand + fluted bowl + glowing coal bed
      addPart(new THREE.CylinderGeometry(0.42, 0.48, 0.14, 8), stoneMat, 0, 0.07, 0);
      addPart(new THREE.CylinderGeometry(0.11, 0.16, 0.46, 6), darkIronMat, 0, 0.36, 0);
      addPart(new THREE.CylinderGeometry(0.42, 0.2, 0.24, 8), darkIronMat, 0, 0.66, 0);
      addPart(new THREE.TorusGeometry(0.41, 0.035, 6, 16), bronzeMat, 0, 0.77, 0, Math.PI / 2, 0, 0);
      addPart(new THREE.CylinderGeometry(0.32, 0.24, 0.08, 8), emberMat, 0, 0.74, 0);
      break;
    }

    case EVfxPropKind.Campfire: {
      // Ring of 8 rough stones + 3 crossed split logs + glowing ash bed
      for (let i = 0; i < 8; i += 1) {
        const ang = (i / 8) * Math.PI * 2;
        const r = 0.56;
        const stone = new THREE.DodecahedronGeometry(0.14 + (i % 2) * 0.03, 0);
        stone.scale(1.15, 0.68, 0.95);
        addPart(stone, stoneMat, Math.cos(ang) * r, 0.08, Math.sin(ang) * r, 0, ang, 0);
      }
      addPart(new THREE.CylinderGeometry(0.06, 0.07, 0.78, 7), woodMat, 0, 0.14, 0, 0.25, 0.35, Math.PI / 2 - 0.32);
      addPart(new THREE.CylinderGeometry(0.06, 0.07, 0.78, 7), woodMat, 0, 0.16, 0, -0.25, 2.35, Math.PI / 2 - 0.28);
      addPart(new THREE.CylinderGeometry(0.055, 0.065, 0.72, 7), woodMat, 0, 0.12, 0, 0.2, -1.1, Math.PI / 2 - 0.35);
      addPart(new THREE.CylinderGeometry(0.34, 0.38, 0.06, 10), emberMat, 0, 0.04, 0);
      break;
    }

    case EVfxPropKind.TorchSconce: {
      // Stone back pillar + forged iron wall bracket + wooden shaft + iron flame cup
      addPart(new THREE.BoxGeometry(0.34, 1.55, 0.22), stoneMat, 0, 0.775, -0.14);
      addPart(new THREE.BoxGeometry(0.1, 0.26, 0.24), darkIronMat, 0, 1.02, 0.02);
      addPart(new THREE.CylinderGeometry(0.045, 0.032, 0.52, 7), woodMat, 0, 1.06, 0.12, 0.22, 0, 0);
      addPart(new THREE.CylinderGeometry(0.12, 0.06, 0.15, 8), darkIronMat, 0, 1.3, 0.16);
      addPart(new THREE.CylinderGeometry(0.08, 0.06, 0.05, 8), emberMat, 0, 1.35, 0.16);
      break;
    }

    case EVfxPropKind.HangingLantern: {
      // Stone curb + tall forged iron post + hanging crossbar + lantern cage + cap
      addPart(new THREE.CylinderGeometry(0.22, 0.28, 0.16, 8), stoneMat, 0, 0.08, -0.14);
      addPart(new THREE.CylinderGeometry(0.045, 0.055, 1.95, 8), darkIronMat, 0, 1.05, -0.14);
      addPart(new THREE.BoxGeometry(0.05, 0.05, 0.46), darkIronMat, 0, 1.96, 0.06);
      addPart(new THREE.CylinderGeometry(0.015, 0.015, 0.22, 6), bronzeMat, 0, 1.82, 0.24);
      addPart(new THREE.ConeGeometry(0.2, 0.16, 6), darkIronMat, 0, 1.68, 0.24);
      addPart(new THREE.CylinderGeometry(0.14, 0.12, 0.3, 6, 1, true), bronzeMat, 0, 1.46, 0.24);
      addPart(new THREE.CylinderGeometry(0.13, 0.08, 0.08, 6), darkIronMat, 0, 1.28, 0.24);
      break;
    }

    case EVfxPropKind.Forge: {
      // Stone hearth box + recessed forge basin + chimney hood back + glowing coals + small iron anvil
      addPart(new THREE.BoxGeometry(1.18, 0.62, 0.94), stoneMat, 0, 0.31, 0);
      addPart(new THREE.BoxGeometry(1.26, 0.1, 1.02), darkIronMat, 0, 0.63, 0);
      addPart(new THREE.BoxGeometry(0.92, 0.72, 0.22), stoneMat, 0, 1.02, -0.34);
      addPart(new THREE.BoxGeometry(0.86, 0.08, 0.64), emberMat, 0, 0.67, 0.04);
      addPart(new THREE.BoxGeometry(0.32, 0.22, 0.16), darkIronMat, 0.74, 0.22, 0.26);
      addPart(new THREE.BoxGeometry(0.22, 0.14, 0.18), stoneMat, 0.74, 0.07, 0.26);
      break;
    }

    case EVfxPropKind.Chimney: {
      // Tapered stacked stone chimney stack + cap stones + dark flue opening
      addPart(new THREE.BoxGeometry(0.92, 0.42, 0.92), stoneMat, 0, 0.21, 0);
      addPart(new THREE.BoxGeometry(0.76, 0.78, 0.76), stoneMat, 0, 0.8, 0);
      addPart(new THREE.BoxGeometry(0.88, 0.14, 0.88), bronzeMat, 0, 1.24, 0);
      addPart(new THREE.BoxGeometry(0.52, 0.06, 0.52), darkIronMat, 0, 1.3, 0);
      break;
    }

    case EVfxPropKind.CrystalCluster: {
      // Basalt rock plinth + 5 angled faceted luminous crystals
      const crystalMat = createPropPbrMaterial(0x3a2468, 0.18, 0.25, accentHex, 1.5);
      ownedMaterials.push(crystalMat);
      const rock = new THREE.DodecahedronGeometry(0.52, 0);
      rock.scale(1.2, 0.45, 1.15);
      addPart(rock, stoneMat, 0, 0.16, 0);

      const specs: Array<[number, number, number, number, number, number, number]> = [
        [0, 0.76, 0, 0.18, 1.12, 0.08, -0.05],
        [-0.24, 0.56, 0.16, 0.13, 0.78, 0.28, 0.22],
        [0.26, 0.6, -0.14, 0.14, 0.86, -0.22, -0.26],
        [0.14, 0.46, 0.26, 0.11, 0.62, 0.34, -0.18],
        [-0.22, 0.48, -0.22, 0.11, 0.68, -0.32, 0.24],
      ];
      for (const [x, y, z, r, h, rx, rz] of specs) {
        addPart(new THREE.CylinderGeometry(0.02, r, h, 5), crystalMat, x, y, z, rx, 0, rz);
      }
      break;
    }

    case EVfxPropKind.WardObelisk: {
      // Stepped pedestal + tapered square obelisk shaft + glowing rune band + pyramidion apex
      const runeMat = createPropPbrMaterial(0x1f3654, 0.28, 0.3, accentHex, 1.6);
      ownedMaterials.push(runeMat);
      addPart(new THREE.BoxGeometry(0.95, 0.18, 0.95), stoneMat, 0, 0.09, 0);
      addPart(new THREE.BoxGeometry(0.68, 0.16, 0.68), bronzeMat, 0, 0.26, 0);
      addPart(new THREE.CylinderGeometry(0.2, 0.32, 1.78, 4), stoneMat, 0, 1.22, 0, 0, Math.PI / 4, 0);
      addPart(new THREE.CylinderGeometry(0.24, 0.26, 0.18, 4), runeMat, 0, 1.38, 0, 0, Math.PI / 4, 0);
      addPart(new THREE.ConeGeometry(0.2, 0.36, 4), runeMat, 0, 2.28, 0, 0, Math.PI / 4, 0);
      break;
    }

    case EVfxPropKind.PortalArch: {
      // Two carved stone jamb plinths, tall columns, curved stone arch ring, glowing keystone
      const keyMat = createPropPbrMaterial(0x3a2468, 0.25, 0.25, accentHex, 1.65);
      ownedMaterials.push(keyMat);
      addPart(new THREE.BoxGeometry(2.75, 0.18, 0.85), stoneMat, 0, 0.09, 0);
      addPart(new THREE.BoxGeometry(0.42, 2.2, 0.48), stoneMat, -1.06, 1.26, 0);
      addPart(new THREE.BoxGeometry(0.42, 2.2, 0.48), stoneMat, 1.06, 1.26, 0);
      addPart(new THREE.TorusGeometry(1.06, 0.22, 8, 20, Math.PI), stoneMat, 0, 2.24, 0);
      addPart(new THREE.OctahedronGeometry(0.22, 0), keyMat, 0, 3.3, 0);
      break;
    }

    case EVfxPropKind.Shrine: {
      // Two-step stone dais + altar table + brass trim + floating relic prism
      const relicMat = createPropPbrMaterial(0x785a20, 0.22, 0.65, accentHex, 1.7);
      ownedMaterials.push(relicMat);
      addPart(new THREE.CylinderGeometry(0.88, 0.98, 0.14, 8), stoneMat, 0, 0.07, 0);
      addPart(new THREE.CylinderGeometry(0.64, 0.74, 0.14, 8), stoneMat, 0, 0.21, 0);
      addPart(new THREE.BoxGeometry(0.84, 0.56, 0.52), stoneMat, 0, 0.56, 0);
      addPart(new THREE.BoxGeometry(0.96, 0.1, 0.64), bronzeMat, 0, 0.88, 0);
      addPart(new THREE.OctahedronGeometry(0.18, 0), relicMat, 0, 1.26, 0);
      break;
    }

    case EVfxPropKind.TeslaCoil: {
      // Monumental Gothic copper-and-brass Arcane Tesla Tower + 3 radial grounding pylons (batched into 4 materials)
      const copperMat = createPropPbrMaterial(0xc86d3b, 0.26, 0.88);
      ownedMaterials.push(copperMat);

      // Octagonal basalt foundation plinth + heavy bolted dark-iron mounting ring
      addPart(new THREE.CylinderGeometry(0.76, 0.92, 0.22, 8), stoneMat, 0, 0.11, 0);
      addPart(new THREE.CylinderGeometry(0.56, 0.64, 0.14, 8), darkIronMat, 0, 0.28, 0);

      // Primary heavy copper induction helical rings around lower coil stage
      addPart(new THREE.TorusGeometry(0.46, 0.042, 8, 20), copperMat, 0, 0.44, 0, Math.PI / 2, 0, 0);
      addPart(new THREE.TorusGeometry(0.43, 0.038, 8, 20), copperMat, 0, 0.58, 0, Math.PI / 2, 0, 0);
      addPart(new THREE.TorusGeometry(0.4, 0.034, 8, 20), copperMat, 0, 0.72, 0, Math.PI / 2, 0, 0);

      // Central copper-wound secondary resonator cylinder + glowing induction core rings
      addPart(new THREE.CylinderGeometry(0.19, 0.24, 1.38, 12), copperMat, 0, 1.12, 0);
      addPart(new THREE.CylinderGeometry(0.11, 0.13, 0.52, 8), darkIronMat, 0, 2.04, 0);

      // Stacked high-voltage insulator discs between secondary coil and top terminal
      addPart(new THREE.CylinderGeometry(0.28, 0.28, 0.055, 12), darkIronMat, 0, 1.84, 0);
      addPart(new THREE.CylinderGeometry(0.24, 0.24, 0.055, 12), darkIronMat, 0, 1.98, 0);
      addPart(new THREE.CylinderGeometry(0.2, 0.2, 0.055, 12), darkIronMat, 0, 2.12, 0);

      // Crown polished brass/copper toroidal discharge terminal + glowing corona finial
      addPart(new THREE.TorusGeometry(0.42, 0.115, 12, 24), copperMat, 0, 2.38, 0, Math.PI / 2, 0, 0);
      addPart(new THREE.SphereGeometry(0.16, 12, 8), emberMat, 0, 2.38, 0);
      addPart(new THREE.ConeGeometry(0.06, 0.34, 6), emberMat, 0, 2.66, 0);

      // 3 radial grounding conductor pylons at radius 1.15m, tip height 1.28m (angles 0°, 120°, 240°)
      for (let i = 0; i < 3; i += 1) {
        const ang = (i / 3) * Math.PI * 2;
        const cosA = Math.cos(ang);
        const sinA = Math.sin(ang);
        const rx = cosA * 1.15;
        const rz = sinA * 1.15;
        addPart(new THREE.CylinderGeometry(0.16, 0.22, 0.18, 6), stoneMat, rx, 0.09, rz);
        addPart(new THREE.CylinderGeometry(0.045, 0.075, 1.06, 6), darkIronMat, rx, 0.68, rz);
        addPart(new THREE.TorusGeometry(0.09, 0.022, 6, 12), copperMat, rx, 1.12, rz, Math.PI / 2, 0, 0);
        addPart(new THREE.OctahedronGeometry(0.095, 0), emberMat, rx, 1.28, rz);
        // Horizontal ground busbar connecting each pylon back to central basalt plinth
        addPart(
          new THREE.BoxGeometry(0.72, 0.06, 0.08),
          darkIronMat,
          cosA * 0.78,
          0.08,
          sinA * 0.78,
          0,
          -ang,
          0,
        );
      }
      break;
    }

    case EVfxPropKind.None:
    default:
      break;
  }

  for (const [mat, geoms] of buckets.entries()) {
    if (geoms.length === 0) continue;
    const merged = geoms.length === 1 ? geoms[0] : mergeGeometries(geoms, false);
    if (geoms.length > 1) {
      for (const g of geoms) g.dispose();
    }
    if (!merged) continue;
    merged.computeBoundingSphere();
    ownedGeometries.push(merged);
    const mesh = new THREE.Mesh(merged, mat);
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    group.add(mesh);
  }

  return { group, ownedGeometries, ownedMaterials };
}

interface IBuiltElementController {
  def: IVfxRecipeElement;
  object: THREE.Object3D;
  lifetime: IVfxLifetime;
  energyUniforms: IVfxEnergyUniforms | null;
  ribbonUniforms: IVfxRibbonUniforms | null;
  sparkUniforms: IVfxSparkUniforms | null;
  barrageUniforms: IVfxBezierBarrageUniforms | null;
  billboardSizeUniform: TslFloatUniform | null;
  ribbonGeometry: THREE.BufferGeometry | null;
  lastKinkStep: number;
  hasCachedPath: boolean;
  lastAx: number;
  lastAy: number;
  lastAz: number;
  lastBx: number;
  lastBz: number;
  lastLat: number;
}

export interface IBuiltEffectRig extends IPoolableRig {
  readonly recipe: IVfxRecipe;
  readonly clock: IVfxClock;
  readonly elements: IBuiltElementController[];
  readonly boundsCenter: THREE.Vector3;
  boundsRadius: number;
  applyInstance(instance: IVfxInstance, context: IVfxUpdateContext): void;
  getActiveDrawCount(quality: EVfxQualityTier): number;
}

function isElementVisibleForQuality(flags: EVfxElementFlags, quality: EVfxQualityTier): boolean {
  if ((flags & EVfxElementFlags.QualityHighOnly) !== 0 && quality < EVfxQualityTier.High) {
    return false;
  }
  if ((flags & EVfxElementFlags.QualityMediumPlus) !== 0 && quality < EVfxQualityTier.Medium) {
    return false;
  }
  return true;
}

function qualitySparkRatio(quality: EVfxQualityTier): number {
  if (quality === EVfxQualityTier.Low) return 0.22;
  if (quality === EVfxQualityTier.Medium) return 0.72;
  return 1.0;
}

function evaluateArcPosition(
  start: THREE.Vector3,
  end: THREE.Vector3,
  arcHeight: number,
  lateralBend: number,
  t: number,
  out: THREE.Vector3,
): THREE.Vector3 {
  const u = Math.min(1, Math.max(0, t));
  const inv = 1 - u;
  _mid.copy(start).add(end).multiplyScalar(0.5);
  _mid.y += arcHeight;
  if (Math.abs(lateralBend) > 1e-4) {
    const dx = end.x - start.x;
    const dz = end.z - start.z;
    const len = Math.max(Math.hypot(dx, dz), 1e-4);
    _mid.x += (-dz / len) * lateralBend;
    _mid.z += (dx / len) * lateralBend;
  }
  out.set(
    inv * inv * start.x + 2 * inv * u * _mid.x + u * u * end.x,
    inv * inv * start.y + 2 * inv * u * _mid.y + u * u * end.y,
    inv * inv * start.z + 2 * inv * u * _mid.z + u * u * end.z,
  );
  return out;
}

/**
 * Compiles a complete data-driven `IVfxRecipe` into a pooled Three.js rig using
 * ONLY our shared TSL node library (`nodes/**`) and module-scope unit geometries.
 */
export function buildEffectRig(recipe: IVfxRecipe): IBuiltEffectRig {
  const root = new THREE.Group();
  root.name = `foundry:${recipe.id}`;
  const clock = createClock({ seconds: 0, rate: 1, motion: 1 });
  const sharedGeoms = getSharedUnitGeometries();

  const ownedMaterials: THREE.Material[] = [];
  const ownedGeometries: THREE.BufferGeometry[] = [];
  const controllers: IBuiltElementController[] = [];

  // Pre-compute the primary projectile shell's exact flight window so trailing ribbons
  // and wake particles stay 1:1 locked behind the projectile head and burn off cleanly after impact.
  let flightStartFrac = 0;
  let flightDurFrac = 1;
  let hasProjectileShell = false;
  for (const e of recipe.elements) {
    if (e.role === EVfxRole.Shell && (e.flags & EVfxElementFlags.FollowProjectile) !== 0) {
      flightStartFrac = e.timing.startFrac;
      flightDurFrac = Math.max(0.05, e.timing.durationFrac);
      hasProjectileShell = true;
      break;
    }
  }

  for (const elem of recipe.elements) {
    const looping = recipe.durationMs === 0 || (elem.flags & EVfxElementFlags.LoopElement) !== 0;
    const baseDurSec = Math.max(0.05, (recipe.durationMs > 0 ? recipe.durationMs / 1000 : 2.4) * elem.timing.durationFrac);

    const lifetime = createLifetime({
      bornAt: 0,
      duration: baseDurSec,
      fadeIn: elem.timing.fadeInFrac,
      hold: elem.timing.holdFrac,
      fadeOut: elem.timing.fadeOutFrac,
      seed: 1,
      looping,
    });

    if (elem.role === EVfxRole.PropMesh) {
      const propHost = buildProceduralPropHost(elem.propKind, elem.look);
      propHost.group.position.set(elem.offset.x, elem.offset.y, elem.offset.z);
      propHost.group.scale.set(elem.scale.x, elem.scale.y, elem.scale.z);
      root.add(propHost.group);
      ownedGeometries.push(...propHost.ownedGeometries);
      ownedMaterials.push(...propHost.ownedMaterials);
      controllers.push({
        def: elem,
        object: propHost.group,
        lifetime,
        energyUniforms: null,
        ribbonUniforms: null,
        sparkUniforms: null,
        barrageUniforms: null,
        billboardSizeUniform: null,
        ribbonGeometry: null,
        lastKinkStep: -1,
        hasCachedPath: false,
        lastAx: 0,
        lastAy: 0,
        lastAz: 0,
        lastBx: 0,
        lastBz: 0,
        lastLat: 0,
      });
      continue;
    }

    const energyU = createEnergyUniforms(elem.look, {
      intensity: elem.intensity,
      opacity: elem.opacity,
      turbulence: elem.turbulence,
      erosion: elem.erosion,
      rimPower: elem.rimPower,
      bands: elem.bands,
      speed: elem.speed,
    });

    const isAdditive = (elem.flags & EVfxElementFlags.Additive) !== 0;
    const mat = new THREE.MeshBasicNodeMaterial();
    mat.transparent = true;
    mat.depthWrite = false;
    mat.depthTest = true;
    mat.fog = false;
    mat.blending = isAdditive ? THREE.AdditiveBlending : THREE.NormalBlending;
    mat.side = THREE.DoubleSide;

    const ageNode = normalizedAge(clock, lifetime);
    const envNode = stageEnvelope(ageNode, lifetime);

    let mesh: THREE.Mesh;
    let ribbonUniforms: IVfxRibbonUniforms | null = null;
    let sparkUniforms: IVfxSparkUniforms | null = null;
    let barrageUniforms: IVfxBezierBarrageUniforms | null = null;
    let billboardSizeUniform: TslFloatUniform | null = null;
    let ribbonGeometry: THREE.BufferGeometry | null = null;

    switch (elem.role) {
      case EVfxRole.BillboardFlash: {
        const sizeU = uniform(Math.max(elem.scale.x, elem.scale.y));
        billboardSizeUniform = sizeU;
        const shape = radialShape(float(0.32), clock, elem.look);
        energyU.erosion.value = Math.min(elem.erosion, 0.06);
        const flashEnergyArgs = energyArgs(elem.look, shape, clock, lifetime, energyU, envNode, float(0));
        flashEnergyArgs.fastMode = true;
        const out = energyNode(flashEnergyArgs);
        mat.colorNode = out.color;
        mat.opacityNode = out.alpha;
        mat.vertexNode = billboardClipPosition(sizeU.mul(energyU.scale));
        mesh = new THREE.Mesh(sharedGeoms.quad, mat);
        mesh.frustumCulled = false;
        break;
      }

      case EVfxRole.GroundDecal: {
        const spin = float(elem.speed * 0.45);
        const isRuneCircle = elem.decalShape === EVfxDecalShape.RuneCircle;
        const isCraterOrRing =
          elem.decalShape === EVfxDecalShape.Circle ||
          elem.decalShape === EVfxDecalShape.Square ||
          elem.decalShape === EVfxDecalShape.Ring;
        const shape = isRuneCircle
          ? layeredArcaneCircleShape(elem.look, clock, spin)
          : decalShape(elem.decalShape, clock, float(elem.coneAngleRad), spin, elem.look);
        if (isRuneCircle) {
          // Keep hair-thin calligraphic filigree razor-sharp across every energy look
          energyU.erosion.value = Math.min(elem.erosion, 0.03);
        } else if (isCraterOrRing) {
          // Keep shattered ground crater cracks & shockwave ring spikes razor-sharp
          energyU.erosion.value = Math.min(elem.erosion, 0.08);
        }
        const decalEnergyArgs = energyArgs(elem.look, shape, clock, lifetime, energyU, envNode, float(0));
        if (isRuneCircle || isCraterOrRing) {
          decalEnergyArgs.fastMode = true;
        }
        const out = energyNode(decalEnergyArgs);
        mat.colorNode = out.color;
        mat.opacityNode = out.alpha;
        mat.polygonOffset = true;
        mat.polygonOffsetFactor = -1;
        mat.polygonOffsetUnits = -1;
        mesh = new THREE.Mesh(sharedGeoms.decal, mat);
        if ((elem.flags & EVfxElementFlags.VerticalDisc) !== 0) {
          mesh.rotation.x = Math.PI / 2;
        }
        break;
      }

      case EVfxRole.RingWave: {
        const isRuneWave = elem.decalShape === EVfxDecalShape.RuneCircle;
        const shape = isRuneWave
          ? arcaneRingWaveShape(elem.look, ageNode, clock, float(elem.speed * 0.55))
          : ringShape(ageNode, float(0.14), clock);
        energyU.erosion.value = isRuneWave ? Math.min(elem.erosion, 0.03) : Math.min(elem.erosion, 0.06);
        const waveEnergyArgs = energyArgs(elem.look, shape, clock, lifetime, energyU, envNode, float(0));
        waveEnergyArgs.fastMode = true;
        const out = energyNode(waveEnergyArgs);
        mat.colorNode = out.color;
        mat.opacityNode = out.alpha;
        mat.polygonOffset = true;
        mat.polygonOffsetFactor = -1;
        mat.polygonOffsetUnits = -1;
        mesh = new THREE.Mesh(sharedGeoms.decal, mat);
        if ((elem.flags & EVfxElementFlags.VerticalDisc) !== 0) {
          mesh.rotation.x = Math.PI / 2;
        }
        break;
      }

      case EVfxRole.Shell: {
        const isProjectile = (elem.flags & EVfxElementFlags.FollowProjectile) !== 0;
        const isHemisphere = elem.shellShape === EVfxShellShape.Hemisphere;
        const { shape, rim } = meshShape(
          energyU.rimPower,
          false,
          elem.look,
          clock,
          isProjectile,
          isAdditive,
        );
        // CRITICAL: Solid (non-additive) spheres & domes MUST render FrontSide only so
        // back-faces never z-sort over the blazing front hemisphere.
        if (!isAdditive) {
          mat.side = THREE.FrontSide;
        }
        const isDenseCore =
          elem.look === EVfxEnergy.Fire ||
          (!isAdditive && elem.look === EVfxEnergy.Shadow);
        if (isDenseCore) {
          energyU.erosion.value = Math.min(elem.erosion, 0.06);
        }
        const shellEnergyArgs = energyArgs(
          elem.look,
          shape,
          clock,
          lifetime,
          energyU,
          envNode,
          rim,
        );
        if (isDenseCore) {
          shellEnergyArgs.fastMode = true;
        }
        const out = energyNode(shellEnergyArgs);
        mat.colorNode = out.color;
        mat.opacityNode = out.alpha;
        applyVolumetricShellKernel(
          mat,
          elem.look,
          clock,
          lifetime,
          energyU.turbulence,
          isProjectile,
          isHemisphere,
          isAdditive,
        );
        let geom: THREE.BufferGeometry = sharedGeoms.sphere;
        if (isHemisphere) geom = sharedGeoms.hemisphere;
        else if (elem.shellShape === EVfxShellShape.Capsule) geom = sharedGeoms.capsule;
        else if (elem.shellShape === EVfxShellShape.Box) geom = sharedGeoms.box;
        else if (elem.shellShape === EVfxShellShape.Crystal) geom = sharedGeoms.crystal;
        mesh = new THREE.Mesh(geom, mat);
        break;
      }

      case EVfxRole.Pillar: {
        const { shape, rim } = meshShape(energyU.rimPower, true, elem.look, clock);
        const out = energyNode(energyArgs(elem.look, shape, clock, lifetime, energyU, envNode, rim));
        mat.colorNode = out.color;
        mat.opacityNode = out.alpha;
        mesh = new THREE.Mesh(sharedGeoms.pillar, mat);
        break;
      }

      case EVfxRole.Ribbon: {
        const isKinked = (elem.flags & EVfxElementFlags.KinkedBolt) !== 0;
        const isHelix = (elem.flags & EVfxElementFlags.HelicalBeam) !== 0;
        const isFollow = (elem.flags & EVfxElementFlags.FollowProjectile) !== 0;
        const ribbonKind = isKinked || isHelix
          ? EVfxRibbonKind.Lightning
          : isFollow
            ? EVfxRibbonKind.Trail
            : EVfxRibbonKind.Beam;
        ribbonUniforms = createRibbonUniforms({
          width: elem.ribbonWidth,
          head: isFollow ? 0 : 1,
          tailLength: isFollow ? 0.54 : 1.0,
          jitterAmp: isHelix ? 0.34 : isKinked ? 0.32 : 0.0,
          kinkFreq: isHelix ? 10.5 : 8.5,
          strobeRate: isHelix ? 22.0 : 18.0,
          thicknessMode: isFollow ? EVfxRibbonThickness.TaperTail : EVfxRibbonThickness.PinchEndpoints,
          cameraMode: EVfxRibbonCamera.ScreenConsistent,
          kinkEnabled: isKinked || isHelix,
        });
        if (isHelix) {
          ribbonUniforms.kinkEnabled.value = 2;
        }
        const shape = ribbonShape(ribbonUniforms, ribbonKind, clock, lifetime);
        energyU.erosion.value = Math.min(elem.erosion, 0.06);
        const ribbonEnergyArgs = energyArgs(elem.look, shape, clock, lifetime, energyU, envNode, float(0));
        ribbonEnergyArgs.fastMode = true;
        const out = energyNode(ribbonEnergyArgs);
        mat.colorNode = out.color;
        mat.opacityNode = out.alpha;
        applyRibbonKernel(mat, ribbonUniforms, clock, lifetime);
        ribbonGeometry = buildUnitRibbonStripGeometry(isHelix ? 52 : isKinked ? 44 : 36);
        ownedGeometries.push(ribbonGeometry);
        mesh = new THREE.Mesh(ribbonGeometry, mat);
        mesh.frustumCulled = false;
        break;
      }

      case EVfxRole.BezierBarrage: {
        barrageUniforms = createBezierBarrageUniforms({
          width: elem.ribbonWidth > 0 ? elem.ribbonWidth : 0.13,
          tailLength: 0.25,
          originSpread: 1.05,
          curveSpread: elem.spread > 0 ? elem.spread : 1.65,
          arcHeight: elem.arcHeight > 0 ? elem.arcHeight : 1.85,
          areaRadius: 2.35,
          spiralTurns: 1.4,
          staggerSpan: 0.5,
        });
        const barrageFade = applyBezierBarrageKernel(
          mat,
          barrageUniforms,
          clock,
          lifetime,
          ageNode,
        );
        const shape = bezierBarrageShape(clock);
        const barrageEnergyArgs = energyArgs(
          elem.look,
          shape,
          clock,
          lifetime,
          energyU,
          envNode.mul(barrageFade),
          float(0),
        );
        barrageEnergyArgs.fastMode = true;
        const out = energyNode(barrageEnergyArgs);
        mat.colorNode = out.color;
        mat.opacityNode = out.alpha;
        const barrageGeom = getSharedBarrageGeometry(elem.count > 0 ? elem.count : 160);
        mesh = new THREE.Mesh(barrageGeom, mat);
        mesh.frustumCulled = false;
        break;
      }

      case EVfxRole.InstancedSparks:
      default: {
        const isArcaneGlyphMotes =
          elem.sparkPattern === EVfxSparkPattern.OrbitingMotes &&
          (elem.look === EVfxEnergy.Arcane ||
            elem.look === EVfxEnergy.Force ||
            elem.look === EVfxEnergy.Holy ||
            elem.look === EVfxEnergy.Shadow ||
            elem.look === EVfxEnergy.Lightning);
        const isWakeTrail = (elem.flags & EVfxElementFlags.FollowProjectile) !== 0;
        const isGatherPreVfx =
          (elem.flags & EVfxElementFlags.AtOrigin) !== 0 &&
          elem.timing.startFrac === 0 &&
          elem.timing.durationFrac <= 0.35;
        const isVolumetricCloud =
          elem.look === EVfxEnergy.Smoke ||
          elem.look === EVfxEnergy.Shadow ||
          (elem.look === EVfxEnergy.Fire &&
            (elem.sparkPattern === EVfxSparkPattern.RisingEmbers ||
              elem.sparkPattern === EVfxSparkPattern.ConeSpray)) ||
          (elem.look === EVfxEnergy.Acid && elem.sparkPattern === EVfxSparkPattern.Bubbles);
        const sparkBaseSize = isArcaneGlyphMotes
          ? 0.36
          : isVolumetricCloud
            ? elem.look === EVfxEnergy.Smoke
              ? 0.86
              : isWakeTrail
                ? 0.48
                : 0.46
            : elem.sparkPattern === EVfxSparkPattern.IceShards || elem.look === EVfxEnergy.Lightning
              ? 0.3
              : elem.sparkPattern === EVfxSparkPattern.VineStrands ||
                  elem.sparkPattern === EVfxSparkPattern.Bubbles
                ? 0.25
                : 0.24;
        sparkUniforms = createSparkUniforms(
          elem.sparkPattern,
          elem.spread,
          elem.speed,
          sparkBaseSize,
          elem.coneAngleRad,
        );
        const sparkFade = applyInstancedSparkKernel(
          mat,
          elem.sparkPattern,
          clock,
          lifetime,
          ageNode,
          sparkUniforms,
          isWakeTrail,
          isGatherPreVfx,
        );
        const particleAge = computeSparkParticleAge(
          clock,
          lifetime,
          ageNode,
          sparkUniforms,
          isWakeTrail,
        );
        const shape = isArcaneGlyphMotes
          ? instancedArcaneGlyphShape(clock)
          : sparkShape(elem.sparkPattern, elem.look, clock, particleAge);
        energyU.erosion.value = isArcaneGlyphMotes
          ? Math.min(elem.erosion, 0.03)
          : Math.min(elem.erosion, 0.06);
        const sparkEnergyArgs = energyArgs(
          elem.look,
          shape,
          clock,
          lifetime,
          energyU,
          envNode.mul(sparkFade),
          float(0),
        );
        sparkEnergyArgs.fastMode = true;
        const out = energyNode(sparkEnergyArgs);
        mat.colorNode = out.color;
        mat.opacityNode = out.alpha;
        const instGeom = getSharedSparkGeometry(elem.count);
        mesh = new THREE.Mesh(instGeom, mat);
        mesh.frustumCulled = false;
        break;
      }
    }

    mesh.name = `el:${elem.id}`;
    mesh.renderOrder = isAdditive ? 20 : 12;
    root.add(mesh);
    ownedMaterials.push(mat);

    controllers.push({
      def: elem,
      object: mesh,
      lifetime,
      energyUniforms: energyU,
      ribbonUniforms,
      sparkUniforms,
      barrageUniforms,
      billboardSizeUniform,
      ribbonGeometry,
      lastKinkStep: -1,
      hasCachedPath: false,
      lastAx: 0,
      lastAy: 0,
      lastAz: 0,
      lastBx: 0,
      lastBz: 0,
      lastLat: 0,
    });
  }

  const boundsCenter = new THREE.Vector3();

  const rig: IBuiltEffectRig = {
    recipeId: recipe.id,
    recipe,
    root,
    clock,
    elements: controllers,
    boundsCenter,
    boundsRadius: Math.max(3.5, recipe.footprintRadius * 1.8),

    applyInstance(instance: IVfxInstance, context: IVfxUpdateContext): void {
      const style = context.styleOverride ?? instance.style;
      const usage = context.usageOverride ?? instance.usage ?? _defaultUsage;
      const rate = Math.max(0.05, style.speed);
      const motion = Math.min(1, Math.max(0, context.motion));

      clock.seconds.value = context.seconds;
      clock.rate.value = rate;
      clock.motion.value = motion;

      const totalDurSec =
        recipe.durationMs > 0 ? Math.max(0.05, recipe.durationMs / 1000) : 2.6;
      const isBetween = recipe.anchor === EVfxAnchorKind.Between;

      _start.set(instance.position.x, instance.position.y, instance.position.z);
      _end.set(instance.target.x, instance.target.y, instance.target.z);

      // Guard against degenerate zero-length Between vectors
      if (isBetween && _start.distanceToSquared(_end) < 0.01) {
        _end.set(_start.x, _start.y, _start.z + 3.0);
      }

      const yaw = Math.atan2(_end.x - _start.x, _end.z - _start.z);
      const segLength = Math.max(1.2, _start.distanceTo(_end));
      const scaleMul = Math.max(0.15, style.scale);

      // Update world culling bounds (zero-alloc) for per-bay camera frustum culling
      if (isBetween) {
        boundsCenter.set(
          (_start.x + _end.x) * 0.5,
          (_start.y + _end.y) * 0.5 + 1.2,
          (_start.z + _end.z) * 0.5,
        );
        rig.boundsRadius = Math.max(3.4, segLength * 0.65 + recipe.footprintRadius * scaleMul);
      } else {
        boundsCenter.set(_start.x, _start.y + 1.2, _start.z);
        rig.boundsRadius = Math.max(3.2, recipe.footprintRadius * scaleMul * 1.85);
      }

      for (let i = 0; i < controllers.length; i += 1) {
        const ctrl = controllers[i];
        const def = ctrl.def;
        const visibleByQuality = isElementVisibleForQuality(def.flags, context.quality);
        if (!visibleByQuality) {
          ctrl.object.visible = false;
          continue;
        }

        const isLoop = recipe.durationMs === 0 || (def.flags & EVfxElementFlags.LoopElement) !== 0;
        const elemBornAt = instance.bornAt + (def.timing.startFrac * totalDurSec) / rate;
        const elemDuration = Math.max(0.05, totalDurSec * def.timing.durationFrac);

        ctrl.lifetime.bornAt.value = elemBornAt;
        ctrl.lifetime.duration.value = elemDuration;
        ctrl.lifetime.fadeIn.value = def.timing.fadeInFrac;
        ctrl.lifetime.hold.value = def.timing.holdFrac;
        ctrl.lifetime.fadeOut.value = def.timing.fadeOutFrac;
        ctrl.lifetime.seed.value = instance.seed + i * 17;
        ctrl.lifetime.looping.value = isLoop ? 1 : 0;

        _scratchAgeCfg.bornAt = elemBornAt;
        _scratchAgeCfg.duration = elemDuration;
        _scratchAgeCfg.fadeIn = def.timing.fadeInFrac;
        _scratchAgeCfg.hold = def.timing.holdFrac;
        _scratchAgeCfg.fadeOut = def.timing.fadeOutFrac;
        _scratchAgeCfg.looping = isLoop;
        const localAge = normalizedAgeAt(context.seconds, rate, _scratchAgeCfg);

        // Hide one-shot elements cleanly outside their active time window
        if (!isLoop && (context.seconds < elemBornAt || localAge >= 0.9999)) {
          ctrl.object.visible = false;
          continue;
        }
        ctrl.object.visible = true;

        if (ctrl.energyUniforms) {
          applyStyleToUniforms(
            ctrl.energyUniforms,
            style,
            def.intensity,
            def.opacity,
            context.intensityMultiplier,
            context.quality,
          );
        }

        if (ctrl.sparkUniforms) {
          ctrl.sparkUniforms.activeRatio.value = qualitySparkRatio(context.quality);
          ctrl.sparkUniforms.scale.value = scaleMul;
        }

        if (ctrl.billboardSizeUniform) {
          const pulse = isLoop
            ? 0.92 + Math.sin(context.seconds * motion * 3.1 + instance.seed) * 0.08
            : 0.72 + Math.sin(localAge * Math.PI) * 0.42;
          ctrl.billboardSizeUniform.value = Math.max(def.scale.x, def.scale.y) * pulse;
        }

        // Spatial placement per role & delivery semantics (skip redundant static PropMesh matrix writes)
        if (def.role === EVfxRole.PropMesh) {
          const px = _start.x + def.offset.x * scaleMul;
          const py = _start.y + def.offset.y * scaleMul;
          const pz = _start.z + def.offset.z * scaleMul;
          if (
            !ctrl.hasCachedPath ||
            Math.abs(px - ctrl.lastAx) > 0.001 ||
            Math.abs(py - ctrl.lastAy) > 0.001 ||
            Math.abs(pz - ctrl.lastAz) > 0.001 ||
            Math.abs(scaleMul - ctrl.lastLat) > 0.001
          ) {
            ctrl.hasCachedPath = true;
            ctrl.lastAx = px;
            ctrl.lastAy = py;
            ctrl.lastAz = pz;
            ctrl.lastLat = scaleMul;
            ctrl.object.position.set(px, py, pz);
            ctrl.object.scale.set(
              def.scale.x * scaleMul,
              def.scale.y * scaleMul,
              def.scale.z * scaleMul,
            );
          }
          continue;
        }

        if (def.role === EVfxRole.BezierBarrage && ctrl.barrageUniforms) {
          ctrl.object.position.set(0, 0, 0);
          ctrl.object.rotation.set(0, 0, 0);
          ctrl.object.scale.set(1, 1, 1);

          const layerSpreadFactor = def.spread > 0 ? def.spread / 1.65 : 1.0;
          const layerArcFactor = def.arcHeight > 0 ? def.arcHeight / 1.85 : 1.0;
          ctrl.barrageUniforms.startPos.value.set(
            _start.x + def.offset.x,
            _start.y + def.offset.y,
            _start.z + def.offset.z,
          );
          ctrl.barrageUniforms.endPos.value.set(_end.x, _end.y + 0.72, _end.z);
          ctrl.barrageUniforms.width.value = def.ribbonWidth > 0 ? def.ribbonWidth : 0.13;
          ctrl.barrageUniforms.originSpread.value = usage.originSpread;
          ctrl.barrageUniforms.curveSpread.value = usage.curveSpread * layerSpreadFactor;
          ctrl.barrageUniforms.arcHeight.value = 1.85 * layerArcFactor;
          ctrl.barrageUniforms.areaRadius.value = usage.areaRadius;
          ctrl.barrageUniforms.spiralTurns.value = usage.spiralTurns;
          ctrl.barrageUniforms.usageMode.value = usage.kind;
          ctrl.barrageUniforms.easingMode.value = usage.easing;
          ctrl.barrageUniforms.activeRatio.value = qualitySparkRatio(context.quality);
          ctrl.barrageUniforms.scale.value = scaleMul;
          continue;
        }

        if (def.role === EVfxRole.Ribbon && ctrl.ribbonGeometry && ctrl.ribbonUniforms) {
          const isFollow = (def.flags & EVfxElementFlags.FollowProjectile) !== 0;
          const isKinked = (def.flags & EVfxElementFlags.KinkedBolt) !== 0;
          const isHelix = (def.flags & EVfxElementFlags.HelicalBeam) !== 0;
          const isTeslaArc = (def.flags & EVfxElementFlags.TeslaArc) !== 0;
          const isMultiHop = (def.flags & EVfxElementFlags.MultiHop) !== 0;
          const isVolley = (def.flags & EVfxElementFlags.SwarmVolley) !== 0;

          ctrl.object.position.set(0, 0, 0);
          ctrl.object.rotation.set(0, 0, 0);
          ctrl.object.scale.set(1, 1, 1);
          ctrl.ribbonUniforms.width.value = def.ribbonWidth * scaleMul;

          if (isTeslaArc) {
            // Live discharge arc leaping from the top brass torus down to one of the 3 radial grounding pylons
            const pylonAngle = (def.hopIndex / 3) * Math.PI * 2;
            const cosA = Math.cos(pylonAngle);
            const sinA = Math.sin(pylonAngle);
            _hopA.set(
              _start.x + cosA * 0.38 * scaleMul,
              _start.y + 2.38 * scaleMul,
              _start.z + sinA * 0.38 * scaleMul,
            );
            _hopB.set(
              _start.x + cosA * 1.15 * scaleMul,
              _start.y + 1.28 * scaleMul,
              _start.z + sinA * 1.15 * scaleMul,
            );
          } else if (isMultiHop) {
            // Deterministic 3-hop chain across target cell and two neighboring offset cells
            const hopOffsetB = seededVariationAt(instance.seed, 11, -1.6, 1.6);
            const hopOffsetC = seededVariationAt(instance.seed, 23, -1.8, 1.8);
            if (def.hopIndex === 0) {
              _hopA.set(_start.x, _start.y + def.offset.y, _start.z);
              _hopB.set(_end.x, _end.y + def.offset.y, _end.z);
            } else if (def.hopIndex === 1) {
              _hopA.set(_end.x, _end.y + def.offset.y, _end.z);
              _hopB.set(_end.x + 1.45, _end.y + def.offset.y, _end.z + hopOffsetB);
            } else {
              _hopA.set(_end.x + 1.45, _end.y + def.offset.y, _end.z + hopOffsetB);
              _hopB.set(_end.x - 1.35, _end.y + def.offset.y, _end.z + hopOffsetC + 1.15);
            }
          } else {
            _hopA.set(
              _start.x + def.offset.x,
              _start.y + def.offset.y,
              _start.z + def.offset.z,
            );
            _hopB.set(_end.x, _end.y + 0.72, _end.z);
            if (recipe.id === 'spell.meteor') {
              _hopA.set(_end.x - 2.6, _end.y + 6.4, _end.z - 2.2);
              _hopB.set(_end.x, _end.y + 0.15, _end.z);
            }
          }

          // Both kinked lightning and smooth trails upload the base strip ONCE on anchor change;
          // 100% of jagged multi-octave lightning fracture animates on GPU via `applyRibbonKernel`.
          const lateral = isVolley ? (def.hopIndex - 1.5) * 0.72 : 0;
          const pathMoved =
            !ctrl.hasCachedPath ||
            Math.abs(_hopA.x - ctrl.lastAx) > 0.01 ||
            Math.abs(_hopA.y - ctrl.lastAy) > 0.01 ||
            Math.abs(_hopA.z - ctrl.lastAz) > 0.01 ||
            Math.abs(_hopB.x - ctrl.lastBx) > 0.01 ||
            Math.abs(_hopB.z - ctrl.lastBz) > 0.01 ||
            Math.abs(lateral - ctrl.lastLat) > 0.01;
          if (pathMoved) {
            ctrl.hasCachedPath = true;
            ctrl.lastAx = _hopA.x;
            ctrl.lastAy = _hopA.y;
            ctrl.lastAz = _hopA.z;
            ctrl.lastBx = _hopB.x;
            ctrl.lastBz = _hopB.z;
            ctrl.lastLat = lateral;
            const pathArc = isTeslaArc
              ? 0.42 * scaleMul
              : isKinked || isHelix
                ? def.arcHeight
                : def.arcHeight > 0
                  ? def.arcHeight
                  : recipe.arcHeight;
            writeRibbonPathInPlace(
              ctrl.ribbonGeometry,
              _hopA,
              _hopB,
              pathArc,
              lateral,
            );
          }
          if (isKinked || isHelix) {
            ctrl.ribbonUniforms.jitterAmp.value =
              (isHelix ? 0.36 : isTeslaArc ? 0.25 : 0.32) * scaleMul;
            ctrl.ribbonUniforms.head.value = 1.0;
            ctrl.ribbonUniforms.tailLength.value = 1.0;
          } else if (isFollow) {
            if (hasProjectileShell) {
              // Lock ribbon head 1:1 to the projectile ball so the trail NEVER pokes ahead of it,
              // then smoothly contract the tail after impact as the remaining wake burns away.
              const recipeElapsed = Math.max(0, (context.seconds - instance.bornAt) * rate);
              const flightStartSec = flightStartFrac * totalDurSec;
              const flightDurSec = Math.max(0.05, flightDurFrac * totalDurSec);
              const flightEndSec = flightStartSec + flightDurSec;
              const projProgress = Math.min(
                1,
                Math.max(0, (recipeElapsed - flightStartSec) / flightDurSec),
              );
              ctrl.ribbonUniforms.head.value = projProgress;
              if (recipeElapsed > flightEndSec) {
                const elemEndSec = (def.timing.startFrac + def.timing.durationFrac) * totalDurSec;
                const lingerWin = Math.max(0.05, elemEndSec - flightEndSec);
                const lingerFrac = Math.min(1, Math.max(0, (recipeElapsed - flightEndSec) / lingerWin));
                ctrl.ribbonUniforms.tailLength.value = 0.54 * (1 - lingerFrac * 0.88);
              } else {
                ctrl.ribbonUniforms.tailLength.value = 0.54;
              }
            } else {
              // Standalone dart ribbon (e.g. Magic Missile Volley)
              ctrl.ribbonUniforms.head.value = Math.min(1.0, localAge * 1.15);
              const endDissipate = Math.max(0, (localAge - 0.82) / 0.18);
              ctrl.ribbonUniforms.tailLength.value = 0.44 * (1 - endDissipate * 0.86);
            }
          } else {
            ctrl.ribbonUniforms.head.value = 1.0;
            ctrl.ribbonUniforms.tailLength.value = 1.0;
          }
          continue;
        }

        // Follow projectile core / trailing sparks
        if ((def.flags & EVfxElementFlags.FollowProjectile) !== 0 && isBetween) {
          if (recipe.id === 'spell.meteor') {
            _hopA.set(_end.x - 2.6, _end.y + 6.4, _end.z - 2.2);
            _hopB.set(_end.x, _end.y + 0.15, _end.z);
          } else {
            _hopA.set(_start.x, _start.y + def.offset.y, _start.z);
            _hopB.set(_end.x, _end.y + 0.72, _end.z);
          }
          const arcH = def.arcHeight > 0 ? def.arcHeight : recipe.arcHeight;
          evaluateArcPosition(_hopA, _hopB, arcH, 0, localAge, _pos);
          ctrl.object.position.copy(_pos);
          if (recipe.trajectory !== EVfxTrajectoryKind.None) {
            // Align projectile nose (+Z) & sculpted flame tail / 3D wake (-Z) smoothly along instantaneous flight tangent
            const lookT = Math.min(1, localAge + 0.025);
            if (lookT > localAge + 0.001) {
              evaluateArcPosition(_hopA, _hopB, arcH, 0, lookT, _posNext);
              ctrl.object.lookAt(_posNext);
            } else {
              ctrl.object.rotation.set(0, yaw, 0);
            }
          }
          // Smooth launch swell during the first 12% of projectile flight so fireballs ignite out of the caster's hand
          const igniteScale =
            def.role === EVfxRole.Shell && localAge < 0.12
              ? 0.45 + 0.55 * Math.sin((localAge / 0.12) * (Math.PI * 0.5))
              : 1.0;
          ctrl.object.scale.set(
            def.scale.x * scaleMul * igniteScale,
            def.scale.y * scaleMul * igniteScale,
            def.scale.z * scaleMul * igniteScale,
          );
          continue;
        }

        // Curtain / Wall along Between segment
        if ((def.flags & EVfxElementFlags.CurtainLine) !== 0 && isBetween) {
          _mid.copy(_start).add(_end).multiplyScalar(0.5);
          const decalLift = def.role === EVfxRole.GroundDecal ? 0.025 : 0;
          ctrl.object.position.set(
            _mid.x + def.offset.x,
            _mid.y + def.offset.y + decalLift,
            _mid.z + def.offset.z,
          );
          ctrl.object.rotation.set(0, yaw + Math.PI / 2, 0);
          ctrl.object.scale.set(
            Math.max(2.2, segLength) * scaleMul,
            def.scale.y * scaleMul,
            def.scale.z * scaleMul,
          );
          continue;
        }

        // Determine anchor origin vs target (OriginSpiral/OriginRing anchor target-side sparks around origin)
        const atTarget = (def.flags & EVfxElementFlags.AtTarget) !== 0;
        const atOrigin = (def.flags & EVfxElementFlags.AtOrigin) !== 0;
        const originCenteredUsage =
          usage.kind === EVfxUsageKind.OriginSpiral || usage.kind === EVfxUsageKind.OriginRing;
        const anchorPt = atTarget && !atOrigin && !originCenteredUsage ? _end : _start;

        const yLift =
          def.role === EVfxRole.GroundDecal || def.role === EVfxRole.RingWave
            ? (def.flags & EVfxElementFlags.VerticalDisc) !== 0
              ? def.offset.y * scaleMul
              : 0.022 + def.offset.y
            : def.offset.y * scaleMul;

        // Orient cones and directional sprays along caster -> target vector
        const isConeLike =
          def.decalShape === 3 ||
          def.sparkPattern === 3;

        if (isConeLike && isBetween) {
          _dir.copy(_end).sub(_start);
          _dir.y = 0;
          if (_dir.lengthSq() < 1e-4) _dir.set(0, 0, 1);
          else _dir.normalize();
          const coneLen = Math.max(2.0, def.scale.z * scaleMul);
          if (def.role === EVfxRole.GroundDecal) {
            // Offset plane forward by half its length so cone apex rests on caster
            ctrl.object.position.set(
              _start.x + _dir.x * (coneLen * 0.5),
              _start.y + yLift,
              _start.z + _dir.z * (coneLen * 0.5),
            );
            ctrl.object.rotation.set(0, yaw, 0);
          } else {
            ctrl.object.position.set(_start.x, _start.y + yLift, _start.z);
            ctrl.object.rotation.set(0, yaw, 0);
          }
        } else {
          ctrl.object.position.set(
            anchorPt.x + def.offset.x * scaleMul,
            anchorPt.y + yLift,
            anchorPt.z + def.offset.z * scaleMul,
          );
          if ((def.flags & EVfxElementFlags.VerticalDisc) !== 0) {
            ctrl.object.rotation.order = 'YXZ';
            ctrl.object.rotation.set(Math.PI / 2, isBetween ? yaw : 0, 0);
          } else {
            ctrl.object.rotation.set(0, 0, 0);
          }
        }

        // Dynamic expansion for one-shot impact domes/shells and area-scaled barrage impact bursts
        let growFactor = 1.0;
        if (!isLoop && def.role === EVfxRole.Shell) {
          growFactor = 0.42 + Math.sin(Math.min(1, localAge * 1.15) * (Math.PI * 0.5)) * 0.68;
        }
        const areaScale =
          atTarget &&
          usage.kind !== EVfxUsageKind.TargetToTarget &&
          (recipe.id === 'spell.arcane-barrage' || recipe.id === 'spell.arcane-barrage.impact')
            ? Math.max(0.75, usage.areaRadius / 1.8)
            : 1.0;
        ctrl.object.scale.set(
          def.scale.x * scaleMul * growFactor * areaScale,
          def.scale.y * scaleMul * growFactor * (def.role === EVfxRole.GroundDecal ? 1.0 : Math.sqrt(areaScale)),
          def.scale.z * scaleMul * growFactor * areaScale,
        );
      }
    },

    getActiveDrawCount(quality: EVfxQualityTier): number {
      let draws = 0;
      for (const ctrl of controllers) {
        if (ctrl.object.visible && isElementVisibleForQuality(ctrl.def.flags, quality)) {
          draws += 1;
        }
      }
      return draws;
    },

    dispose(): void {
      for (const mat of ownedMaterials) {
        mat.dispose();
      }
      for (const geom of ownedGeometries) {
        geom.dispose();
      }
      root.clear();
    },
  };

  return rig;
}
