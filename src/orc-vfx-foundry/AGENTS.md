# AGENTS.md — ORC VFX Foundry (`@orc/vfx-foundry`)

> **Public AI Agent & Integration Guide**
> Project: **ORC VFX Foundry** — Procedural Three.js WebGPU + TSL Visual Effects Package
> Ecosystem: **OpenRollClient** — https://openrollclient.com
> Privacy & Usage Policy: https://openrollclient.com/privacy
> License: **Special OpenRollClient License (Open Source — Non-Commercial Use Only)**

---

## 1. What This Package Is

**ORC VFX Foundry** (`@orc/vfx-foundry`) is a standalone, pure-data procedural visual effects library and published web showcase built on **Three.js WebGPU & Three Shading Language (TSL)**.

It provides:
- **10 procedural TSL energy looks** (`Fire`, `Lightning`, `Arcane`, `Frost`, `Holy`, `Smoke`, `Nature`, `Acid`, `Shadow`, `Force`) composed via `composeEnergy` with stylized FlatKit cel/rim ramps.
- **Data-driven VFX recipes** (`spell.*`, `spell.*.impact`, `prop.*`) serialized in both TypeScript and **human/agent-editable Markdown (`.vfx.md`)**.
- **Multi-usage spatial casting** (`TargetToTarget`, `AreaScatter`, `OriginSpiral`, `TargetSpiral`, `OriginRing`, `TargetRing`) including instanced **Cubic Bezier Barrage** flights with eased traversal.
- **Deterministic headless runtime** (`FoundryDriver`, `FoundryRealizer`, `VfxEffectPool`, `VfxBudgetLedger`) ready to plug into OpenRollClient via `orc.vfx.registerRealizer`.

---

## 2. What OpenRollClient Is

**OpenRollClient** ([https://openrollclient.com](https://openrollclient.com)) is an open-source 3D virtual tabletop (VTT) and tabletop RPG engine designed for real-time tactical encounters, procedural spellcraft, ambient dungeon fixtures, and extensible community content packs.

---

## 3. License, Privacy & Usage Terms

### Special OpenRollClient License (Non-Commercial Open Source)
This package and its published web showcase are **open source for non-commercial use only** and fall under the **Special OpenRollClient License**:

- **Permitted**: Inspecting, studying, modifying, and using this package in non-commercial projects, personal campaigns, educational research, and open-source OpenRollClient community extensions, provided attribution to **OpenRollClient** (`openrollclient.com`) and this license notice remain intact.
- **Not Permitted**: Commercial exploitation, paid distribution, resale, SaaS monetization, or embedding in commercial games/products without prior written authorization from OpenRollClient.

### Privacy (`openrollclient.com/privacy`)
- Full privacy policy and legal notices are published at **[https://openrollclient.com/privacy](https://openrollclient.com/privacy)**.
- This web package executes **100% client-side** in the user's browser using **WebGPU + TSL**. It does not collect, store, or transmit personal user data, analytics beacons, or third-party tracking cookies.

---

## 4. Instructions for AI Agents

When reading, modifying, authoring recipes for, or integrating this package, AI agents **MUST** follow these architectural invariants:

### 4.1 Strict Package Boundary
- **Core Package** (`src/orc-vfx-foundry/contracts/`, `data/`, `nodes/`, `runtime/`, `index.ts`):
  - Pure TypeScript + `three/webgpu` + `three/tsl` ONLY.
  - **NEVER** import React, DOM APIs, `window`, `document`, or anything from `showcase/`.
- **Showcase Stage** (`src/orc-vfx-foundry/showcase/` & `src/components/`):
  - App-only presentation layer (tabletop diorama, articulated caster pawn, floating grimoire, somatic/verbal choreography, and minimal data-driven UI).

### 4.2 Shader & Determinism Rules
- **TSL Only**: Never write raw GLSL/WGSL strings or use `THREE.ShaderMaterial`.
- **No Implicit Clocks or RNG**: Never use Three's built-in `time` node, `Math.random()`, `Date.now()`, or `performance.now()` inside core package modules.
- **Uniform-Driven Playback**: Every effect is evaluated strictly from injected `(now, bornAt, seed, motion, quality)` uniforms so scrubbing forward/backward and deterministic replay are exact.
- **Strong Typing**: Never use `as any` or `as unknown`; use numeric TypeScript `enum` types.

### 4.3 Decoupled Caster Choreography & Floor Sigils
- **Spells are pure procedural VFX** — they must **NOT** embed pawn animations, floating spellbooks, or caster-foot arcane circles inside the spell recipe elements.
- Instead, the host engine (such as OpenRollClient or `showcase/CasterRig.ts`) reads:
  - `getRecipeAnticipationMs(recipe)` to run the pawn's somatic/verbal/grimoire casting windup before launching the VFX at `bornAt = castStart + anticipationMs / 1000`.
  - `resolveCasterSigil(recipe)` to map the spell's energy look onto the caster's stage-owned floor ritual sigil.

### 4.4 Markdown-Serializable VFX Data (`.vfx.md`)
Every recipe can be authored, diffed, and hot-loaded as Markdown:

```ts
import {
  getRecipeById,
  serializeRecipeToMarkdown,
  parseRecipeFromMarkdown,
  registerRecipeOverride,
  describeRecipeControls,
} from './src/orc-vfx-foundry';

const md = serializeRecipeToMarkdown(getRecipeById('spell.arcane-barrage')!);
const parsed = parseRecipeFromMarkdown(md);
if (parsed.recipe) {
  registerRecipeOverride(parsed.recipe);
}
```

### 4.5 Data-Driven UI Rule
Do **not** hardcode per-spell UI panels. Always derive editable UI fields directly from the serialized recipe via `describeRecipeControls(recipe, usage)` or edit the canonical `.vfx.md` document.

---

## 5. Quick Integration Snippet (OpenRollClient)

```ts
import {
  createFoundryRealizer,
  FoundryDriver,
  EVfxUsageKind,
  createDefaultUsage,
  getRecipeAnticipationMs,
} from '@orc/vfx-foundry';

const realizer = createFoundryRealizer({ root: boardVfxGroup });
// Register directly with OpenRollClient:
// orc.vfx.registerRealizer('orc-foundry', realizer);

const driver = new FoundryDriver({ realizer });
const anticipationSec = getRecipeAnticipationMs(recipe) / 1000;

driver.castWithUsage({
  recipeId: 'spell.arcane-barrage',
  position: casterPos,
  target: targetFloorPos,
  bornAt: clockSeconds + anticipationSec,
  seed: 1042,
  usage: { ...createDefaultUsage(), kind: EVfxUsageKind.AreaScatter, areaRadius: 2.2 },
});
```
