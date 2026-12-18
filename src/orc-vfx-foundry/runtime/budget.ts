import {
  EVfxStealPolicy,
  type IVfxBudgetConfig,
  type IVfxBudgetSnapshot,
  type IVfxVec3,
} from '../contracts/types';

export interface IBudgetTrackedInstance {
  id: number;
  slug: string;
  cost: number;
  priority: number;
  bornAt: number;
  scale: number;
  position: IVfxVec3;
}

export interface IBudgetAllocationResult {
  allowed: boolean;
  stolenIds: number[];
  reason: string;
}

function distSq(a: IVfxVec3, b: IVfxVec3): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return dx * dx + dy * dy + dz * dz;
}

/**
 * Deterministic VFX cost-budget & steal-policy controller.
 * Pure host-clock math with injected timestamps and deterministic tie-breaking.
 */
export class VfxBudgetManager {
  private ceiling: number;
  private stealPolicy: EVfxStealPolicy;
  private readonly tracked = new Map<number, IBudgetTrackedInstance>();
  private readonly lastCastBySlug = new Map<string, number>();
  private used = 0;
  private stolenTotal = 0;
  private rejectedTotal = 0;

  constructor(config?: IVfxBudgetConfig) {
    this.ceiling = Math.max(1, config?.ceiling ?? 180);
    this.stealPolicy = config?.stealPolicy ?? EVfxStealPolicy.Oldest;
  }

  public setConfig(config: IVfxBudgetConfig): void {
    this.ceiling = Math.max(1, config.ceiling);
    this.stealPolicy = config.stealPolicy;
  }

  public getConfig(): IVfxBudgetConfig {
    return {
      ceiling: this.ceiling,
      stealPolicy: this.stealPolicy,
    };
  }

  public checkCooldown(slug: string, nowSeconds: number, cooldownMs: number): boolean {
    if (cooldownMs <= 0) return true;
    const prev = this.lastCastBySlug.get(slug);
    if (prev === undefined) return true;
    const elapsedMs = (nowSeconds - prev) * 1000;
    return elapsedMs >= cooldownMs || elapsedMs < 0;
  }

  public tryAllocate(
    candidate: IBudgetTrackedInstance,
    nowSeconds: number,
    cooldownMs: number,
    referencePoint?: IVfxVec3,
  ): IBudgetAllocationResult {
    if (!this.checkCooldown(candidate.slug, nowSeconds, cooldownMs)) {
      this.rejectedTotal += 1;
      return {
        allowed: false,
        stolenIds: [],
        reason: 'cooldown',
      };
    }

    const safeCost = Math.max(0, candidate.cost);
    if (safeCost > this.ceiling) {
      this.rejectedTotal += 1;
      return {
        allowed: false,
        stolenIds: [],
        reason: 'exceeds-ceiling',
      };
    }

    const stolenIds: number[] = [];

    if (this.used + safeCost > this.ceiling) {
      if (this.stealPolicy === EVfxStealPolicy.None) {
        this.rejectedTotal += 1;
        return {
          allowed: false,
          stolenIds: [],
          reason: 'budget-full',
        };
      }

      const refPos: IVfxVec3 = referencePoint ?? candidate.position;
      const ordered = Array.from(this.tracked.values()).sort((a, b) =>
        this.compareVictim(a, b, refPos),
      );

      let freed = 0;
      const needed = this.used + safeCost - this.ceiling;
      const victims: IBudgetTrackedInstance[] = [];

      for (const item of ordered) {
        if (
          this.stealPolicy === EVfxStealPolicy.LowestPriority &&
          item.priority > candidate.priority
        ) {
          continue;
        }
        victims.push(item);
        freed += item.cost;
        if (freed >= needed) break;
      }

      if (freed < needed) {
        this.rejectedTotal += 1;
        return {
          allowed: false,
          stolenIds: [],
          reason: 'insufficient-stealable-budget',
        };
      }

      for (const victim of victims) {
        this.tracked.delete(victim.id);
        this.used = Math.max(0, this.used - victim.cost);
        this.stolenTotal += 1;
        stolenIds.push(victim.id);
      }
    }

    this.tracked.set(candidate.id, { ...candidate, cost: safeCost });
    this.used += safeCost;
    this.lastCastBySlug.set(candidate.slug, nowSeconds);

    return {
      allowed: true,
      stolenIds,
      reason: 'ok',
    };
  }

  public release(instanceId: number): boolean {
    const item = this.tracked.get(instanceId);
    if (!item) return false;
    this.tracked.delete(instanceId);
    this.used = Math.max(0, this.used - item.cost);
    return true;
  }

  public clear(): void {
    this.tracked.clear();
    this.lastCastBySlug.clear();
    this.used = 0;
  }

  public resetCounters(): void {
    this.stolenTotal = 0;
    this.rejectedTotal = 0;
  }

  public getSnapshot(): IVfxBudgetSnapshot {
    return {
      used: this.used,
      ceiling: this.ceiling,
      activeCount: this.tracked.size,
      stolenTotal: this.stolenTotal,
      rejectedTotal: this.rejectedTotal,
      stealPolicy: this.stealPolicy,
    };
  }

  private compareVictim(
    a: IBudgetTrackedInstance,
    b: IBudgetTrackedInstance,
    refPos: IVfxVec3,
  ): number {
    switch (this.stealPolicy) {
      case EVfxStealPolicy.Oldest:
        return a.bornAt - b.bornAt || a.id - b.id;
      case EVfxStealPolicy.Furthest:
        return distSq(b.position, refPos) - distSq(a.position, refPos) || a.bornAt - b.bornAt || a.id - b.id;
      case EVfxStealPolicy.LowestPriority:
        return a.priority - b.priority || a.bornAt - b.bornAt || a.id - b.id;
      case EVfxStealPolicy.Smallest:
        return a.scale - b.scale || a.cost - b.cost || a.bornAt - b.bornAt || a.id - b.id;
      case EVfxStealPolicy.None:
      default:
        return a.id - b.id;
    }
  }
}
