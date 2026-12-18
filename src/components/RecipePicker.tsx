import { useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import {
  EVfxEnergy,
  EVfxRecipeCategory,
  type IVfxRecipe,
} from '../orc-vfx-foundry';

const ENERGY_LABELS: Readonly<Record<EVfxEnergy, string>> = {
  [EVfxEnergy.Fire]: 'Fire',
  [EVfxEnergy.Lightning]: 'Lightning',
  [EVfxEnergy.Arcane]: 'Arcane',
  [EVfxEnergy.Frost]: 'Frost',
  [EVfxEnergy.Holy]: 'Holy',
  [EVfxEnergy.Smoke]: 'Smoke',
  [EVfxEnergy.Nature]: 'Nature',
  [EVfxEnergy.Acid]: 'Acid',
  [EVfxEnergy.Shadow]: 'Shadow',
  [EVfxEnergy.Force]: 'Force',
};

const ENERGY_DOT: Readonly<Record<EVfxEnergy, string>> = {
  [EVfxEnergy.Fire]: 'bg-[#ff7b33]',
  [EVfxEnergy.Lightning]: 'bg-[#62ccff]',
  [EVfxEnergy.Arcane]: 'bg-[#b47dff]',
  [EVfxEnergy.Frost]: 'bg-[#73e4ff]',
  [EVfxEnergy.Holy]: 'bg-[#f4d275]',
  [EVfxEnergy.Smoke]: 'bg-[#9b9690]',
  [EVfxEnergy.Nature]: 'bg-[#5cd47f]',
  [EVfxEnergy.Acid]: 'bg-[#b0e834]',
  [EVfxEnergy.Shadow]: 'bg-[#9464d4]',
  [EVfxEnergy.Force]: 'bg-[#7ad8ff]',
};

interface IRecipePickerProps {
  recipes: readonly IVfxRecipe[];
  activeRecipeId: string;
  onSelect: (recipeId: string) => void;
  onClose: () => void;
}

export function RecipePicker({
  recipes,
  activeRecipeId,
  onSelect,
  onClose,
}: IRecipePickerProps) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'all' | EVfxRecipeCategory>('all');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return recipes.filter((r) => {
      if (category !== 'all' && r.category !== category) return false;
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.id.toLowerCase().includes(q) ||
        ENERGY_LABELS[r.primaryLook].toLowerCase().includes(q)
      );
    });
  }, [recipes, query, category]);

  return (
    <div
      role="dialog"
      aria-label="Select VFX recipe"
      className="absolute top-14 left-4 z-30 w-[300px] max-h-[min(520px,calc(100vh-7rem))] flex flex-col bg-[#0e111a] border border-[#252b3d] rounded-lg shadow-2xl overflow-hidden"
    >
      <div className="flex items-center gap-2 px-3 py-2 border-b border-[#1d2231]">
        <Search className="w-3.5 h-3.5 text-[#7c8499] shrink-0" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter recipes..."
          aria-label="Filter recipes"
          autoFocus
          className="w-full bg-transparent text-xs text-[#ece5d7] placeholder:text-[#666e82] focus:outline-none"
        />
        <button
          type="button"
          onClick={onClose}
          aria-label="Close recipe picker"
          className="p-1 text-[#7c8499] hover:text-[#ece5d7] cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex items-center gap-1 px-2.5 py-1.5 border-b border-[#1d2231] text-[11px]">
        {(
          [
            ['all', 'All'],
            [EVfxRecipeCategory.Spell, 'Spells'],
            [EVfxRecipeCategory.Impact, 'Impacts'],
            [EVfxRecipeCategory.Prop, 'Props'],
          ] as const
        ).map(([val, label]) => (
          <button
            key={String(val)}
            type="button"
            onClick={() => setCategory(val)}
            className={`px-2 py-0.5 rounded transition-colors cursor-pointer ${
              category === val
                ? 'bg-[#22283a] text-[#f3ead8]'
                : 'text-[#828aa0] hover:text-[#d5d0c4]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="overflow-y-auto divide-y divide-[#171b27]">
        {filtered.map((recipe) => {
          const active = recipe.id === activeRecipeId;
          return (
            <button
              key={recipe.id}
              type="button"
              onClick={() => {
                onSelect(recipe.id);
                onClose();
              }}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-left transition-colors cursor-pointer ${
                active
                  ? 'bg-[#1d2232] text-[#f5ecd9]'
                  : 'text-[#c9c3b6] hover:bg-[#151926]'
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${ENERGY_DOT[recipe.primaryLook]}`} />
                <span className="text-xs font-medium truncate">{recipe.name}</span>
              </span>
              <span className="text-[10px] font-mono text-[#767e94] shrink-0">
                {ENERGY_LABELS[recipe.primaryLook]}
              </span>
            </button>
          );
        })}
        {filtered.length === 0 && (
          <div className="px-3 py-6 text-center text-xs text-[#737b90]">No matching recipes</div>
        )}
      </div>
    </div>
  );
}
