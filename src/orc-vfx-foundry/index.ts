/**
 * ORC VFX Foundry — Public Package Barrel
 *
 * Framework-agnostic TypeScript export surface.
 * Invariant: Must NEVER import React, JSX, DOM, or showcase modules.
 */

export * from './contracts/types';

export { FOUNDRY_PACK_ID, FOUNDRY_RECIPES, FOUNDRY_SEQUENCES } from './data/recipes';
export { FOUNDRY_ENTRIES, getFamilyLabel } from './data/entries';
export { RETIRED_SLUG_COMPATIBILITY } from './data/compatibility';
export {
  clearAllRecipeOverrides,
  clearRecipeOverride,
  filterRecipes,
  getAllRecipes,
  getDeliveryLabel,
  getEnergyLabel,
  getEntryByRecipeId,
  getEntryBySlug,
  getRecipeAnticipationMs,
  getRecipeById,
  getRecipeBySlug,
  getSequenceById,
  getSequenceForRecipe,
  hasRecipeOverride,
  registerRecipeOverride,
  resolveCasterSigil,
  validateCatalog,
  type ICasterSigilSpec,
  type ICatalogFilterOptions,
} from './data/catalog';
export * from './data/markdown';

export * from './nodes/types';
export * from './nodes/envelope';
export * from './nodes/math';
export * from './nodes/flatkit';
export * from './nodes/uniforms';
export * from './nodes/energy';
export * from './nodes/shapes';
export * from './nodes/arcaneTextures';
export * from './nodes/arcaneLayers';
export * from './nodes/ribbon';
export * from './nodes/bezier';

export * from './runtime/budget';
export * from './runtime/pool';
export * from './runtime/recipes';
export * from './runtime/realizer';
export * from './runtime/driver';
