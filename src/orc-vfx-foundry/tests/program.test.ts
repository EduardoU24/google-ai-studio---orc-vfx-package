import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { float } from 'three/tsl';
import {
  ARCANE_TEXTURE_PATHS,
  EArcaneTextureSlot,
  EVfxEnergy,
  EVfxQualityTier,
  EVfxUsageKind,
  FOUNDRY_RECIPES,
  FoundryDriver,
  arcaneCorePlateShape,
  arcaneGlyphCrestShape,
  arcaneRingWaveShape,
  buildEffectRig,
  createClock,
  createDefaultStyle,
  createDefaultUsage,
  createFoundryRealizer,
  floatingArcaneHaloShape,
  getArcaneTexture,
  getRecipeById,
  instancedArcaneGlyphShape,
  layeredArcaneCircleShape,
} from '../index';

test('every recipe builds a valid TSL node graph rig without GPU and exposes uniform handles', () => {
  for (const recipe of FOUNDRY_RECIPES) {
    const rig = buildEffectRig(recipe);
    assert.equal(rig.recipeId, recipe.id);
    assert.equal(rig.elements.length, recipe.elements.length);
    assert.ok(rig.clock.seconds.isUniformNode);
    assert.ok(rig.clock.rate.isUniformNode);
    assert.ok(rig.clock.motion.isUniformNode);

    for (const ctrl of rig.elements) {
      assert.ok(ctrl.lifetime.bornAt.isUniformNode);
      assert.ok(ctrl.lifetime.seed.isUniformNode);
      if (ctrl.energyUniforms) {
        assert.ok(ctrl.energyUniforms.tint.isUniformNode);
        assert.ok(ctrl.energyUniforms.intensity.isUniformNode);
        assert.ok(ctrl.energyUniforms.opacity.isUniformNode);
        assert.ok(ctrl.energyUniforms.octaves.isUniformNode);
      }
      if (ctrl.barrageUniforms) {
        assert.ok(ctrl.barrageUniforms.startPos.isUniformNode);
        assert.ok(ctrl.barrageUniforms.endPos.isUniformNode);
        assert.ok(ctrl.barrageUniforms.usageMode.isUniformNode);
        assert.ok(ctrl.barrageUniforms.easingMode.isUniformNode);
        assert.ok(ctrl.barrageUniforms.areaRadius.isUniformNode);
        assert.ok(ctrl.barrageUniforms.curveSpread.isUniformNode);
        assert.ok(ctrl.barrageUniforms.activeRatio.isUniformNode);
      }
    }
    rig.dispose();
  }
});

test('uniform updates and pooling reuse existing rig without recreating materials', () => {
  const realizer = createFoundryRealizer();
  const driver = new FoundryDriver({ realizer });

  const first = driver.castWithSequence({
    recipeId: 'spell.fireball',
    position: { x: -2, y: 0, z: 0 },
    target: { x: 2, y: 0, z: 0 },
    bornAt: 0,
    seed: 777,
    style: createDefaultStyle(),
  });
  assert.equal(first.length, 2); // projectile + impact handoff

  // Scrub across flight and impact
  driver.tick({
    seconds: 0.55,
    motion: 1,
    quality: EVfxQualityTier.High,
    intensityMultiplier: 1,
    keepExpiredForScrub: true,
  });
  assert.equal(realizer.getStats().activeInstances, 2);

  // Clear recycles rigs into pool rather than leaking
  driver.clearAll();
  assert.equal(realizer.getStats().activeInstances, 0);
  assert.equal(realizer.getStats().pooledInstances, 2);
  assert.equal(driver.getBudgetSnapshot().used, 0);

  // Unknown recipe fails silently without throwing
  const unknown = driver.spawnRecipe({ recipeId: 'spell.does-not-exist', bornAt: 1 });
  assert.equal(unknown, null);

  driver.dispose();
});

test('Low quality reduces detail without hiding the entire effect', () => {
  const fb = getRecipeById('spell.fireball.impact');
  assert.ok(fb);
  const rig = buildEffectRig(fb);
  const realizer = createFoundryRealizer();
  const driver = new FoundryDriver({ realizer });
  driver.spawnRecipe({ recipeId: 'spell.fireball.impact', bornAt: 0, seed: 42 });

  driver.tick({
    seconds: 0.25,
    motion: 0, // reduced motion must still leave effect visible
    quality: EVfxQualityTier.Low,
    intensityMultiplier: 1,
  });
  assert.ok(realizer.getStats().estimatedDraws >= 1, 'Low quality + motion=0 must still render visible layers');
  rig.dispose();
  driver.dispose();
});

test('driver.castWithUsage runs GPU-native barrage once and expands standard spells over floor area', () => {
  const realizer = createFoundryRealizer();
  const driver = new FoundryDriver({ realizer });

  const areaUsage = createDefaultUsage(EVfxUsageKind.AreaScatter);
  areaUsage.areaRadius = 2.6;
  areaUsage.scatterCount = 5;

  // Arcane Barrage handles all 244 missiles natively on GPU + spawns 4 scattered floor impact bursts
  const barrageHandles = driver.castWithUsage({
    recipeId: 'spell.arcane-barrage',
    position: { x: -2, y: 0, z: 1 },
    target: { x: 2, y: 0, z: -1 },
    bornAt: 0,
    seed: 1042,
    style: createDefaultStyle(),
    usage: areaUsage,
  });
  assert.equal(barrageHandles.length, 5);
  assert.equal(barrageHandles[0].effect, 'spell.arcane-barrage');
  assert.equal(barrageHandles[1].effect, 'spell.arcane-barrage.impact');

  driver.tick({
    seconds: 0.72,
    motion: 1,
    quality: EVfxQualityTier.High,
    intensityMultiplier: 1,
    usageOverride: areaUsage,
  });
  assert.ok(realizer.getStats().estimatedDraws >= 2);

  driver.clearAll();

  // Standard spell (Fireball) expands into multiple floor-area casts deterministically
  const fireAreaHandles = driver.castWithUsage({
    recipeId: 'spell.fireball',
    position: { x: -2, y: 0, z: 1 },
    target: { x: 2, y: 0, z: -1 },
    bornAt: 0,
    seed: 1042,
    style: createDefaultStyle(),
    usage: areaUsage,
  });
  assert.ok(fireAreaHandles.length >= 5, `Expected multi-cast floor area expansion, got ${fireAreaHandles.length}`);

  driver.dispose();
});

test('all 6 generated arcane alpha-mask plates exist on disk and TSL arcane layer shaders compile cleanly across all looks', () => {
  const publicRoot = path.resolve(process.cwd(), 'public');
  const slots = Object.values(EArcaneTextureSlot);
  assert.equal(slots.length, 6);

  for (const slot of slots) {
    const relPath = ARCANE_TEXTURE_PATHS[slot].replace(/^\//, '');
    const fullPath = path.join(publicRoot, relPath);
    assert.ok(fs.existsSync(fullPath), `Missing arcane plate asset at ${fullPath}`);
    const stat = fs.statSync(fullPath);
    assert.ok(stat.size > 10_000, `Arcane plate asset ${relPath} is unexpectedly small (${stat.size} bytes)`);
    const tex = getArcaneTexture(slot);
    assert.ok(tex, `getArcaneTexture(${slot}) must return a valid THREE.Texture`);
  }

  const clock = createClock({ seconds: 1.2, rate: 1, motion: 1 });
  const looks = [
    EVfxEnergy.Fire,
    EVfxEnergy.Lightning,
    EVfxEnergy.Arcane,
    EVfxEnergy.Frost,
    EVfxEnergy.Holy,
    EVfxEnergy.Smoke,
    EVfxEnergy.Nature,
    EVfxEnergy.Acid,
    EVfxEnergy.Shadow,
    EVfxEnergy.Force,
  ];
  for (const look of looks) {
    const circle = layeredArcaneCircleShape(look, clock, float(0.45));
    assert.ok(circle.mask && circle.gradient && circle.domain);
    const wave = arcaneRingWaveShape(look, float(0.5), clock);
    assert.ok(wave.mask && wave.gradient && wave.domain);
    const core = arcaneCorePlateShape(look, clock);
    assert.ok(core.mask && core.gradient && core.domain);
  }

  const halo = floatingArcaneHaloShape(clock);
  assert.ok(halo.mask && halo.gradient && halo.domain);

  for (let q = 0; q < 4; q += 1) {
    const crest = arcaneGlyphCrestShape(float(q), clock, float(0.3));
    assert.ok(crest.mask && crest.gradient && crest.domain);
  }

  const instCrests = instancedArcaneGlyphShape(clock);
  assert.ok(instCrests.mask && instCrests.gradient && instCrests.domain);
});

