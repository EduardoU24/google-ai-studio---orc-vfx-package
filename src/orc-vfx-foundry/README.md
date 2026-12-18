# ORC VFX Foundry (`@orc/vfx-foundry`)

A framework-agnostic, zero-asset procedural VFX package authored in **Three.js 0.186.x TSL** (`three/webgpu`, `three/tsl`) for ORC's virtual tabletop.

## What's Inside

- **35 data-driven recipes**: 20 spells, 5 dedicated impact handoffs, and 10 looping diorama props with composite procedural host geometry.
- **35 ORC-compatible `IVfxEntry` definitions** (`pack: 'orc-foundry'`, slugs `fx.<recipe-id>`, localized across `en`, `es`, `de`, `fr`, `zh`, `jp`).
- **10 shared energy looks** (`Fire=0` through `Force=9`) evaluated through one shared FlatKit cel-banded compositor (`composeEnergy` / `energyNode`) over `IVfxShapeArgs` (`mask`, `gradient`, `domain`).
- **8 composable geometry roles**: `BillboardFlash`, `GroundDecal`, `Shell`, `Pillar`, `Ribbon`, `InstancedSparks`, `RingWave`, and `PropMesh`.
- **Deterministic & seekable runtime**: host-driven `IVfxClock`, seeded PCG randomness with CPU twins, uniform-only `respawn` pooling, cost budget + steal policies (`FoundryRealizer`, `FoundryDriver`, `VfxBudgetManager`).

## Dependencies

- Peer runtime dependency: `three@^0.186.1` (`three/webgpu` and `three/tsl`).
- Zero textures, models, fonts, audio files, React imports, or DOM globals inside `src/orc-vfx-foundry/` (excluding app-only `showcase/`).

## Public API

```ts
import {
  FOUNDRY_PACK_ID,
  FOUNDRY_RECIPES,
  FOUNDRY_ENTRIES,
  FOUNDRY_SEQUENCES,
  RETIRED_SLUG_COMPATIBILITY,
  createFoundryRealizer,
  FoundryDriver,
  VfxBudgetManager,
  createClock,
  createLifetime,
  respawn,
  energyNode,
  applyRibbonKernel,
} from './orc-vfx-foundry';
```

## Verification & Tests

Run the unit test suite directly with `tsx`:

```bash
npx tsx --test src/orc-vfx-foundry/tests/*.test.ts
```

See `IMPORT.md` for exact ORC monorepo integration steps.
