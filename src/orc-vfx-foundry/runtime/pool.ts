import * as THREE from 'three/webgpu';
import { buildInstancedBarrageGeometry } from '../nodes/bezier';
import { seededVariationAt } from '../nodes/envelope';

/**
 * Shared module-scope unit geometries reused across all pooled instances.
 * Never allocate BufferGeometry per frame or per particle.
 */
export interface ISharedUnitGeometries {
  quad: THREE.PlaneGeometry;
  decal: THREE.PlaneGeometry;
  sphere: THREE.SphereGeometry;
  hemisphere: THREE.SphereGeometry;
  capsule: THREE.CapsuleGeometry;
  pillar: THREE.CylinderGeometry;
  box: THREE.BoxGeometry;
  crystal: THREE.OctahedronGeometry;
}

let cachedGeometries: ISharedUnitGeometries | null = null;
const sparkGeometryCache = new Map<number, THREE.InstancedBufferGeometry>();
const barrageGeometryCache = new Map<number, THREE.InstancedBufferGeometry>();

export function getSharedUnitGeometries(): ISharedUnitGeometries {
  if (cachedGeometries) {
    return cachedGeometries;
  }

  const quad = new THREE.PlaneGeometry(1, 1, 1, 1);

  const decal = new THREE.PlaneGeometry(1, 1, 1, 1);
  decal.rotateX(-Math.PI / 2);

  const sphere = new THREE.SphereGeometry(0.5, 40, 28);
  const hemisphere = new THREE.SphereGeometry(0.5, 40, 20, 0, Math.PI * 2, 0, Math.PI * 0.5);
  const capsule = new THREE.CapsuleGeometry(0.42, 0.56, 8, 16);

  // Tapered open-ended pillar frustum pivoted at bottom-center (Y in [0, 1])
  const pillar = new THREE.CylinderGeometry(0.18, 0.54, 1.0, 20, 8, true);
  pillar.translate(0, 0.5, 0);

  const box = new THREE.BoxGeometry(1, 1, 1);
  const crystal = new THREE.OctahedronGeometry(0.5, 0);

  cachedGeometries = {
    quad,
    decal,
    sphere,
    hemisphere,
    capsule,
    pillar,
    box,
    crystal,
  };
  return cachedGeometries;
}

/**
 * Returns a shared fixed-capacity InstancedBufferGeometry for 1-draw particle systems.
 * Per-instance attributes (`aSeed`, `aDir`, `aParams`) are generated deterministically
 * once per capacity bucket and reused across all instances.
 */
export function getSharedSparkGeometry(capacity: number): THREE.InstancedBufferGeometry {
  const bucket = Math.min(96, Math.max(16, Math.ceil(capacity / 16) * 16));
  const existing = sparkGeometryCache.get(bucket);
  if (existing) {
    return existing;
  }

  const baseQuad = new THREE.PlaneGeometry(1, 1, 1, 1);
  const inst = new THREE.InstancedBufferGeometry();
  inst.index = baseQuad.index;
  inst.attributes.position = baseQuad.attributes.position;
  inst.attributes.uv = baseQuad.attributes.uv;
  inst.instanceCount = bucket;

  const seeds = new Float32Array(bucket);
  const dirs = new Float32Array(bucket * 3);
  const params = new Float32Array(bucket * 4);

  for (let i = 0; i < bucket; i += 1) {
    const u = (i + 0.5) / bucket;
    const seedVal = seededVariationAt(1337, i + 1, 0, 1);
    const theta = seededVariationAt(4219, i + 1, 0, Math.PI * 2);
    const elevation = seededVariationAt(7919, i + 1, 0.15, 0.95);
    const rHoriz = Math.sqrt(Math.max(0.01, 1 - elevation * elevation));

    seeds[i] = seedVal;
    dirs[i * 3] = Math.cos(theta) * rHoriz;
    dirs[i * 3 + 1] = elevation;
    dirs[i * 3 + 2] = Math.sin(theta) * rHoriz;

    params[i * 4] = u; // index01 for quality culling
    params[i * 4 + 1] = seededVariationAt(2903, i + 1, 0.65, 1.35); // speedMul
    params[i * 4 + 2] = seededVariationAt(5381, i + 1, 0.55, 1.45); // sizeMul
    params[i * 4 + 3] = seededVariationAt(8191, i + 1, 0.0, 1.0); // phaseOffset
  }

  inst.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1));
  inst.setAttribute('aDir', new THREE.InstancedBufferAttribute(dirs, 3));
  inst.setAttribute('aParams', new THREE.InstancedBufferAttribute(params, 4));
  // Explicit generous bounding sphere prevents dynamic shader-displaced particles from being frustum-culled
  inst.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.5, 0), 8.0);

  return saveAndReturnSparkGeometry(bucket, inst);
}

function saveAndReturnSparkGeometry(
  bucket: number,
  inst: THREE.InstancedBufferGeometry,
): THREE.InstancedBufferGeometry {
  sparkGeometryCache.set(bucket, inst);
  return inst;
}

/**
 * Returns a shared fixed-capacity InstancedBufferGeometry for 1-draw GPU cubic Bezier barrages.
 * Supports up to 256 simultaneous curved missiles + tapered trails in one draw call.
 */
export function getSharedBarrageGeometry(capacity: number): THREE.InstancedBufferGeometry {
  const bucket = Math.min(256, Math.max(32, Math.ceil(capacity / 32) * 32));
  const existing = barrageGeometryCache.get(bucket);
  if (existing) {
    return existing;
  }
  const inst = buildInstancedBarrageGeometry(bucket, 7);
  inst.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.5, 0), 20.0);
  barrageGeometryCache.set(bucket, inst);
  return inst;
}

export interface IPoolableRig {
  recipeId: string;
  root: THREE.Group;
  dispose(): void;
}

/**
 * Fixed-capacity pool keyed by recipeId so despawned effects are recycled
 * via uniform writes without recreating materials or compiling new shader pipelines.
 */
export class VfxEffectPool<TRig extends IPoolableRig> {
  private readonly maxPerRecipe: number;
  private readonly idle = new Map<string, TRig[]>();

  constructor(maxPerRecipe: number = 8) {
    this.maxPerRecipe = Math.max(1, maxPerRecipe);
  }

  public hasIdle(recipeId: string): boolean {
    const bucket = this.idle.get(recipeId);
    return bucket !== undefined && bucket.length > 0;
  }

  public prewarm(recipeId: string, factory: () => TRig): TRig {
    const existing = this.idle.get(recipeId);
    if (existing && existing.length > 0) {
      return existing[existing.length - 1];
    }
    const created = factory();
    this.release(created);
    return created;
  }

  public acquire(recipeId: string, factory: () => TRig): TRig {
    const bucket = this.idle.get(recipeId);
    if (bucket && bucket.length > 0) {
      const reused = bucket.pop();
      if (reused) {
        reused.root.visible = true;
        return reused;
      }
    }
    return factory();
  }

  public release(rig: TRig): void {
    rig.root.visible = false;
    let bucket = this.idle.get(rig.recipeId);
    if (!bucket) {
      bucket = [];
      this.idle.set(rig.recipeId, bucket);
    }
    if (bucket.length < this.maxPerRecipe) {
      bucket.push(rig);
    } else {
      rig.dispose();
    }
  }

  public getPooledCount(): number {
    let total = 0;
    for (const bucket of this.idle.values()) {
      total += bucket.length;
    }
    return total;
  }

  public disposeRecipe(recipeId: string): void {
    const bucket = this.idle.get(recipeId);
    if (!bucket) return;
    for (const rig of bucket) {
      rig.dispose();
    }
    this.idle.delete(recipeId);
  }

  public disposeAll(): void {
    for (const bucket of this.idle.values()) {
      for (const rig of bucket) {
        rig.dispose();
      }
    }
    this.idle.clear();
  }
}
