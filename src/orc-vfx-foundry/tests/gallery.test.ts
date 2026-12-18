import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import {
  EVfxAnchorKind,
  EVfxInstanceFlags,
  EVfxQualityTier,
  EVfxStealPolicy,
  FOUNDRY_RECIPES,
  FoundryDriver,
  buildEffectRig,
  createDefaultStyle,
  createFoundryRealizer,
  getRecipeById,
} from '../index';
import {
  buildAllVfxGalleryLayout,
  buildNeighborPrewarmOrder,
  stepRecipeId,
} from '../showcase/galleryLayout';

test('stepRecipeId cycles cleanly across all 37 recipes with wrap-around for Q/E and Arrows', () => {
  const firstId = FOUNDRY_RECIPES[0].id;
  const secondId = FOUNDRY_RECIPES[1].id;
  const lastId = FOUNDRY_RECIPES[FOUNDRY_RECIPES.length - 1].id;

  assert.equal(stepRecipeId(FOUNDRY_RECIPES, firstId, 1), secondId);
  assert.equal(stepRecipeId(FOUNDRY_RECIPES, firstId, -1), lastId);
  assert.equal(stepRecipeId(FOUNDRY_RECIPES, lastId, 1), firstId);

  // Full forward sweep visits every single recipe once and returns to start
  let cur = firstId;
  const visited = new Set<string>();
  for (let i = 0; i < FOUNDRY_RECIPES.length; i += 1) {
    visited.add(cur);
    cur = stepRecipeId(FOUNDRY_RECIPES, cur, 1);
  }
  assert.equal(visited.size, FOUNDRY_RECIPES.length);
  assert.equal(cur, firstId);
});

test('buildNeighborPrewarmOrder prioritizes adjacent recipes first without duplicates', () => {
  const activeIdx = 5;
  const order = buildNeighborPrewarmOrder(FOUNDRY_RECIPES, FOUNDRY_RECIPES[activeIdx].id);
  assert.equal(order.length, FOUNDRY_RECIPES.length);
  assert.equal(new Set(order).size, FOUNDRY_RECIPES.length);
  assert.equal(order[0], FOUNDRY_RECIPES[activeIdx].id);
  assert.equal(order[1], FOUNDRY_RECIPES[activeIdx + 1].id);
  assert.equal(order[2], FOUNDRY_RECIPES[activeIdx - 1].id);
});

test('buildAllVfxGalleryLayout assigns unique non-overlapping slots to every catalog VFX', () => {
  const slots = buildAllVfxGalleryLayout(FOUNDRY_RECIPES);
  assert.equal(slots.length, FOUNDRY_RECIPES.length);
  assert.equal(new Set(slots.map((s) => s.recipeId)).size, FOUNDRY_RECIPES.length);

  for (let i = 0; i < slots.length; i += 1) {
    const a = slots[i];
    const recipe = FOUNDRY_RECIPES.find((r) => r.id === a.recipeId);
    assert.ok(recipe);
    if (recipe.anchor === EVfxAnchorKind.Between) {
      const dist = Math.hypot(a.target.x - a.position.x, a.target.z - a.position.z);
      assert.ok(dist >= 1.2, `Between recipe ${a.recipeId} should have distinct origin/target`);
    }
    for (let j = i + 1; j < slots.length; j += 1) {
      const b = slots[j];
      const sep = Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z);
      assert.ok(sep >= 1.5, `Slots ${a.recipeId} and ${b.recipeId} overlap (${sep.toFixed(2)}m)`);
    }
  }
});

test('prewarmRecipe, spawnAllRecipes, and frustum culling optimize all 37 VFX cleanly', () => {
  const realizer = createFoundryRealizer();
  const driver = new FoundryDriver({
    realizer,
    budget: { ceiling: 2400, stealPolicy: EVfxStealPolicy.Oldest },
  });

  // Prewarm first recipe hidden in pool
  const warmRoot = realizer.prewarmRecipe(FOUNDRY_RECIPES[0].id);
  assert.ok(warmRoot);
  assert.equal(warmRoot.visible, false);
  assert.equal(realizer.isRecipeWarm(FOUNDRY_RECIPES[0].id), true);
  assert.equal(realizer.getStats().pooledInstances, 1);

  // Spawn all 37 recipes simultaneously
  const slots = buildAllVfxGalleryLayout(FOUNDRY_RECIPES);
  const spawned = driver.spawnAllRecipes(slots, 1.0, 1042, createDefaultStyle());
  assert.equal(spawned.length, FOUNDRY_RECIPES.length);
  assert.equal(realizer.getStats().activeInstances, FOUNDRY_RECIPES.length);

  // Tick all 37 simultaneously at Low gallery tier
  driver.tick({
    seconds: 1.4,
    motion: 1,
    quality: EVfxQualityTier.Low,
    intensityMultiplier: 1,
  });
  const unculledDraws = realizer.getStats().estimatedDraws;
  assert.ok(unculledDraws >= FOUNDRY_RECIPES.length);

  // Frustum pointing far away culls all gallery bays down to 0 draws, then null restores them
  const cam = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 50);
  cam.position.set(0, 8, 80);
  cam.lookAt(0, 8, 120);
  cam.updateMatrixWorld();
  const projScreen = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  const frustum = new THREE.Frustum().setFromProjectionMatrix(projScreen);
  realizer.cullToFrustum(frustum);
  assert.equal(realizer.getStats().estimatedDraws, 0);

  realizer.cullToFrustum(null);
  assert.equal(realizer.getStats().estimatedDraws, unculledDraws);

  // Exiting gallery recycles all 37 rigs directly into the pool for instant future switching
  driver.clearAll();
  assert.equal(realizer.getStats().activeInstances, 0);
  assert.equal(realizer.getStats().pooledInstances, FOUNDRY_RECIPES.length);

  driver.dispose();
});

test('lightning ribbons animate 100% on GPU with zero per-frame CPU buffer uploads and props batch geometry by material', () => {
  const lightningRecipe = getRecipeById('spell.lightning-bolt');
  assert.ok(lightningRecipe);
  const rig = buildEffectRig(lightningRecipe);
  const ribbonCtrl = rig.elements.find((el) => el.ribbonGeometry !== null);
  assert.ok(ribbonCtrl && ribbonCtrl.ribbonGeometry);

  const inst = {
    id: 1,
    slug: lightningRecipe.slug,
    pack: 'orc-foundry',
    effect: lightningRecipe.id,
    anchor: lightningRecipe.anchor,
    position: { x: -2, y: 0, z: 0 },
    target: { x: 2, y: 0, z: 0 },
    bornAt: 0,
    durationSec: 0.68,
    seed: 101,
    cost: lightningRecipe.cost,
    priority: lightningRecipe.priority,
    style: createDefaultStyle(),
    flags: 1,
  };

  // First tick uploads static base curve once
  rig.applyInstance(inst, { seconds: 0.1, motion: 1, quality: EVfxQualityTier.High, intensityMultiplier: 1 });
  const posAttr = ribbonCtrl.ribbonGeometry.getAttribute('position') as THREE.BufferAttribute;
  const versionAfterFirstTick = posAttr.version;

  // Subsequent ticks across multiple strobe steps must NOT re-upload vertex buffers on CPU
  rig.applyInstance(inst, { seconds: 0.25, motion: 1, quality: EVfxQualityTier.High, intensityMultiplier: 1 });
  rig.applyInstance(inst, { seconds: 0.42, motion: 1, quality: EVfxQualityTier.High, intensityMultiplier: 1 });
  assert.equal(posAttr.version, versionAfterFirstTick, 'Lightning ribbon should not re-upload vertex buffers per frame');
  rig.dispose();

  // Campfire prop host merges 8 stones + 3 logs + coal bed into <= 3 material-batched meshes
  const campfireRecipe = getRecipeById('prop.campfire');
  assert.ok(campfireRecipe);
  const propRig = buildEffectRig(campfireRecipe);
  const propHost = propRig.elements[0].object;
  assert.ok(propHost.children.length <= 3, `Expected merged campfire prop meshes <= 3, got ${propHost.children.length}`);
  propRig.dispose();

  // Fireball compiles 3D GPU vertex-displaced pyroclastic shell (positionNode set, non-additive volcanic core)
  const fireballRecipe = getRecipeById('spell.fireball');
  assert.ok(fireballRecipe);
  const fireRig = buildEffectRig(fireballRecipe);
  const fireCore = fireRig.elements.find((el) => el.def.id === 'fireball-core');
  assert.ok(fireCore);
  const fireCoreMat = (fireCore.object as THREE.Mesh).material as THREE.MeshBasicNodeMaterial;
  assert.ok(fireCoreMat.positionNode !== null, 'Fireball core shell must apply GPU volumetric positionNode sculpting');
  assert.equal(fireCoreMat.blending, THREE.NormalBlending, 'Fireball volcanic core should use NormalBlending for dark-soot contrast');
  fireRig.dispose();

  // Arcane Tesla Coil batches all copper/iron/stone/insulator/pylon parts into <= 4 meshes + 3 live GPU Tesla arcs
  const teslaRecipe = getRecipeById('prop.tesla-coil');
  assert.ok(teslaRecipe);
  const teslaRig = buildEffectRig(teslaRecipe);
  assert.ok(
    teslaRig.elements[0].object.children.length <= 4,
    `Expected Tesla Coil prop host <= 4 batched meshes, got ${teslaRig.elements[0].object.children.length}`,
  );
  const teslaArcs = teslaRig.elements.filter((el) => el.ribbonGeometry !== null);
  assert.equal(teslaArcs.length, 3, 'Tesla Coil should build 3 live grounding discharge arcs');
  teslaRig.applyInstance(
    {
      id: 2,
      slug: teslaRecipe.slug,
      pack: 'orc-foundry',
      effect: teslaRecipe.id,
      anchor: teslaRecipe.anchor,
      position: { x: 0, y: 0, z: 0 },
      target: { x: 0, y: 0, z: 1.5 },
      bornAt: 0,
      durationSec: 2.6,
      seed: 202,
      cost: teslaRecipe.cost,
      priority: teslaRecipe.priority,
      style: createDefaultStyle(),
      flags: EVfxInstanceFlags.Active | EVfxInstanceFlags.Looping,
    },
    { seconds: 0.5, motion: 1, quality: EVfxQualityTier.High, intensityMultiplier: 1 },
  );
  assert.ok(teslaArcs.every((a) => a.hasCachedPath), 'All 3 Tesla arcs should anchor from brass crown to radial pylons');
  teslaRig.dispose();

  // Arc Lightning Ray builds 2 helical plasma beams (kinkEnabled = 2) + 1 primary core ray
  const rayRecipe = getRecipeById('spell.lightning-ray');
  assert.ok(rayRecipe);
  const rayRig = buildEffectRig(rayRecipe);
  const helicalRibbons = rayRig.elements.filter(
    (el) => el.ribbonUniforms !== null && el.ribbonUniforms.kinkEnabled.value > 1.5,
  );
  assert.equal(helicalRibbons.length, 2, 'Arc Lightning Ray should configure 2 helical spiral lightning beams');
  rayRig.dispose();
});
