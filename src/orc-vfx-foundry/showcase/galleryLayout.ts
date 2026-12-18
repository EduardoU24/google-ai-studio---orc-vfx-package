/**
 * Pure deterministic layout and navigation helpers for cycling recipes (Q/E/Arrows)
 * and arranging all 37 catalog VFX recipes simultaneously in the courtyard gallery.
 */
import {
  EVfxAnchorKind,
  EVfxRecipeCategory,
  type IVfxRecipe,
  type IVfxVec3,
} from '../contracts/types';

export interface IAllVfxGallerySlot {
  recipeId: string;
  category: EVfxRecipeCategory;
  position: IVfxVec3;
  target: IVfxVec3;
  phaseOffsetSec: number;
}

/**
 * Steps cleanly through the full ordered recipe list with wrap-around (for Q/E and Arrow keys).
 */
export function stepRecipeId(
  recipes: readonly IVfxRecipe[],
  currentId: string,
  delta: number,
): string {
  if (recipes.length === 0) return currentId;
  const idx = recipes.findIndex((r) => r.id === currentId);
  const baseIdx = idx >= 0 ? idx : 0;
  const nextIdx = (((baseIdx + delta) % recipes.length) + recipes.length) % recipes.length;
  return recipes[nextIdx].id;
}

/**
 * Returns a priority-ordered list of recipe IDs for background WebGPU pipeline pre-warming:
 * immediately prioritizes the adjacent neighbors (`+1`, `-1`, `+2`, `-2`, ...) around
 * `activeRecipeId` so Q/E/Arrow transitions hit already-compiled WebGPU pipelines.
 */
export function buildNeighborPrewarmOrder(
  recipes: readonly IVfxRecipe[],
  activeRecipeId: string,
): string[] {
  const n = recipes.length;
  if (n === 0) return [];
  const start = Math.max(
    0,
    recipes.findIndex((r) => r.id === activeRecipeId),
  );
  const visited = new Set<number>([start]);
  const order: string[] = [recipes[start].id];

  for (let dist = 1; dist < n; dist += 1) {
    const forward = (start + dist) % n;
    if (!visited.has(forward)) {
      visited.add(forward);
      order.push(recipes[forward].id);
    }
    const backward = (start - dist + n) % n;
    if (!visited.has(backward)) {
      visited.add(backward);
      order.push(recipes[backward].id);
    }
  }
  return order;
}

/**
 * Arranges ALL recipes (Spells, Impacts, Props) into a spacious, non-overlapping exhibition
 * grid across the courtyard so every single VFX runs live simultaneously without colliding.
 *
 * - Spells occupy the upper/central lanes (Between recipes aim south -> north inside their bay).
 * - Impacts occupy a dedicated mid-front showcase row.
 * - Props occupy the front row with clear spacing.
 */
export function buildAllVfxGalleryLayout(
  recipes: readonly IVfxRecipe[],
): IAllVfxGallerySlot[] {
  const spells = recipes.filter((r) => r.category === EVfxRecipeCategory.Spell);
  const impacts = recipes.filter((r) => r.category === EVfxRecipeCategory.Impact);
  const props = recipes.filter((r) => r.category === EVfxRecipeCategory.Prop);

  const orderedGroups: Array<{ items: IVfxRecipe[]; cols: number; colSpacing: number }> = [
    { items: spells, cols: 8, colSpacing: 2.25 },
    { items: impacts, cols: 6, colSpacing: 2.35 },
    { items: props, cols: 6, colSpacing: 2.45 },
  ];

  const rowSpacing = 2.45;
  const totalRows =
    Math.ceil(spells.length / 8) +
    Math.ceil(impacts.length / 6) +
    Math.ceil(props.length / 6);
  const startZ = -((totalRows - 1) * rowSpacing) * 0.5;

  const slots: IAllVfxGallerySlot[] = [];
  let currentRow = 0;

  for (const group of orderedGroups) {
    const { items, cols, colSpacing } = group;
    const rowsInGroup = Math.ceil(items.length / cols);

    for (let r = 0; r < rowsInGroup; r += 1) {
      const rowStart = r * cols;
      const rowEnd = Math.min(items.length, rowStart + cols);
      const countInRow = rowEnd - rowStart;
      const z = startZ + currentRow * rowSpacing;

      for (let c = 0; c < countInRow; c += 1) {
        const recipe = items[rowStart + c];
        const x = (c - (countInRow - 1) * 0.5) * colSpacing;
        const isBetween = recipe.anchor === EVfxAnchorKind.Between;

        const position: IVfxVec3 = isBetween
          ? { x, y: 0, z: z + 0.82 }
          : { x, y: 0, z };
        const target: IVfxVec3 = isBetween
          ? { x, y: 0, z: z - 0.82 }
          : { x, y: 0, z: z - 1.2 };

        slots.push({
          recipeId: recipe.id,
          category: recipe.category,
          position,
          target,
          phaseOffsetSec: (slots.length % 7) * 0.29,
        });
      }
      currentRow += 1;
    }
  }

  return slots;
}
