import * as THREE from 'three/webgpu';
import {
  EVfxQualityTier,
  type IVfxInstance,
  type IVfxRealizer,
  type IVfxRealizerStats,
  type IVfxUpdateContext,
} from '../contracts/types';
import { getRecipeById, getRecipeBySlug } from '../data/catalog';
import { FOUNDRY_PACK_ID } from '../data/recipes';
import { VfxEffectPool } from './pool';
import { buildEffectRig, type IBuiltEffectRig } from './recipes';

export interface IFoundryRealizerOptions {
  root?: THREE.Group;
  maxPoolPerRecipe?: number;
  onDiagnostic?: (message: string) => void;
}

/**
 * ORC Pack Realizer for `pack: 'orc-foundry'`.
 *
 * Contract:
 *  - Applies resolved instance state (`position`, `target`, `bornAt`, `seed`, `style`);
 *    never computes gameplay anchors, rules, or core budgets.
 *  - Fails silently on unknown effects or invalid state: logs a concise diagnostic and renders nothing.
 *  - Ready for one-line registration via `orc.vfx.registerRealizer(createFoundryRealizer({ root }))`.
 */
export class FoundryRealizer implements IVfxRealizer {
  public readonly packId = FOUNDRY_PACK_ID;
  public readonly root: THREE.Group;

  private readonly pool: VfxEffectPool<IBuiltEffectRig>;
  private readonly active = new Map<number, IBuiltEffectRig>();
  private readonly loggedMissing = new Set<string>();
  private readonly onDiagnostic: ((message: string) => void) | null;
  private diagnosticsCount = 0;
  private lastQuality: EVfxQualityTier = EVfxQualityTier.High;
  private readonly scratchSafeCtx: IVfxUpdateContext = {
    seconds: 0,
    motion: 1,
    quality: EVfxQualityTier.High,
    intensityMultiplier: 1,
    styleOverride: undefined,
    usageOverride: undefined,
  };
  private readonly scratchSphere = new THREE.Sphere();
  private frustumCullingActive = false;

  constructor(options?: IFoundryRealizerOptions) {
    this.root = options?.root ?? new THREE.Group();
    this.root.name = 'orc-vfx-foundry-root';
    this.pool = new VfxEffectPool<IBuiltEffectRig>(options?.maxPoolPerRecipe ?? 8);
    this.onDiagnostic = options?.onDiagnostic ?? null;
  }

  public spawn(instance: IVfxInstance): boolean {
    if (!Number.isFinite(instance.id)) {
      this.logDiagnostic('FoundryRealizer.spawn rejected invalid instance id.');
      return false;
    }

    const recipe = getRecipeById(instance.effect) ?? getRecipeBySlug(instance.slug);
    if (!recipe) {
      this.logDiagnosticOnce(
        instance.effect || instance.slug,
        `FoundryRealizer: unknown effect '${instance.effect}' (slug '${instance.slug}'). Rendering nothing.`,
      );
      return false;
    }

    // Re-spawning an already mounted id recycles cleanly
    if (this.active.has(instance.id)) {
      this.despawn(instance.id);
    }

    const rig = this.pool.acquire(recipe.id, () => buildEffectRig(recipe));
    if (rig.root.parent !== this.root) {
      this.root.add(rig.root);
    }
    rig.boundsCenter.set(instance.position.x, instance.position.y + 1.2, instance.position.z);
    rig.boundsRadius = Math.max(3.4, recipe.footprintRadius * Math.max(0.5, instance.style.scale) * 1.85);
    rig.root.visible = true;
    this.active.set(instance.id, rig);
    return true;
  }

  /**
   * Optional zero-alloc per-rig camera frustum culling for dense multi-VFX showcase grids.
   * Pass `null` to restore visibility on all active rigs.
   */
  public cullToFrustum(frustum: THREE.Frustum | null): void {
    if (!frustum) {
      if (this.frustumCullingActive) {
        this.frustumCullingActive = false;
        for (const rig of this.active.values()) {
          rig.root.visible = true;
        }
      }
      return;
    }

    this.frustumCullingActive = true;
    const sphere = this.scratchSphere;
    for (const rig of this.active.values()) {
      sphere.center.copy(rig.boundsCenter);
      sphere.radius = rig.boundsRadius;
      rig.root.visible = frustum.intersectsSphere(sphere);
    }
  }

  /**
   * Ensures at least one compiled rig for `recipeId` exists in the pool (mounted hidden
   * under `this.root`) and returns its Three.Group so WebGPU hosts can invoke
   * `renderer.compileAsync(group, camera, scene)` ahead of user transitions.
   */
  public prewarmRecipe(recipeId: string): THREE.Group | null {
    const recipe = getRecipeById(recipeId) ?? getRecipeBySlug(recipeId);
    if (!recipe) return null;

    for (const activeRig of this.active.values()) {
      if (activeRig.recipeId === recipe.id) {
        return activeRig.root;
      }
    }

    const rig = this.pool.prewarm(recipe.id, () => buildEffectRig(recipe));
    if (rig.root.parent !== this.root) {
      this.root.add(rig.root);
    }
    rig.root.visible = false;
    return rig.root;
  }

  public isRecipeWarm(recipeId: string): boolean {
    if (this.pool.hasIdle(recipeId)) return true;
    for (const activeRig of this.active.values()) {
      if (activeRig.recipeId === recipeId) return true;
    }
    return false;
  }

  public update(instance: IVfxInstance, context: IVfxUpdateContext): void {
    const rig = this.active.get(instance.id);
    if (!rig) return;
    this.lastQuality = context.quality;
    if (this.frustumCullingActive && !rig.root.visible) {
      return;
    }

    const safeSeconds = Number.isFinite(context.seconds) ? context.seconds : 0;
    const safeMotion = Number.isFinite(context.motion) ? Math.min(1, Math.max(0, context.motion)) : 1;
    const safeIntensity = Number.isFinite(context.intensityMultiplier)
      ? Math.min(4, Math.max(0.05, context.intensityMultiplier))
      : 1;

    const safeCtx = this.scratchSafeCtx;
    safeCtx.seconds = safeSeconds;
    safeCtx.motion = safeMotion;
    safeCtx.quality = context.quality;
    safeCtx.intensityMultiplier = safeIntensity;
    safeCtx.styleOverride = context.styleOverride;
    safeCtx.usageOverride = context.usageOverride;

    rig.applyInstance(instance, safeCtx);
  }

  public despawn(instanceId: number): void {
    const rig = this.active.get(instanceId);
    if (!rig) return;
    this.active.delete(instanceId);
    this.pool.release(rig);
  }

  public cost(effectId: string): number {
    const recipe = getRecipeById(effectId) ?? getRecipeBySlug(effectId);
    return recipe ? recipe.cost : 0;
  }

  public invalidateRecipe(recipeId: string): void {
    for (const [id, rig] of this.active.entries()) {
      if (rig.recipeId === recipeId) {
        this.root.remove(rig.root);
        rig.dispose();
        this.active.delete(id);
      }
    }
    this.pool.disposeRecipe(recipeId);
  }

  public clear(): void {
    for (const rig of this.active.values()) {
      this.pool.release(rig);
    }
    this.active.clear();
  }

  public dispose(): void {
    for (const rig of this.active.values()) {
      this.root.remove(rig.root);
      rig.dispose();
    }
    this.active.clear();
    this.pool.disposeAll();
  }

  public getStats(): IVfxRealizerStats {
    let estimatedDraws = 0;
    let peakRecipeDraws = 0;
    for (const rig of this.active.values()) {
      if (!rig.root.visible) continue;
      estimatedDraws += rig.getActiveDrawCount(this.lastQuality);
      if (rig.recipe.peakDraws > peakRecipeDraws) {
        peakRecipeDraws = rig.recipe.peakDraws;
      }
    }
    return {
      activeInstances: this.active.size,
      pooledInstances: this.pool.getPooledCount(),
      estimatedDraws,
      peakRecipeDraws,
      diagnosticsCount: this.diagnosticsCount,
    };
  }

  private logDiagnostic(message: string): void {
    this.diagnosticsCount += 1;
    if (this.onDiagnostic) {
      this.onDiagnostic(message);
    }
  }

  private logDiagnosticOnce(key: string, message: string): void {
    if (this.loggedMissing.has(key)) return;
    this.loggedMissing.add(key);
    this.logDiagnostic(message);
  }
}

export function createFoundryRealizer(options?: IFoundryRealizerOptions): FoundryRealizer {
  return new FoundryRealizer(options);
}
