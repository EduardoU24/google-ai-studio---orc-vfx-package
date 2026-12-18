/**
 * APP-ONLY SHOWCASE MODULE — DO NOT IMPORT FROM `src/orc-vfx-foundry/index.ts`.
 *
 * Rigid-Body Impact Fracture Debris & Physical Damped Camera Shake System.
 * - Spawns faceted fractured basalt/obsidian rock shards with ballistic gravity,
 *   3-axis angular spin, ground collision bounce restitution, sliding friction,
 *   and cooling incandescent magma/frost/arcane crack emissive glow via TSL.
 * - Provides a decoupled physical trauma-based 3-axis CameraShakeController.
 */
import * as THREE from 'three/webgpu';
import {
  clamp,
  color,
  float,
  mix,
  normalMap,
  positionLocal,
  smoothstep,
  texture,
  uniform,
  uv,
  vec2,
} from 'three/tsl';
import { seededVariationAt } from '../index';
import { getShowcasePbrPack } from './pbrTextures';

export const MAX_DEBRIS_SHARDS = 96;

export interface IDebrisRigidBody {
  active: boolean;
  px: number;
  py: number;
  pz: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  avx: number;
  avy: number;
  avz: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  age: number;
  lifetime: number;
  bounces: number;
}

export interface IDebrisSimulationState {
  bodies: IDebrisRigidBody[];
  cursor: number;
  activeCount: number;
  heatGlow: number;
}

export function createDebrisSimulationState(maxShards: number = MAX_DEBRIS_SHARDS): IDebrisSimulationState {
  const bodies: IDebrisRigidBody[] = [];
  for (let i = 0; i < maxShards; i += 1) {
    bodies.push({
      active: false,
      px: 0,
      py: -10,
      pz: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      rx: 0,
      ry: 0,
      rz: 0,
      avx: 0,
      avy: 0,
      avz: 0,
      scaleX: 1,
      scaleY: 1,
      scaleZ: 1,
      age: 0,
      lifetime: 2.2,
      bounces: 0,
    });
  }
  return { bodies, cursor: 0, activeCount: 0, heatGlow: 0 };
}

/**
 * Deterministically emits `count` fractured rigid-body stone shards radiating outward
 * and upward from `(ox, oy, oz)`.
 */
export function spawnDebrisBurst(
  state: IDebrisSimulationState,
  ox: number,
  oy: number,
  oz: number,
  seed: number,
  count: number = 32,
  impulseScale: number = 1.0,
): void {
  const n = state.bodies.length;
  const emitCount = Math.min(count, n);
  for (let i = 0; i < emitCount; i += 1) {
    const body = state.bodies[state.cursor];
    state.cursor = (state.cursor + 1) % n;

    const k = seed * 37 + i * 13 + 7;
    const angle = seededVariationAt(k, 1, 0, Math.PI * 2);
    const speedHoriz = seededVariationAt(k, 2, 1.8, 6.2) * impulseScale;
    const speedUp = seededVariationAt(k, 3, 3.2, 7.6) * impulseScale;
    const radialJitter = seededVariationAt(k, 4, 0.06, 0.42);

    body.active = true;
    body.px = ox + Math.cos(angle) * radialJitter;
    body.py = Math.max(0.08, oy + seededVariationAt(k, 5, 0.04, 0.35));
    body.pz = oz + Math.sin(angle) * radialJitter;

    body.vx = Math.cos(angle) * speedHoriz;
    body.vy = speedUp;
    body.vz = Math.sin(angle) * speedHoriz;

    body.rx = seededVariationAt(k, 6, 0, Math.PI * 2);
    body.ry = seededVariationAt(k, 7, 0, Math.PI * 2);
    body.rz = seededVariationAt(k, 8, 0, Math.PI * 2);

    body.avx = seededVariationAt(k, 9, -11.5, 11.5);
    body.avy = seededVariationAt(k, 10, -11.5, 11.5);
    body.avz = seededVariationAt(k, 11, -11.5, 11.5);

    const baseS = seededVariationAt(k, 12, 0.48, 1.48);
    body.scaleX = baseS * seededVariationAt(k, 13, 0.72, 1.38);
    body.scaleY = baseS * seededVariationAt(k, 14, 0.45, 0.96);
    body.scaleZ = baseS * seededVariationAt(k, 15, 0.72, 1.38);

    body.age = 0;
    body.lifetime = seededVariationAt(k, 16, 1.7, 2.8);
    body.bounces = 0;
  }
  state.heatGlow = Math.min(1.5, Math.max(state.heatGlow, 1.15 * impulseScale));
}

/**
 * Pure deterministic ballistic rigid-body physics step:
 * - Gravity `-14.8 m/s^2`
 * - Ground plane collision at `groundY` with restitution `0.42` & sliding friction `0.68`
 * - Angular spin damping on bounce and smooth expiration
 */
export function stepDebrisBodies(
  state: IDebrisSimulationState,
  dtSec: number,
  groundY: number = 0.055,
): number {
  const dt = Math.min(0.05, Math.max(0, dtSec));
  if (dt <= 0) return state.activeCount;

  const gravity = -14.8;
  const restitution = 0.42;
  const bounceFriction = 0.68;
  let activeCount = 0;

  for (let i = 0; i < state.bodies.length; i += 1) {
    const b = state.bodies[i];
    if (!b.active) continue;

    b.age += dt;
    if (b.age >= b.lifetime) {
      b.active = false;
      continue;
    }

    b.vy += gravity * dt;
    b.px += b.vx * dt;
    b.py += b.vy * dt;
    b.pz += b.vz * dt;

    b.rx += b.avx * dt;
    b.ry += b.avy * dt;
    b.rz += b.avz * dt;

    // Ground collision & bounce restitution
    const minY = groundY + b.scaleY * 0.04;
    if (b.py < minY) {
      b.py = minY;
      if (b.vy < -0.55) {
        b.vy = -b.vy * restitution;
        b.vx *= bounceFriction;
        b.vz *= bounceFriction;
        b.avx *= 0.65;
        b.avy *= 0.65;
        b.avz *= 0.65;
        b.bounces += 1;
      } else {
        b.vy = 0;
        b.vx *= Math.pow(0.08, dt);
        b.vz *= Math.pow(0.08, dt);
        b.avx *= Math.pow(0.04, dt);
        b.avy *= Math.pow(0.04, dt);
        b.avz *= Math.pow(0.04, dt);
      }
    }

    activeCount += 1;
  }

  state.activeCount = activeCount;
  state.heatGlow = Math.max(0, state.heatGlow - dt * 0.72);
  return activeCount;
}

/**
 * Physical damped camera shake controller using quadratic trauma scaling
 * and multi-frequency sinusoidal oscillators (zero Math.random jitter).
 */
export class CameraShakeController {
  private trauma = 0;
  private elapsed = 0;
  private offsetX = 0;
  private offsetY = 0;
  private offsetZ = 0;
  private enabled = true;

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.reset();
    }
  }

  public addTrauma(amount: number): void {
    if (!this.enabled) return;
    this.trauma = Math.min(1.0, Math.max(this.trauma, this.trauma + amount * 0.65));
  }

  public reset(): void {
    this.trauma = 0;
    this.offsetX = 0;
    this.offsetY = 0;
    this.offsetZ = 0;
  }

  public getTrauma(): number {
    return this.trauma;
  }

  public step(dtSec: number): { x: number; y: number; z: number } {
    const dt = Math.min(0.05, Math.max(0, dtSec));
    if (!this.enabled || this.trauma <= 0.0005) {
      this.trauma = 0;
      this.offsetX = 0;
      this.offsetY = 0;
      this.offsetZ = 0;
      return { x: 0, y: 0, z: 0 };
    }

    this.elapsed += dt;
    this.trauma = Math.max(0, this.trauma * Math.exp(-3.8 * dt) - dt * 0.25);

    const shake = this.trauma * this.trauma * 0.28;
    const t = this.elapsed;
    this.offsetX = (Math.sin(t * 47.0) * 0.62 + Math.cos(t * 29.0) * 0.38) * shake;
    this.offsetY = (Math.cos(t * 53.0) * 0.65 + Math.sin(t * 31.0) * 0.35) * shake * 0.85;
    this.offsetZ = (Math.sin(t * 41.0 + 1.4) * 0.55 + Math.cos(t * 23.0) * 0.45) * shake * 0.65;

    return { x: this.offsetX, y: this.offsetY, z: this.offsetZ };
  }

  public getOffset(): { x: number; y: number; z: number } {
    return { x: this.offsetX, y: this.offsetY, z: this.offsetZ };
  }
}

/**
 * Generates a sharp, faceted angular basalt shard geometry (beveled fracture faces).
 */
function createFracturedShardGeometry(): THREE.BufferGeometry {
  const geom = new THREE.IcosahedronGeometry(0.11, 1);
  const pos = geom.getAttribute('position');
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const facet =
      1.0 +
      Math.sin(x * 23.1 + y * 17.3) * 0.24 +
      Math.cos(z * 19.7 - x * 13.9) * 0.18;
    pos.setXYZ(i, x * facet * 1.15, y * facet * 0.72, z * facet * 0.95);
  }
  if (geom.index) {
    const nonIndexed = geom.toNonIndexed();
    geom.dispose();
    nonIndexed.computeVertexNormals();
    return nonIndexed;
  }
  geom.computeVertexNormals();
  return geom;
}

export interface IImpactDebrisSystem {
  readonly mesh: THREE.InstancedMesh;
  readonly state: IDebrisSimulationState;
  setEnabled: (enabled: boolean) => void;
  triggerImpact: (x: number, y: number, z: number, colorHex: number, seed: number, strength?: number) => void;
  clear: () => void;
  update: (dtSec: number) => void;
  dispose: () => void;
}

/**
 * Mounts the GPU-instanced rigid-body fracture debris system into `scene`.
 */
export function createImpactDebrisSystem(scene: THREE.Scene): IImpactDebrisSystem {
  const pack = getShowcasePbrPack();
  const state = createDebrisSimulationState(MAX_DEBRIS_SHARDS);

  const uCrackColor = uniform(new THREE.Color(0xff6e1c));
  const uHeatGlow = uniform(0.0);

  const geom = createFracturedShardGeometry();
  const mat = new THREE.MeshPhysicalNodeMaterial();

  const tiledUv = uv().mul(vec2(1.6, 1.6));
  const stoneAlb = texture(pack.stone.albedo, tiledUv);
  const stoneRough = texture(pack.stone.roughness, tiledUv);

  // Darkened charred obsidian/basalt surface with incandescent glowing fracture crevices
  mat.colorNode = stoneAlb.rgb.mul(color(0x525660)).mul(mix(float(0.65), float(1.0), stoneRough.b));
  mat.normalNode = normalMap(texture(pack.stone.normal, tiledUv), vec2(1.8, 1.8));
  mat.roughnessNode = clamp(mix(float(0.42), float(0.88), stoneRough.r), float(0.32), float(0.95));
  mat.metalnessNode = float(0.14);
  mat.clearcoat = 0.28;
  mat.clearcoatRoughness = 0.35;

  // Glowing inner fracture seam highlight based on local vertex crevices + roughness cavity
  const edgeMask = smoothstep(float(0.55), float(0.12), stoneRough.g).mul(
    smoothstep(float(0.02), float(0.12), positionLocal.length()),
  );
  mat.emissiveNode = uCrackColor.mul(edgeMask.mul(uHeatGlow).mul(3.4));

  const mesh = new THREE.InstancedMesh(geom, mat, MAX_DEBRIS_SHARDS);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;

  const dummy = new THREE.Object3D();
  const hideAll = () => {
    dummy.position.set(0, -50, 0);
    dummy.scale.set(0.0001, 0.0001, 0.0001);
    dummy.updateMatrix();
    for (let i = 0; i < MAX_DEBRIS_SHARDS; i += 1) {
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.count = 0;
  };
  hideAll();
  scene.add(mesh);

  let enabled = true;

  return {
    mesh,
    state,
    setEnabled: (nextEnabled: boolean) => {
      enabled = nextEnabled;
      mesh.visible = nextEnabled;
      if (!nextEnabled) {
        hideAll();
      }
    },
    triggerImpact: (x, y, z, colorHex, seed, strength = 1.0) => {
      if (!enabled) return;
      uCrackColor.value.setHex(colorHex);
      spawnDebrisBurst(state, x, y, z, seed, 34, strength);
    },
    clear: () => {
      for (const b of state.bodies) {
        b.active = false;
      }
      state.activeCount = 0;
      state.heatGlow = 0;
      uHeatGlow.value = 0;
      hideAll();
    },
    update: (dtSec: number) => {
      if (!enabled) return;
      const active = stepDebrisBodies(state, dtSec);
      uHeatGlow.value = state.heatGlow;

      if (active === 0) {
        if (mesh.count !== 0) {
          mesh.count = 0;
        }
        return;
      }

      let writeIdx = 0;
      for (let i = 0; i < state.bodies.length; i += 1) {
        const b = state.bodies[i];
        if (!b.active) continue;
        // Smooth shrink-out during last 22% of shard lifetime
        const lifeT = b.age / b.lifetime;
        const shrink = lifeT > 0.78 ? Math.max(0.001, 1 - (lifeT - 0.78) / 0.22) : 1.0;

        dummy.position.set(b.px, b.py, b.pz);
        dummy.rotation.set(b.rx, b.ry, b.rz);
        dummy.scale.set(b.scaleX * shrink, b.scaleY * shrink, b.scaleZ * shrink);
        dummy.updateMatrix();
        mesh.setMatrixAt(writeIdx, dummy.matrix);
        writeIdx += 1;
      }
      mesh.count = writeIdx;
      mesh.instanceMatrix.needsUpdate = true;
    },
    dispose: () => {
      scene.remove(mesh);
      geom.dispose();
      mat.dispose();
    },
  };
}
