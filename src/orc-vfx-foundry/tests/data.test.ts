import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  EVfxEnergy,
  EVfxRecipeCategory,
  EVfxRole,
  FOUNDRY_ENTRIES,
  FOUNDRY_PACK_ID,
  FOUNDRY_RECIPES,
  FOUNDRY_SEQUENCES,
  RETIRED_SLUG_COMPATIBILITY,
  getEntryBySlug,
  getRecipeById,
  validateCatalog,
} from '../index';

test('catalog passes integrity validation with zero issues', () => {
  const result = validateCatalog();
  assert.equal(result.issues.length, 0, JSON.stringify(result.issues, null, 2));
  assert.equal(result.validCount, FOUNDRY_RECIPES.length);
});

test('all 22 spells, 6 impacts, and 11 props exist as data-driven recipes', () => {
  const spells = FOUNDRY_RECIPES.filter((r) => r.category === EVfxRecipeCategory.Spell);
  const impacts = FOUNDRY_RECIPES.filter((r) => r.category === EVfxRecipeCategory.Impact);
  const props = FOUNDRY_RECIPES.filter((r) => r.category === EVfxRecipeCategory.Prop);

  assert.equal(spells.length, 22);
  assert.equal(impacts.length, 6);
  assert.equal(props.length, 11);
  assert.equal(FOUNDRY_ENTRIES.length, FOUNDRY_RECIPES.length);

  const barrage = getRecipeById('spell.arcane-barrage');
  assert.ok(barrage, 'spell.arcane-barrage recipe must exist');
  const barrageLayers = barrage.elements.filter((el) => el.role === EVfxRole.BezierBarrage);
  assert.equal(barrageLayers.length, 2);
  const totalMissiles = barrageLayers.reduce((sum, el) => sum + el.count, 0);
  assert.ok(totalMissiles >= 200, `Expected hundreds of missiles, got ${totalMissiles}`);
  assert.ok(barrage.peakDraws <= 6);

  const lightningRay = getRecipeById('spell.lightning-ray');
  assert.ok(lightningRay, 'spell.lightning-ray recipe must exist');
  assert.equal(lightningRay.elements.filter((el) => el.role === EVfxRole.Ribbon).length, 3);
  assert.ok(lightningRay.peakDraws <= 6);

  const teslaCoil = getRecipeById('prop.tesla-coil');
  assert.ok(teslaCoil, 'prop.tesla-coil recipe must exist');
  assert.equal(teslaCoil.elements.filter((el) => el.role === EVfxRole.Ribbon).length, 3);
  assert.ok(teslaCoil.peakDraws <= 5);
});

test('all 10 energy looks are preserved in enum order 0..9', () => {
  assert.equal(EVfxEnergy.Fire, 0);
  assert.equal(EVfxEnergy.Lightning, 1);
  assert.equal(EVfxEnergy.Arcane, 2);
  assert.equal(EVfxEnergy.Frost, 3);
  assert.equal(EVfxEnergy.Holy, 4);
  assert.equal(EVfxEnergy.Smoke, 5);
  assert.equal(EVfxEnergy.Nature, 6);
  assert.equal(EVfxEnergy.Acid, 7);
  assert.equal(EVfxEnergy.Shadow, 8);
  assert.equal(EVfxEnergy.Force, 9);
});

test('every new entry uses pack orc-foundry, fx.* namespace, 6 locales, and does not collide with existing 30 slugs', () => {
  const existingPath = path.resolve(process.cwd(), 'src/orc-vfx-foundry/data/existing-entries.json');
  const existing = JSON.parse(fs.readFileSync(existingPath, 'utf8')) as Array<{ slug: string; pack: string }>;
  assert.equal(existing.length, 30);

  const existingSlugs = new Set(existing.map((e) => e.slug));
  for (const entry of FOUNDRY_ENTRIES) {
    assert.equal(entry.pack, FOUNDRY_PACK_ID);
    assert.ok(entry.slug.startsWith('fx.'), `Entry slug ${entry.slug} must start with fx.`);
    assert.ok(!existingSlugs.has(entry.slug), `Entry slug ${entry.slug} collides with existing ORC slug`);
    for (const loc of ['en', 'es', 'de', 'fr', 'zh', 'jp'] as const) {
      assert.ok(entry.name[loc].length > 0, `Missing name.${loc} on ${entry.slug}`);
      assert.ok(entry.desc[loc].length > 0, `Missing desc.${loc} on ${entry.slug}`);
    }
    assert.ok(getRecipeById(entry.effect), `Entry ${entry.slug} references missing recipe ${entry.effect}`);
  }
});

test('all sequence steps and compatibility mappings reference valid recipes and entries', () => {
  for (const seq of FOUNDRY_SEQUENCES) {
    assert.ok(seq.steps.length >= 2);
    for (const step of seq.steps) {
      assert.ok(getRecipeById(step.recipeId), `Sequence ${seq.id} missing recipe ${step.recipeId}`);
    }
  }

  assert.equal(RETIRED_SLUG_COMPATIBILITY.length, 11);
  for (const map of RETIRED_SLUG_COMPATIBILITY) {
    assert.ok(getRecipeById(map.suggestedRecipeId), `Compatibility missing recipe ${map.suggestedRecipeId}`);
    assert.ok(getEntryBySlug(map.suggestedEntrySlug), `Compatibility missing entry ${map.suggestedEntrySlug}`);
  }
});
