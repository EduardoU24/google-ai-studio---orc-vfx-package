import {
  EVfxAnchorKind,
  EVfxInstanceFlags,
  EVfxQualityTier,
  EVfxRecipeCategory,
  EVfxRole,
  EVfxStealPolicy,
  EVfxUsageKind,
  cloneStyle,
  cloneUsage,
  createDefaultStyle,
  type IVfxBudgetConfig,
  type IVfxBudgetSnapshot,
  type IVfxInstance,
  type IVfxRealizer,
  type IVfxRealizerStats,
  type IVfxSpawnOptions,
  type IVfxStyle,
  type IVfxUpdateContext,
  type IVfxUsageConfig,
  type IVfxVec3,
} from '../contracts/types';
import { getRecipeById, getRecipeBySlug, getSequenceForRecipe } from '../data/catalog';
import { FOUNDRY_PACK_ID, FOUNDRY_RECIPES } from '../data/recipes';
import { evaluateUsageEndpointsAt } from '../nodes/bezier';
import { seededVariationAt } from '../nodes/envelope';
import { VfxBudgetManager } from './budget';

export interface IFoundryDriverOptions {
  realizer: IVfxRealizer;
  budget?: IVfxBudgetConfig;
}

export interface IFoundryTickOptions {
  seconds: number;
  motion: number;
  quality: EVfxQualityTier;
  intensityMultiplier: number;
  styleOverride?: IVfxStyle;
  usageOverride?: IVfxUsageConfig;
  keepExpiredForScrub?: boolean;
}

export interface IFoundryDriverState {
  activeInstances: number;
  budget: IVfxBudgetSnapshot;
  realizer: IVfxRealizerStats;
}

/**
 * Renderer-agnostic VFX runtime driver.
 * Coordinates deterministic instance creation, budget/stealing, projectile->impact sequence
 * scheduling, and pure seekable ticks from an injected `seconds` clock.
 */
export class FoundryDriver {
  private readonly realizer: IVfxRealizer;
  private readonly budget: VfxBudgetManager;
  private readonly instances = new Map<number, IVfxInstance>();
  private readonly scratchTickCtx: IVfxUpdateContext = {
    seconds: 0,
    motion: 1,
    quality: EVfxQualityTier.High,
    intensityMultiplier: 1,
    styleOverride: undefined,
    usageOverride: undefined,
  };
  private readonly scratchExpiredIds: number[] = [];
  private nextInstanceId = 1;

  constructor(options: IFoundryDriverOptions) {
    this.realizer = options.realizer;
    this.budget = new VfxBudgetManager(
      options.budget ?? { ceiling: 180, stealPolicy: EVfxStealPolicy.Oldest },
    );
  }

  public setBudgetConfig(config: IVfxBudgetConfig): void {
    this.budget.setConfig(config);
  }

  public getBudgetSnapshot(): IVfxBudgetSnapshot {
    return this.budget.getSnapshot();
  }

  public getActiveInstances(): IVfxInstance[] {
    return Array.from(this.instances.values());
  }

  /**
   * Spawns a single recipe instance (or fails silently if unknown or rejected by budget).
   */
  public spawnRecipe(options: IVfxSpawnOptions): IVfxInstance | null {
    const recipe =
      (options.recipeId ? getRecipeById(options.recipeId) : undefined) ??
      (options.slug ? getRecipeBySlug(options.slug) : undefined);
    if (!recipe) {
      return null;
    }

    const bornAt = options.bornAt ?? 0;
    const seed = options.seed ?? 101;
    const style = options.style ? cloneStyle(options.style) : createDefaultStyle();
    const pos: IVfxVec3 = options.position ?? { x: 0, y: 0, z: 0 };
    const tgt: IVfxVec3 = options.target ?? { x: pos.x, y: pos.y, z: pos.z + 3 };

    const isLoop = options.loopOverride !== undefined ? options.loopOverride : recipe.durationMs === 0;
    const durationSec = recipe.durationMs > 0 ? recipe.durationMs / 1000 : 2.6;

    const id = this.nextInstanceId;
    this.nextInstanceId += 1;

    const alloc = this.budget.tryAllocate(
      {
        id,
        slug: recipe.slug,
        cost: recipe.cost,
        priority: recipe.priority,
        bornAt,
        scale: style.scale,
        position: pos,
      },
      bornAt,
      recipe.cooldownMs,
      options.cameraPosition,
    );

    if (!alloc.allowed) {
      return null;
    }

    for (const stolenId of alloc.stolenIds) {
      this.despawn(stolenId);
    }

    const instance: IVfxInstance = {
      id,
      slug: recipe.slug,
      pack: FOUNDRY_PACK_ID,
      effect: recipe.id,
      anchor: recipe.anchor,
      position: { ...pos },
      target: { ...tgt },
      bornAt,
      durationSec,
      seed,
      cost: recipe.cost,
      priority: recipe.priority,
      style,
      usage: options.usage ? cloneUsage(options.usage) : undefined,
      flags: EVfxInstanceFlags.Active | (isLoop ? EVfxInstanceFlags.Looping : EVfxInstanceFlags.None),
    };

    const mounted = this.realizer.spawn(instance);
    if (!mounted) {
      this.budget.release(id);
      return null;
    }

    this.instances.set(id, instance);
    return instance;
  }

  /**
   * Spawns a recipe and, if it leads a projectile -> impact sequence, deterministically
   * schedules the impact recipe at `bornAt + delaySec / speed` so scrubbing and real-time match.
   */
  public castWithSequence(options: IVfxSpawnOptions): IVfxInstance[] {
    const recipe =
      (options.recipeId ? getRecipeById(options.recipeId) : undefined) ??
      (options.slug ? getRecipeBySlug(options.slug) : undefined);
    if (!recipe) {
      return [];
    }

    const seq = getSequenceForRecipe(recipe.id);
    if (!seq) {
      const single = this.spawnRecipe(options);
      return single ? [single] : [];
    }

    const baseBorn = options.bornAt ?? 0;
    const baseSeed = options.seed ?? 101;
    const speed = Math.max(0.05, options.style?.speed ?? 1);
    const created: IVfxInstance[] = [];

    for (let i = 0; i < seq.steps.length; i += 1) {
      const step = seq.steps[i];
      const stepBorn = baseBorn + step.delayMs / 1000 / speed;
      const originCentered =
        options.usage !== undefined &&
        (options.usage.kind === EVfxUsageKind.OriginSpiral ||
          options.usage.kind === EVfxUsageKind.OriginRing);
      const stepPos =
        step.anchorOverride === EVfxAnchorKind.Cell && !originCentered && options.target
          ? options.target
          : options.position;
      const spawned = this.spawnRecipe({
        recipeId: step.recipeId,
        position: stepPos,
        target: options.target,
        bornAt: stepBorn,
        seed: baseSeed + i * 37,
        style: options.style,
        usage: options.usage,
        loopOverride: false,
        cameraPosition: options.cameraPosition,
      });
      if (spawned) {
        created.push(spawned);
      }
    }

    return created;
  }

  /**
   * Casts any spell using a spatial Usage pattern (`TargetToTarget`, `AreaScatter`,
   * `OriginSpiral`, `TargetSpiral`, `OriginRing`, `TargetRing`):
   *  - Recipes with GPU `EVfxRole.BezierBarrage` layers execute all 6 usages natively on the GPU.
   *  - Standard single-cast spells expand deterministically into seeded floor scatters,
   *    spirals, or perimeter rings via `evaluateUsageEndpointsAt`.
   */
  public castWithUsage(options: IVfxSpawnOptions): IVfxInstance[] {
    const recipe =
      (options.recipeId ? getRecipeById(options.recipeId) : undefined) ??
      (options.slug ? getRecipeBySlug(options.slug) : undefined);
    if (!recipe) {
      return [];
    }

    const usage = options.usage;
    const hasGpuBarrage = recipe.elements.some((el) => el.role === EVfxRole.BezierBarrage);

    if (
      !usage ||
      usage.kind === EVfxUsageKind.TargetToTarget ||
      recipe.category === EVfxRecipeCategory.Prop
    ) {
      return this.castWithSequence(options);
    }

    if (hasGpuBarrage) {
      const origin = options.position ?? { x: 0, y: 0, z: 0 };
      const target = options.target ?? { x: origin.x, y: origin.y, z: origin.z + 3 };
      const baseBorn = options.bornAt ?? 0;
      const baseSeed = options.seed ?? 101;
      const speed = Math.max(0.05, options.style?.speed ?? 1);
      const created: IVfxInstance[] = [];

      const main = this.spawnRecipe(options);
      if (main) created.push(main);

      if (recipe.impactRecipeId) {
        const seq = getSequenceForRecipe(recipe.id);
        const impactDelayMs =
          seq && seq.steps.length > 1 ? seq.steps[seq.steps.length - 1].delayMs : 820;
        const impactCount = 4;
        const impactStyle = options.style
          ? { ...options.style, scale: options.style.scale * 0.62 }
          : { ...createDefaultStyle(), scale: 0.62 };
        for (let i = 0; i < impactCount; i += 1) {
          const sample = evaluateUsageEndpointsAt(origin, target, usage, i, impactCount, baseSeed + 19);
          const impactBorn =
            baseBorn + (impactDelayMs / 1000 + sample.delayFrac * 0.42) / speed;
          const imp = this.spawnRecipe({
            recipeId: recipe.impactRecipeId,
            position: sample.target,
            target: sample.target,
            bornAt: impactBorn,
            seed: baseSeed + 97 + i * 43,
            style: impactStyle,
            usage,
            loopOverride: false,
            cameraPosition: options.cameraPosition,
          });
          if (imp) created.push(imp);
        }
      }
      return created;
    }

    const origin = options.position ?? { x: 0, y: 0, z: 0 };
    const target = options.target ?? { x: origin.x, y: origin.y, z: origin.z + 3 };
    const baseBorn = options.bornAt ?? 0;
    const baseSeed = options.seed ?? 101;
    const speed = Math.max(0.05, options.style?.speed ?? 1);
    const sampleCount = Math.max(2, Math.min(12, Math.round(usage.scatterCount || 5)));
    const minStepSec = Math.max(0.09, (recipe.cooldownMs + 10) / 1000);
    const created: IVfxInstance[] = [];

    for (let i = 0; i < sampleCount; i += 1) {
      const sample = evaluateUsageEndpointsAt(origin, target, usage, i, sampleCount, baseSeed);
      const staggerSec = Math.max(i * minStepSec, (sample.delayFrac * 0.95) / speed);
      const isBetween = recipe.anchor === EVfxAnchorKind.Between;
      const spawned = this.castWithSequence({
        ...options,
        position: isBetween ? sample.position : sample.target,
        target: sample.target,
        bornAt: baseBorn + staggerSec,
        seed: baseSeed + i * 71,
        usage,
      });
      created.push(...spawned);
    }

    return created;
  }

  /**
   * Deterministic seeded burst across a list of candidate hex coordinates (for Budget Stress testing).
   */
  public castBurst(
    recipeId: string,
    count: number,
    cells: readonly IVfxVec3[],
    bornAt: number,
    seed: number,
    style?: IVfxStyle,
    cameraPosition?: IVfxVec3,
  ): IVfxInstance[] {
    if (cells.length === 0 || count <= 0) return [];
    const created: IVfxInstance[] = [];
    const recipe = getRecipeById(recipeId);
    const stepCooldownSec = recipe && recipe.cooldownMs > 0 ? (recipe.cooldownMs + 5) / 1000 : 0.04;

    for (let i = 0; i < count; i += 1) {
      const idx = Math.floor(seededVariationAt(seed, i * 11 + 3, 0, cells.length - 0.001));
      const pos = cells[idx];
      const targetIdx = (idx + 5) % cells.length;
      const target = cells[targetIdx];
      const inst = this.spawnRecipe({
        recipeId,
        position: pos,
        target,
        bornAt: bornAt + i * stepCooldownSec,
        seed: seed + i * 53,
        style,
        cameraPosition,
      });
      if (inst) {
        created.push(inst);
      }
    }
    return created;
  }

  /**
   * Spawns all 10 procedural ambient props cleanly on supplied anchor cells.
   */
  public spawnPropsRow(
    cells: readonly IVfxVec3[],
    bornAt: number,
    seed: number,
    style?: IVfxStyle,
  ): IVfxInstance[] {
    const props = FOUNDRY_RECIPES.filter((r) => r.category === EVfxRecipeCategory.Prop);
    const created: IVfxInstance[] = [];
    for (let i = 0; i < props.length && i < cells.length; i += 1) {
      const prop = props[i];
      const inst = this.spawnRecipe({
        recipeId: prop.id,
        position: cells[i],
        target: { x: cells[i].x, y: cells[i].y, z: cells[i].z + 1.5 },
        bornAt,
        seed: seed + i * 29,
        style,
        loopOverride: true,
      });
      if (inst) {
        created.push(inst);
      }
    }
    return created;
  }

  /**
   * Spawns an explicit list of gallery slots simultaneously with continuous looping so every
   * VFX in the catalog can run live side-by-side.
   */
  public spawnAllRecipes(
    slots: ReadonlyArray<{
      recipeId: string;
      position: IVfxVec3;
      target: IVfxVec3;
      phaseOffsetSec: number;
    }>,
    nowSeconds: number,
    seed: number,
    style?: IVfxStyle,
  ): IVfxInstance[] {
    const created: IVfxInstance[] = [];
    for (let i = 0; i < slots.length; i += 1) {
      const slot = slots[i];
      const inst = this.spawnRecipe({
        recipeId: slot.recipeId,
        position: slot.position,
        target: slot.target,
        bornAt: nowSeconds - slot.phaseOffsetSec,
        seed: seed + i * 31,
        style,
        loopOverride: true,
      });
      if (inst) {
        created.push(inst);
      }
    }
    return created;
  }

  /**
   * Advances or scrubs all active instances strictly from the injected `options.seconds`.
   * Pure and seekable: calling `tick` at any timestamp evaluates the exact deterministic frame.
   */
  public tick(options: IFoundryTickOptions): void {
    const ctx = this.scratchTickCtx;
    ctx.seconds = options.seconds;
    ctx.motion = options.motion;
    ctx.quality = options.quality;
    ctx.intensityMultiplier = options.intensityMultiplier;
    ctx.styleOverride = options.styleOverride;
    ctx.usageOverride = options.usageOverride;

    const expiredIds = this.scratchExpiredIds;
    expiredIds.length = 0;

    for (const inst of this.instances.values()) {
      const isLoop = (inst.flags & EVfxInstanceFlags.Looping) !== 0;
      const speed = Math.max(0.05, (options.styleOverride ?? inst.style).speed);
      const elapsed = (options.seconds - inst.bornAt) * speed;

      if (!isLoop && !options.keepExpiredForScrub && elapsed > inst.durationSec + 0.08) {
        expiredIds.push(inst.id);
        continue;
      }

      this.realizer.update(inst, ctx);
    }

    for (let i = 0; i < expiredIds.length; i += 1) {
      this.despawn(expiredIds[i]);
    }
    expiredIds.length = 0;
  }

  public despawn(instanceId: number): void {
    if (!this.instances.has(instanceId)) return;
    this.instances.delete(instanceId);
    this.budget.release(instanceId);
    this.realizer.despawn(instanceId);
  }

  public clearAll(): void {
    this.instances.clear();
    this.budget.clear();
    this.realizer.clear();
  }

  public resetBudgetCounters(): void {
    this.budget.resetCounters();
  }

  public dispose(): void {
    this.instances.clear();
    this.budget.clear();
    this.realizer.dispose();
  }

  public getState(): IFoundryDriverState {
    return {
      activeInstances: this.instances.size,
      budget: this.budget.getSnapshot(),
      realizer: this.realizer.getStats(),
    };
  }
}
