# Importing ORC VFX Foundry into ORC

## 1. Copy the Package

Copy `src/orc-vfx-foundry/` into the ORC frontend repository (excluding the app-only `showcase/` directory):

```text
front/src/lib/orc/vfx/foundry/
├── contracts/
├── data/
├── nodes/
├── runtime/
├── tests/
├── index.ts
├── manifest.json
└── package.json
```

Ensure `front/package.json` uses `three@^0.186.1` (`three/webgpu` and `three/tsl`).

## 2. Register the Realizer

Create a `THREE.Group` under the active board scene and register `FoundryRealizer` on `orc.vfx` in one line:

```ts
import { createFoundryRealizer } from '$lib/orc/vfx/foundry';

const foundryGroup = new THREE.Group();
boardScene.add(foundryGroup);

orc.vfx.registerRealizer(createFoundryRealizer({ root: foundryGroup }));
```

## 3. Drive Frames from `orc.time` and `orc.rng`

Never pass wall-clock time or `Math.random()`. On each board render tick, forward resolved instance updates from `orc.vfx` into `realizer.update(instance, context)`:

| Host-Provided Value | Source in ORC | Purpose |
| --- | --- | --- |
| `seconds` | `orc.time.seconds` | Shared deterministic session clock (supports late join & seek) |
| `seed` | `orc.rng.nextUint()` | Per-cast deterministic variation across peers |
| `motion` | User accessibility setting (`0..1`) | `0` freezes turbulence/flicker while leaving effects visible |
| `quality` | Renderer quality tier (`Low/Medium/High`) | Scales octaves, optional layers, and instanced spark ratios |
| `style` | Resolved `IVfxInstance.style` | Scale, tint, playback rate, opacity |
| `position` / `target` | Resolved anchor world coords | `Cell`, `Fixture`, `Actor`, `World`, or `Between` endpoints |
| `bornAt` / `durationSec` | Core lifecycle instance state | Normalized age and stage envelope |
| `impactRecipeId` | Sequence / act resolution | Triggers `spell.*.impact` on projectile arrival |

## 4. Register Content Entries

1. Append `FOUNDRY_ENTRIES` from `data/entries.ts` to ORC's built-in VFX entry registry (all 35 slugs are namespaced `fx.<recipe-id>` so they cannot collide with the existing 30 slugs).
2. Update content schema/count tests to include the 35 new entries.
3. Optionally review `data/compatibility.ts` to adopt procedural replacements for the 11 empty-pack legacy slugs (`nova.frost`, `bolt.shadow`, `shield.energy`, `barrier.fire`, etc.) when ready.

## 5. Clean Disposal

When tearing down a board scene, call `realizer.dispose()` and remove `foundryGroup` from the scene. Shared module-scope unit geometries remain cached across board transitions.
