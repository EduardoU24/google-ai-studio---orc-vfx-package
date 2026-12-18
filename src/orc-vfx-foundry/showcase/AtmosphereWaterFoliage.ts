/**
 * APP-ONLY SHOWCASE MODULE — DO NOT IMPORT FROM `src/orc-vfx-foundry/index.ts`.
 *
 * Physical Sky Atmosphere (Rayleigh + Mie Scattering, Moon, Star Field, Volumetric Clouds),
 * Crepuscular Volumetric God Rays, 4-Wave Gerstner Courtyard Moat & Creeks (Caustics,
 * Shoreline Foam, Fresnel Reflections, Rain/Impact Ripples), and Wind- & Spell-Reactive
 * Instanced Backlit Foliage Grass — 100% pure WebGPU TSL.
 */
import * as THREE from 'three/webgpu';
import {
  abs,
  clamp,
  color,
  cos,
  dot,
  float,
  fract,
  length,
  max,
  mix,
  normalize,
  positionLocal,
  positionWorld,
  pow,
  sin,
  smoothstep,
  uniform,
  uv,
  vec2,
  vec3,
  cameraPosition,
  normalWorld,
} from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { seededVariationAt } from '../index';
import { EWeatherPreset, getWeatherParameters } from './engineConfig';

export interface IAtmosphereWaterFoliage {
  readonly skyMesh: THREE.Mesh;
  readonly godRaysGroup: THREE.Group;
  readonly waterGroup: THREE.Group;
  readonly grassMesh: THREE.InstancedMesh;
  setWeather: (preset: EWeatherPreset) => void;
  setVolumetricSkyEnabled: (enabled: boolean) => void;
  setWaterEnabled: (enabled: boolean) => void;
  setFoliageEnabled: (enabled: boolean) => void;
  triggerSpellShockwave: (x: number, z: number, strength?: number) => void;
  update: (elapsedSec: number, dtSec: number) => void;
  dispose: () => void;
}

/**
 * Builds a 3-blade crossed tufted grass cluster geometry with vertex Y in [0..0.46]
 * and UV.y = normalized height for quadratic TSL vertex wind bending & backlit tip glow.
 */
function createGrassTuftGeometry(): THREE.BufferGeometry {
  const blades: THREE.BufferGeometry[] = [];
  const bladeConfigs: Array<{ angle: number; lean: number; height: number; width: number; offsetX: number; offsetZ: number }> = [
    { angle: 0.0, lean: 0.07, height: 0.44, width: 0.052, offsetX: 0.0, offsetZ: 0.0 },
    { angle: 2.09, lean: 0.09, height: 0.36, width: 0.048, offsetX: 0.03, offsetZ: -0.02 },
    { angle: 4.18, lean: 0.08, height: 0.39, width: 0.05, offsetX: -0.03, offsetZ: 0.02 },
  ];

  for (const cfg of bladeConfigs) {
    // 3 vertical segments so blades curve organically in the wind
    const segs = 3;
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    const cosA = Math.cos(cfg.angle);
    const sinA = Math.sin(cfg.angle);

    for (let s = 0; s <= segs; s += 1) {
      const t = s / segs;
      const halfW = cfg.width * 0.5 * (1.0 - t * 0.88);
      const y = cfg.height * t;
      const bend = cfg.lean * t * t;

      const lx = -halfW;
      const rx = halfW;

      // Left vertex
      positions.push(
        cfg.offsetX + lx * cosA - bend * sinA,
        y,
        cfg.offsetZ + lx * sinA + bend * cosA,
      );
      normals.push(-sinA, 0.35, cosA);
      uvs.push(0, t);

      // Right vertex
      positions.push(
        cfg.offsetX + rx * cosA - bend * sinA,
        y,
        cfg.offsetZ + rx * sinA + bend * cosA,
      );
      normals.push(-sinA, 0.35, cosA);
      uvs.push(1, t);

      if (s < segs) {
        const base = s * 2;
        indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
      }
    }

    const blade = new THREE.BufferGeometry();
    blade.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    blade.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    blade.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    blade.setIndex(indices);
    const nonIdx = blade.toNonIndexed();
    blade.dispose();
    blades.push(nonIdx);
  }

  const merged = mergeGeometries(blades, false);
  for (const b of blades) b.dispose();
  if (!merged) {
    return new THREE.PlaneGeometry(0.06, 0.4, 1, 3);
  }
  merged.computeVertexNormals();
  return merged;
}

/**
 * Builds a subdivided annular ring mesh for Gerstner wave water framing the stone courtyard.
 */
function createWaterMoatGeometry(innerR: number, outerR: number, thetaSegs: number, radialSegs: number): THREE.BufferGeometry {
  const geom = new THREE.RingGeometry(innerR, outerR, thetaSegs, radialSegs);
  geom.rotateX(-Math.PI / 2);
  // Remap UVs so U = angle [0..1], V = radial factor [0..1] for clean shoreline foam
  const pos = geom.getAttribute('position');
  const uvAttr = geom.getAttribute('uv');
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    const theta = (Math.atan2(z, x) + Math.PI) / (Math.PI * 2);
    const v = Math.min(1, Math.max(0, (r - innerR) / (outerR - innerR)));
    uvAttr.setXY(i, theta, v);
  }
  uvAttr.needsUpdate = true;
  return geom;
}

export function createAtmosphereWaterFoliage(scene: THREE.Scene): IAtmosphereWaterFoliage {
  const ownedGeoms: THREE.BufferGeometry[] = [];
  const ownedMats: THREE.Material[] = [];

  // Shared live uniforms driven by weather & spell impacts
  const uTime = uniform(0.0);
  const uWindStrength = uniform(0.85);
  const uWindDir = uniform(new THREE.Vector2(0.72, 0.69));
  const uCloudCover = uniform(0.42);
  const uGodRayStrength = uniform(1.0);
  const uRainRipples = uniform(0.22);
  const uSnowAccum = uniform(0.0);
  const uShockPos = uniform(new THREE.Vector2(2.6, -0.6));
  const uShockStrength = uniform(0.0);
  const uShockAge = uniform(10.0);

  // =========================================================================
  // 1. PHYSICAL SKY ATMOSPHERE DOME (Rayleigh + Mie + Moon + Stars + Clouds)
  // =========================================================================
  const skyGeom = new THREE.SphereGeometry(62, 48, 28);
  ownedGeoms.push(skyGeom);

  const skyMat = new THREE.MeshBasicNodeMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });

  const viewDir = normalize(positionLocal);
  const elev = clamp(viewDir.y, float(0.0), float(1.0));
  const moonDir = normalize(vec3(-9.0, 17.0, 8.0));
  const moonCos = max(dot(viewDir, moonDir), float(0.0));

  // Rayleigh scattering sky dome gradient (midnight zenith -> atmospheric silver-indigo horizon)
  const zenithCol = color(0x040711);
  const midSkyCol = color(0x0d1b33);
  const horizonCol = color(0x1f3554);
  const rayleigh = mix(
    horizonCol,
    mix(midSkyCol, zenithCol, smoothstep(float(0.16), float(0.74), elev)),
    smoothstep(float(0.0), float(0.32), elev),
  );

  // Mie scattering lunar aureole + crisp silver moon disc
  const mieGlow = pow(moonCos, float(10.0)).mul(0.55).add(pow(moonCos, float(72.0)).mul(0.95));
  const moonDisc = smoothstep(float(0.9968), float(0.9986), moonCos);
  const mieColor = color(0x9fc4f8).mul(mieGlow).add(color(0xf4f8ff).mul(moonDisc).mul(2.4));

  // Procedural multi-scale twinkling star field above horizon
  const starGrid = viewDir.xz.div(max(viewDir.y.add(0.18), float(0.2))).mul(74.0);
  const cell = starGrid.floor();
  const frac = fract(starGrid).sub(0.5);
  const cellHash = fract(sin(dot(cell, vec2(127.1, 311.7))).mul(43758.5453));
  const starDist = length(frac);
  const twinkle = float(0.65).add(sin(uTime.mul(2.8).add(cellHash.mul(40.0))).mul(0.35));
  const starDot = smoothstep(float(0.16), float(0.02), starDist)
    .mul(smoothstep(float(0.955), float(0.995), cellHash))
    .mul(smoothstep(float(0.06), float(0.28), elev))
    .mul(twinkle);

  // Volumetric drifting multi-octave cloud deck with silver moonlit rim scattering
  const cloudUv = viewDir.xz.div(max(elev.add(0.16), float(0.22))).mul(0.75);
  const drift1 = cloudUv.add(uWindDir.mul(uTime.mul(0.018).mul(uWindStrength)));
  const drift2 = cloudUv.mul(2.15).sub(uWindDir.mul(uTime.mul(0.029).mul(uWindStrength)));
  const c1 = sin(drift1.x.mul(2.4).add(cos(drift1.y.mul(2.1)))).mul(0.5).add(0.5);
  const c2 = cos(drift2.x.mul(3.1).sub(sin(drift2.y.mul(2.7)))).mul(0.5).add(0.5);
  const c3 = sin(drift1.x.mul(5.8).add(drift2.y.mul(4.9))).mul(0.5).add(0.5);
  const cloudNoise = c1.mul(0.52).add(c2.mul(0.32)).add(c3.mul(0.16));

  const cloudThresh = mix(float(0.72), float(0.34), uCloudCover);
  const cloudMask = smoothstep(cloudThresh, cloudThresh.add(0.24), cloudNoise)
    .mul(smoothstep(float(0.03), float(0.26), elev));

  const cloudDark = vec3(0.043, 0.071, 0.125);
  const cloudLit = vec3(0.322, 0.451, 0.643).add(vec3(0.737, 0.847, 1.0).mul(pow(moonCos, float(6.0)).mul(0.9)));
  const cloudEdgeLit = smoothstep(cloudThresh.add(0.24), cloudThresh, cloudNoise).mul(0.65).add(0.35);
  const cloudCol = mix(cloudDark, cloudLit, cloudEdgeLit.mul(float(0.45).add(pow(moonCos, float(4.0)).mul(0.55))));

  const skyWithStars = rayleigh.add(mieColor).add(vec3(0.859, 0.918, 1.0).mul(starDot).mul(float(1.0).sub(cloudMask)));
  skyMat.colorNode = mix(skyWithStars, cloudCol, cloudMask.mul(0.84));
  ownedMats.push(skyMat);

  const skyMesh = new THREE.Mesh(skyGeom, skyMat);
  skyMesh.frustumCulled = false;
  skyMesh.renderOrder = -10;
  scene.add(skyMesh);

  // =========================================================================
  // 2. VOLUMETRIC CREPUSCULAR GOD RAYS / MOONLIGHT SHAFTS
  // =========================================================================
  const godRaysGroup = new THREE.Group();
  const shaftGeom = new THREE.CylinderGeometry(0.65, 2.5, 16.5, 18, 1, true);
  ownedGeoms.push(shaftGeom);

  const shaftMat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
  });

  const sUv = uv();
  const verticalFade = smoothstep(float(0.0), float(0.28), sUv.y).mul(smoothstep(float(1.0), float(0.55), sUv.y));
  const vDir = normalize(cameraPosition.sub(positionWorld));
  const softEdge = pow(abs(dot(normalize(normalWorld), vDir)), float(1.75));
  const dustStreak = sin(sUv.x.mul(18.84).add(uTime.mul(0.35))).mul(0.25).add(0.75)
    .mul(sin(sUv.y.mul(9.0).sub(uTime.mul(0.45))).mul(0.2).add(0.8));

  shaftMat.colorNode = color(0x88b4f0).mul(1.15);
  shaftMat.opacityNode = verticalFade.mul(softEdge).mul(dustStreak).mul(0.072).mul(uGodRayStrength);
  ownedMats.push(shaftMat);

  const shaftPositions: Array<[number, number, number, number]> = [
    [-4.8, 6.2, 3.6, 1.05],
    [-1.4, 6.8, -2.2, 0.92],
    [3.8, 6.4, 1.8, 1.0],
  ];
  for (const [sx, sy, sz, sc] of shaftPositions) {
    const shaft = new THREE.Mesh(shaftGeom, shaftMat);
    shaft.position.set(sx, sy, sz);
    // Align descending from moon (-9, 17, 8)
    shaft.rotation.set(0.34, 0.18, -0.44);
    shaft.scale.set(sc, 1.0, sc);
    shaft.renderOrder = 2;
    godRaysGroup.add(shaft);
  }
  scene.add(godRaysGroup);

  // =========================================================================
  // 3. 4-WAVE GERSTNER COURTYARD WATER MOAT & CREEKS (Caustics + Foam + Ripples)
  // =========================================================================
  const waterGroup = new THREE.Group();
  const waterMat = new THREE.MeshPhysicalNodeMaterial({
    transparent: true,
    roughness: 0.08,
    metalness: 0.12,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
  });

  // 4-Wave Gerstner vertex displacement in world XZ
  const wPos = positionWorld;
  const tW = uTime.mul(float(1.15).add(uWindStrength.mul(0.35)));
  const pXZ = vec2(wPos.x, wPos.z);

  const phase1 = dot(pXZ, vec2(1.45, 0.82)).add(tW.mul(1.65));
  const phase2 = dot(pXZ, vec2(-1.12, 1.58)).add(tW.mul(2.1));
  const phase3 = dot(pXZ, vec2(2.35, -1.75)).add(tW.mul(2.85));
  const phase4 = dot(pXZ, vec2(-0.65, -2.9)).add(tW.mul(3.4));

  const ampScale = float(0.022).mul(float(0.75).add(uWindStrength.mul(0.32)));
  const waveY = sin(phase1).mul(0.45)
    .add(sin(phase2).mul(0.3))
    .add(sin(phase3).mul(0.16))
    .add(sin(phase4).mul(0.09))
    .mul(ampScale);
  const waveX = cos(phase1).mul(0.28).sub(cos(phase2).mul(0.18)).mul(ampScale);
  const waveZ = cos(phase2).mul(0.26).add(cos(phase3).mul(0.14)).mul(ampScale);

  waterMat.positionNode = positionLocal.add(vec3(waveX, waveY, waveZ));

  // Fragment: Dual-layer animated caustics + concentric rain & impact ripples + depth absorption + shoreline foam
  const flowUv1 = pXZ.mul(0.62).add(uWindDir.mul(uTime.mul(0.18)));
  const flowUv2 = pXZ.mul(0.95).sub(vec2(uWindDir.y, uWindDir.x.negate()).mul(uTime.mul(0.24)));

  const caust1 = abs(sin(flowUv1.x.mul(3.8).add(cos(flowUv1.y.mul(3.2).add(uTime.mul(1.4))))));
  const caust2 = abs(cos(flowUv2.x.mul(4.5).sub(sin(flowUv2.y.mul(4.1).sub(uTime.mul(1.7))))));
  const caustics = pow(clamp(float(1.0).sub(caust1.mul(caust2)), float(0.0), float(1.0)), float(4.2));

  // Raindrop micro-ripples on water surface
  const rainGrid = pXZ.mul(2.4);
  const rCell = rainGrid.floor();
  const rLocal = fract(rainGrid).sub(0.5);
  const rSeed = fract(sin(dot(rCell, vec2(41.7, 289.1))).mul(9317.3));
  const rCycle = fract(uTime.mul(1.45).add(rSeed));
  const rRing = abs(length(rLocal).sub(rCycle.mul(0.48)));
  const rainRings = smoothstep(float(0.055), float(0.0), rRing)
    .mul(float(1.0).sub(rCycle))
    .mul(uRainRipples);

  // Expanding concentric shockwave ripple from spell impact
  const distShock = length(pXZ.sub(uShockPos));
  const shockFront = uShockAge.mul(4.4);
  const shockBand = smoothstep(float(0.85), float(0.0), abs(distShock.sub(shockFront)))
    .mul(sin(distShock.mul(6.5).sub(uTime.mul(12.0))).mul(0.5).add(0.5))
    .mul(uShockStrength);

  // Depth-based color absorption (shallow turquoise along edges -> deep midnight indigo in center)
  const wUv = uv();
  const edgeProximity = max(
    smoothstep(float(0.24), float(0.0), wUv.y),
    smoothstep(float(0.76), float(1.0), wUv.y),
  );
  const shallowCol = color(0x1e5c6b);
  const deepCol = color(0x071928);
  const waterBase = mix(deepCol, shallowCol, edgeProximity);

  // Fresnel sky/moon reflection
  const viewVecW = normalize(cameraPosition.sub(positionWorld));
  const fresnel = pow(float(1.0).sub(max(dot(vec3(0.0, 1.0, 0.0), viewVecW), float(0.0))), float(3.8));
  const skyReflect = mix(color(0x162b46), color(0x88b8f0), fresnel);

  // Animated shoreline foam + wave crest foam
  const foamNoise = sin(pXZ.x.mul(5.2).add(uTime.mul(1.8))).mul(cos(pXZ.y.mul(4.8).sub(uTime.mul(1.4)))).mul(0.5).add(0.5);
  const shoreFoam = smoothstep(float(0.52), float(0.94), edgeProximity.add(foamNoise.mul(0.28)).add(waveY.mul(6.0)));

  const finalWaterRgb = mix(waterBase, skyReflect, fresnel.mul(0.72))
    .add(color(0x52d4e8).mul(caustics).mul(0.34))
    .add(color(0xc8e4ff).mul(shoreFoam).mul(0.58))
    .add(color(0xb2dcff).mul(rainRings.add(shockBand)).mul(0.65));

  waterMat.colorNode = finalWaterRgb;
  waterMat.emissiveNode = color(0x3ba8c9).mul(caustics.mul(0.18)).add(color(0x9fd8ff).mul(shockBand.mul(0.45)));
  waterMat.roughnessNode = clamp(float(0.06).add(shoreFoam.mul(0.45)), float(0.05), float(0.58));
  waterMat.opacityNode = clamp(mix(float(0.86), float(0.98), edgeProximity.add(shoreFoam)), float(0.78), float(0.98));
  ownedMats.push(waterMat);

  // Sunken Gerstner water moat framing the stone hex courtyard
  const moatGeom = createWaterMoatGeometry(6.55, 8.25, 96, 12);
  ownedGeoms.push(moatGeom);
  const moatMesh = new THREE.Mesh(moatGeom, waterMat);
  moatMesh.position.y = -0.105;
  moatMesh.receiveShadow = true;
  waterGroup.add(moatMesh);

  // Flanking animated Gerstner forest creeks
  const creekGeomL = new THREE.PlaneGeometry(3.2, 16, 18, 44);
  const creekGeomR = new THREE.PlaneGeometry(2.6, 14, 16, 40);
  ownedGeoms.push(creekGeomL, creekGeomR);

  const creekL = new THREE.Mesh(creekGeomL, waterMat);
  creekL.rotation.x = -Math.PI / 2;
  creekL.rotation.z = -0.58;
  creekL.position.set(-10.6, -0.095, -6.2);
  creekL.receiveShadow = true;
  waterGroup.add(creekL);

  const creekR = new THREE.Mesh(creekGeomR, waterMat);
  creekR.rotation.x = -Math.PI / 2;
  creekR.rotation.z = 0.62;
  creekR.position.set(11.2, -0.095, -5.8);
  creekR.receiveShadow = true;
  waterGroup.add(creekR);

  scene.add(waterGroup);

  // =========================================================================
  // 4. INSTANCED WIND- & SPELL-REACTIVE BACKLIT FOLIAGE GRASS (720 tufts = 2,160 blades)
  // =========================================================================
  const grassGeom = createGrassTuftGeometry();
  ownedGeoms.push(grassGeom);

  const grassMat = new THREE.MeshStandardNodeMaterial({
    side: THREE.DoubleSide,
  });

  const gUv = uv();
  const bladeH = gUv.y;
  const bendWeight = bladeH.mul(bladeH);

  // World-space traveling wind wave + flutter gusts
  const windPhase = dot(vec2(positionWorld.x, positionWorld.z), uWindDir).mul(0.85).sub(uTime.mul(2.4).mul(uWindStrength));
  const gust = sin(windPhase).mul(0.55).add(sin(windPhase.mul(2.3).add(1.1)).mul(0.28)).add(0.25);
  const windDisp = uWindDir.mul(gust.mul(uWindStrength).mul(0.14).mul(bendWeight));

  // Spell-impact shockwave radial grass bend interaction
  const gXZ = vec2(positionWorld.x, positionWorld.z);
  const fromShock = gXZ.sub(uShockPos);
  const distG = length(fromShock).add(0.01);
  const blastMaskG = float(1.0).sub(smoothstep(float(0.8), float(9.2), distG));
  const blastPush = fromShock.div(distG).mul(blastMaskG.mul(uShockStrength).mul(0.45).mul(bendWeight));

  const totalDispXZ = windDisp.add(blastPush);
  const droopY = length(totalDispXZ).mul(-0.32);
  grassMat.positionNode = positionLocal.add(vec3(totalDispXZ.x, droopY, totalDispXZ.y));

  // Root-to-tip organic moss/emerald color + snow frost dusting + two-sided moonlit translucency
  const rootCol = color(0x1a2c18);
  const tipCol = color(0x527d42);
  const snowTip = color(0xcadcf0);
  const baseGrass = mix(rootCol, tipCol, smoothstep(float(0.05), float(0.95), bladeH));
  grassMat.colorNode = mix(baseGrass, snowTip, uSnowAccum.mul(smoothstep(float(0.35), float(0.95), bladeH)).mul(0.75));
  grassMat.roughnessNode = mix(float(0.78), float(0.48), bladeH);
  grassMat.metalnessNode = float(0.02);

  // Two-sided leaf subsurface backlighting when looking toward the moon
  const grassViewDir = normalize(cameraPosition.sub(positionWorld));
  const backLight = pow(max(dot(grassViewDir.negate(), moonDir), float(0.0)), float(3.0));
  grassMat.emissiveNode = color(0x4c8a48).mul(bladeH.mul(0.18).add(backLight.mul(bladeH).mul(0.38)));
  ownedMats.push(grassMat);

  const grassCount = 720;
  const grassMesh = new THREE.InstancedMesh(grassGeom, grassMat, grassCount);
  grassMesh.receiveShadow = true;

  const dummy = new THREE.Object3D();
  const buildingPads: Array<[number, number, number]> = [
    [-2.4, -8.3, 2.7], // North cottage
    [9.2, -1.6, 2.7],  // East cottage
    [5.4, 4.9, 1.85],  // Market stall
  ];

  let placed = 0;
  for (let attempt = 0; attempt < grassCount * 4 && placed < grassCount; attempt += 1) {
    const ang = seededVariationAt(3101, attempt + 1, 0, Math.PI * 2);
    // Cluster 35% right along the inner stone edge (6.15..6.52), 65% along outer mossy bank (8.3..12.2)
    const isInner = attempt % 3 === 0;
    const rad = isInner
      ? seededVariationAt(3203, attempt + 1, 6.12, 6.52)
      : seededVariationAt(3307, attempt + 1, 8.32, 12.1);

    const gx = Math.cos(ang) * rad;
    const gz = Math.sin(ang) * rad;

    let blocked = false;
    for (const [bx, bz, br] of buildingPads) {
      if ((gx - bx) * (gx - bx) + (gz - bz) * (gz - bz) < br * br) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;

    const s = seededVariationAt(3413, attempt + 1, 0.72, 1.48);
    dummy.position.set(gx, isInner ? -0.11 : -0.145, gz);
    dummy.rotation.set(0, seededVariationAt(3517, attempt + 1, 0, Math.PI * 2), 0);
    dummy.scale.set(s, s * seededVariationAt(3619, attempt + 1, 0.8, 1.35), s);
    dummy.updateMatrix();
    grassMesh.setMatrixAt(placed, dummy.matrix);
    placed += 1;
  }
  grassMesh.count = placed;
  grassMesh.instanceMatrix.needsUpdate = true;
  grassMesh.computeBoundingSphere();
  grassMesh.matrixAutoUpdate = false;
  scene.add(grassMesh);

  let shockStrengthVal = 0;
  let shockAgeVal = 10;

  const setWeather = (preset: EWeatherPreset): void => {
    const wp = getWeatherParameters(preset);
    uWindStrength.value = wp.windStrength;
    uWindDir.value.set(wp.windDirX, wp.windDirZ);
    uCloudCover.value = wp.cloudCover;
    uGodRayStrength.value = wp.godRayStrength;
    uRainRipples.value = wp.rainRippleStrength;
    uSnowAccum.value = wp.snowAccumulation;
  };
  setWeather(EWeatherPreset.ClearNight);

  return {
    skyMesh,
    godRaysGroup,
    waterGroup,
    grassMesh,
    setWeather,
    setVolumetricSkyEnabled: (enabled: boolean) => {
      skyMesh.visible = enabled;
      godRaysGroup.visible = enabled;
    },
    setWaterEnabled: (enabled: boolean) => {
      waterGroup.visible = enabled;
    },
    setFoliageEnabled: (enabled: boolean) => {
      grassMesh.visible = enabled;
    },
    triggerSpellShockwave: (x: number, z: number, strength = 1.0) => {
      uShockPos.value.set(x, z);
      shockStrengthVal = Math.max(shockStrengthVal, Math.min(1.6, strength));
      shockAgeVal = 0;
      uShockStrength.value = shockStrengthVal;
      uShockAge.value = 0;
    },
    update: (elapsedSec: number, dtSec: number) => {
      uTime.value = elapsedSec;
      if (shockStrengthVal > 0.001) {
        shockAgeVal += dtSec;
        shockStrengthVal = Math.max(0, shockStrengthVal * Math.exp(-1.9 * dtSec) - dtSec * 0.12);
        uShockAge.value = shockAgeVal;
        uShockStrength.value = shockStrengthVal;
      }
    },
    dispose: () => {
      scene.remove(skyMesh);
      scene.remove(godRaysGroup);
      scene.remove(waterGroup);
      scene.remove(grassMesh);
      for (const g of ownedGeoms) g.dispose();
      for (const m of ownedMats) m.dispose();
    },
  };
}
