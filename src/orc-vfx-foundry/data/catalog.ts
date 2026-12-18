import {
  EVfxDecalShape,
  EVfxDeliveryKind,
  EVfxEnergy,
  EVfxRecipeCategory,
  type IVfxEntry,
  type IVfxRecipe,
  type IVfxSequence,
  type IVfxValidationIssue,
  type IVfxValidationResult,
} from '../contracts/types';
import { FOUNDRY_ENTRIES } from './entries';
import { FOUNDRY_RECIPES, FOUNDRY_SEQUENCES } from './recipes';

export interface ICasterSigilSpec {
  look: EVfxEnergy;
  decalShape: EVfxDecalShape;
  radius: number;
}

export interface ICatalogFilterOptions {
  category?: EVfxRecipeCategory;
  look?: EVfxEnergy;
  delivery?: EVfxDeliveryKind;
  query?: string;
  includeImpacts?: boolean;
}

const recipeByIdMap = new Map<string, IVfxRecipe>();
const recipeBySlugMap = new Map<string, IVfxRecipe>();
const entryBySlugMap = new Map<string, IVfxEntry>();
const entryByEffectMap = new Map<string, IVfxEntry>();
const sequenceByIdMap = new Map<string, IVfxSequence>();
const sequenceByLeadRecipeMap = new Map<string, IVfxSequence>();

for (const recipe of FOUNDRY_RECIPES) {
  recipeByIdMap.set(recipe.id, recipe);
  recipeBySlugMap.set(recipe.slug, recipe);
}

for (const entry of FOUNDRY_ENTRIES) {
  entryBySlugMap.set(entry.slug, entry);
  entryByEffectMap.set(entry.effect, entry);
}

for (const seq of FOUNDRY_SEQUENCES) {
  sequenceByIdMap.set(seq.id, seq);
  if (seq.steps.length > 0) {
    sequenceByLeadRecipeMap.set(seq.steps[0].recipeId, seq);
  }
}

const recipeOverridesById = new Map<string, IVfxRecipe>();
const recipeOverridesBySlug = new Map<string, IVfxRecipe>();

export function registerRecipeOverride(recipe: IVfxRecipe): void {
  recipeOverridesById.set(recipe.id, recipe);
  recipeOverridesBySlug.set(recipe.slug, recipe);
}

export function clearRecipeOverride(recipeId: string): void {
  const existing = recipeOverridesById.get(recipeId);
  if (existing) {
    recipeOverridesBySlug.delete(existing.slug);
    recipeOverridesById.delete(recipeId);
  }
}

export function clearAllRecipeOverrides(): void {
  recipeOverridesById.clear();
  recipeOverridesBySlug.clear();
}

export function hasRecipeOverride(recipeId: string): boolean {
  return recipeOverridesById.has(recipeId);
}

export function getAllRecipes(): IVfxRecipe[] {
  return FOUNDRY_RECIPES.map((r) => recipeOverridesById.get(r.id) ?? r);
}

export function getRecipeById(recipeId: string): IVfxRecipe | undefined {
  return recipeOverridesById.get(recipeId) ?? recipeByIdMap.get(recipeId);
}

export function getRecipeBySlug(slug: string): IVfxRecipe | undefined {
  return recipeOverridesBySlug.get(slug) ?? recipeBySlugMap.get(slug);
}

export function getEntryBySlug(slug: string): IVfxEntry | undefined {
  return entryBySlugMap.get(slug);
}

export function getEntryByRecipeId(recipeId: string): IVfxEntry | undefined {
  return entryByEffectMap.get(recipeId);
}

export function getSequenceById(sequenceId: string): IVfxSequence | undefined {
  return sequenceByIdMap.get(sequenceId);
}

export function getSequenceForRecipe(recipeId: string): IVfxSequence | undefined {
  return sequenceByLeadRecipeMap.get(recipeId);
}

/**
 * Returns the cast anticipation duration (ms) before the spell VFX launches.
 * Impacts and looping world props have 0ms anticipation; spells use their
 * serialized `anticipationMs` or a deterministic delivery-based default.
 */
export function getRecipeAnticipationMs(recipe: IVfxRecipe): number {
  if (recipe.anticipationMs !== undefined) {
    return Math.max(0, Math.round(recipe.anticipationMs));
  }
  if (recipe.category !== EVfxRecipeCategory.Spell) {
    return 0;
  }
  switch (recipe.delivery) {
    case EVfxDeliveryKind.Projectile:
    case EVfxDeliveryKind.Beam:
    case EVfxDeliveryKind.ConeLine:
      return 620;
    case EVfxDeliveryKind.Burst:
    case EVfxDeliveryKind.Ritual:
      return 560;
    case EVfxDeliveryKind.Aura:
    case EVfxDeliveryKind.Decal:
    default:
      return 480;
  }
}

/**
 * Maps a spell recipe to a host/stage-owned caster floor sigil style.
 * Sigils belong to the casting pawn ritual, NOT inside the procedural VFX recipe.
 */
export function resolveCasterSigil(recipe: IVfxRecipe): ICasterSigilSpec | null {
  if (recipe.category !== EVfxRecipeCategory.Spell) {
    return null;
  }
  return {
    look: recipe.primaryLook,
    decalShape: EVfxDecalShape.RuneCircle,
    radius: recipe.delivery === EVfxDeliveryKind.Ritual ? 2.15 : 1.72,
  };
}

export function filterRecipes(options?: ICatalogFilterOptions): IVfxRecipe[] {
  const opts = options ?? {};
  const q = (opts.query ?? '').trim().toLowerCase();
  const includeImpacts = opts.includeImpacts ?? true;

  return getAllRecipes().filter((recipe) => {
    if (!includeImpacts && recipe.category === EVfxRecipeCategory.Impact) {
      return false;
    }
    if (opts.category !== undefined) {
      if (
        opts.category === EVfxRecipeCategory.Spell &&
        recipe.category !== EVfxRecipeCategory.Spell &&
        recipe.category !== EVfxRecipeCategory.Impact
      ) {
        return false;
      }
      if (opts.category !== EVfxRecipeCategory.Spell && recipe.category !== opts.category) {
        return false;
      }
    }
    if (opts.look !== undefined && recipe.primaryLook !== opts.look) {
      return false;
    }
    if (opts.delivery !== undefined && recipe.delivery !== opts.delivery) {
      return false;
    }
    if (q.length > 0) {
      const hay = `${recipe.name} ${recipe.id} ${recipe.slug} ${recipe.summary}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function getEnergyLabel(energy: EVfxEnergy): string {
  switch (energy) {
    case EVfxEnergy.Fire:
      return 'Fire';
    case EVfxEnergy.Lightning:
      return 'Lightning';
    case EVfxEnergy.Arcane:
      return 'Arcane';
    case EVfxEnergy.Frost:
      return 'Frost';
    case EVfxEnergy.Holy:
      return 'Divine';
    case EVfxEnergy.Smoke:
      return 'Smoke';
    case EVfxEnergy.Nature:
      return 'Primal';
    case EVfxEnergy.Acid:
      return 'Acid';
    case EVfxEnergy.Shadow:
      return 'Shadow';
    case EVfxEnergy.Force:
      return 'Force';
    default:
      return 'Arcane';
  }
}

export function getDeliveryLabel(delivery: EVfxDeliveryKind): string {
  switch (delivery) {
    case EVfxDeliveryKind.Burst:
      return 'Burst';
    case EVfxDeliveryKind.Projectile:
      return 'Projectile';
    case EVfxDeliveryKind.Impact:
      return 'Impact';
    case EVfxDeliveryKind.Aura:
      return 'Aura';
    case EVfxDeliveryKind.Decal:
      return 'Decal';
    case EVfxDeliveryKind.Beam:
      return 'Beam';
    case EVfxDeliveryKind.ConeLine:
      return 'Cone / Line';
    case EVfxDeliveryKind.Ritual:
      return 'Ritual';
    case EVfxDeliveryKind.Prop:
      return 'Prop';
    default:
      return 'Burst';
  }
}

export function validateCatalog(): IVfxValidationResult {
  const issues: IVfxValidationIssue[] = [];
  const seenIds = new Set<string>();
  const seenSlugs = new Set<string>();

  for (const recipe of FOUNDRY_RECIPES) {
    if (seenIds.has(recipe.id)) {
      issues.push({
        code: 'DUPLICATE_RECIPE_ID',
        targetId: recipe.id,
        message: `Duplicate recipe id '${recipe.id}'.`,
      });
    }
    seenIds.add(recipe.id);

    if (seenSlugs.has(recipe.slug)) {
      issues.push({
        code: 'DUPLICATE_RECIPE_SLUG',
        targetId: recipe.slug,
        message: `Duplicate recipe slug '${recipe.slug}'.`,
      });
    }
    seenSlugs.add(recipe.slug);

    if (recipe.elements.length === 0) {
      issues.push({
        code: 'EMPTY_ELEMENTS',
        targetId: recipe.id,
        message: `Recipe '${recipe.id}' has no elements.`,
      });
    }

    if (recipe.impactRecipeId.length > 0 && !recipeByIdMap.has(recipe.impactRecipeId)) {
      issues.push({
        code: 'MISSING_IMPACT_RECIPE',
        targetId: recipe.id,
        message: `Recipe '${recipe.id}' references missing impact recipe '${recipe.impactRecipeId}'.`,
      });
    }

    const maxDraws = recipe.category === EVfxRecipeCategory.Prop ? 5 : 6;
    if (recipe.peakDraws > maxDraws) {
      issues.push({
        code: 'DRAW_BUDGET_EXCEEDED',
        targetId: recipe.id,
        message: `Recipe '${recipe.id}' exceeds peak draw target (${recipe.peakDraws} > ${maxDraws}).`,
      });
    }

    const elemIds = new Set<string>();
    for (const element of recipe.elements) {
      if (elemIds.has(element.id)) {
        issues.push({
          code: 'DUPLICATE_ELEMENT_ID',
          targetId: `${recipe.id}:${element.id}`,
          message: `Duplicate element id '${element.id}' in recipe '${recipe.id}'.`,
        });
      }
      elemIds.add(element.id);
      if (element.timing.durationFrac <= 0 || element.timing.durationFrac > 1.001) {
        issues.push({
          code: 'INVALID_TIMING_DURATION',
          targetId: `${recipe.id}:${element.id}`,
          message: `Invalid element durationFrac ${element.timing.durationFrac}.`,
        });
      }
    }

    const matchingEntry = entryBySlugMap.get(recipe.slug);
    if (!matchingEntry) {
      issues.push({
        code: 'MISSING_ENTRY',
        targetId: recipe.id,
        message: `Missing IVfxEntry for recipe slug '${recipe.slug}'.`,
      });
    }
  }

  for (const seq of FOUNDRY_SEQUENCES) {
    for (const step of seq.steps) {
      if (!recipeByIdMap.has(step.recipeId)) {
        issues.push({
          code: 'INVALID_SEQUENCE_STEP',
          targetId: seq.id,
          message: `Sequence '${seq.id}' references missing recipe '${step.recipeId}'.`,
        });
      }
    }
  }

  return {
    validCount: FOUNDRY_RECIPES.length,
    issues,
  };
}
