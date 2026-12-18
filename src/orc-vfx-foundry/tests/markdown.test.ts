import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  EVfxElementFlags,
  EVfxRole,
  EVfxUsageKind,
  clearRecipeOverride,
  createDefaultUsage,
  describeRecipeControls,
  getAllRecipes,
  getRecipeAnticipationMs,
  getRecipeById,
  hasRecipeOverride,
  parseRecipeFromMarkdown,
  registerRecipeOverride,
  resolveCasterSigil,
  serializeCatalogToMarkdown,
  serializeRecipeToMarkdown,
} from '../index';

test('every recipe round-trips losslessly through Markdown serialization', () => {
  const recipes = getAllRecipes();
  assert.ok(recipes.length >= 35, 'expected full catalog of recipes');

  for (const recipe of recipes) {
    const md = serializeRecipeToMarkdown(recipe);
    assert.ok(md.startsWith('---\n'), `expected YAML frontmatter for ${recipe.id}`);
    assert.ok(md.includes('## Elements'), `expected Elements section for ${recipe.id}`);

    const parsed = parseRecipeFromMarkdown(md);
    assert.deepEqual(
      parsed.errors,
      [],
      `unexpected parse errors for ${recipe.id}: ${parsed.errors.join('; ')}`,
    );
    assert.ok(parsed.recipe, `expected parsed recipe for ${recipe.id}`);
    assert.deepEqual(parsed.recipe, recipe, `round-trip mismatch for ${recipe.id}`);
  }
});

test('catalog markdown serializer includes every recipe id', () => {
  const sample = getAllRecipes().slice(0, 3);
  const catalogMd = serializeCatalogToMarkdown(sample);
  for (const r of sample) {
    assert.ok(catalogMd.includes(`id: ${r.id}`));
  }
});

test('malformed Markdown returns structured validation errors', () => {
  const missingFrontmatter = parseRecipeFromMarkdown('# Not a recipe');
  assert.equal(missingFrontmatter.recipe, null);
  assert.ok(missingFrontmatter.errors.length > 0);

  const missingElements = parseRecipeFromMarkdown('---\nid: spell.empty\nname: Empty\n---\n');
  assert.equal(missingElements.recipe, null);
  assert.ok(missingElements.errors.some((e) => e.toLowerCase().includes('element')));
});

test('describeRecipeControls derives controls strictly from serialized recipe data', () => {
  const usage = createDefaultUsage();

  const brazier = getRecipeById('prop.brazier')!;
  const brazierGroups = describeRecipeControls(brazier, usage);
  const brazierIds = brazierGroups.flatMap((g) => g.controls.map((c) => c.id));
  assert.ok(!brazierIds.includes('recipe.anticipationMs'), 'props must not have cast anticipation');
  assert.ok(!brazierIds.includes('usage.kind'), 'props must not emit spatial usage controls');

  const barrage = getRecipeById('spell.arcane-barrage')!;
  const barrageGroups = describeRecipeControls(barrage, {
    ...usage,
    kind: EVfxUsageKind.OriginSpiral,
  });
  const barrageIds = barrageGroups.flatMap((g) => g.controls.map((c) => c.id));
  assert.ok(barrageIds.includes('recipe.anticipationMs'));
  assert.ok(barrageIds.includes('usage.easing'));
  assert.ok(barrageIds.includes('usage.originSpread'));
  assert.ok(barrageIds.includes('usage.curveSpread'));
  assert.ok(barrageIds.includes('usage.spiralTurns'));

  const fireball = getRecipeById('spell.fireball')!;
  const fireballGroups = describeRecipeControls(fireball, usage);
  const fireballIds = fireballGroups.flatMap((g) => g.controls.map((c) => c.id));
  assert.ok(fireballIds.includes('recipe.anticipationMs'));
  assert.ok(fireballIds.includes('recipe.arcHeight'));
  assert.ok(!fireballIds.includes('usage.originSpread'), 'fireball has no Bezier barrage');
});

test('anticipation timing and caster floor sigils are decoupled from spell VFX recipes', () => {
  const barrage = getRecipeById('spell.arcane-barrage')!;
  assert.ok(getRecipeAnticipationMs(barrage) >= 500, 'barrage should have anticipation window');

  const bakedOriginDecals = barrage.elements.filter(
    (el) => el.role === EVfxRole.GroundDecal && (el.flags & EVfxElementFlags.AtOrigin) !== 0,
  );
  assert.equal(
    bakedOriginDecals.length,
    0,
    'caster floor sigil must not be baked inside spell.arcane-barrage recipe elements',
  );

  const sigil = resolveCasterSigil(barrage);
  assert.ok(sigil !== null, 'spell must map to a stage-owned caster sigil');
  assert.equal(sigil.look, barrage.primaryLook);

  const impact = getRecipeById('spell.fireball.impact')!;
  assert.equal(getRecipeAnticipationMs(impact), 0);

  const brazier = getRecipeById('prop.brazier')!;
  assert.equal(getRecipeAnticipationMs(brazier), 0);
  assert.equal(resolveCasterSigil(brazier), null);
});

test('live recipe override registry hot-swaps and restores recipes cleanly', () => {
  const original = getRecipeById('spell.fireball')!;
  const modified = { ...original, arcHeight: 2.75 };
  registerRecipeOverride(modified);
  assert.equal(hasRecipeOverride('spell.fireball'), true);
  assert.equal(getRecipeById('spell.fireball')?.arcHeight, 2.75);

  clearRecipeOverride('spell.fireball');
  assert.equal(hasRecipeOverride('spell.fireball'), false);
  assert.equal(getRecipeById('spell.fireball')?.arcHeight, original.arcHeight);
});

test('public AGENTS.md and package AGENTS.md are published, synced, and declare OpenRollClient terms', () => {
  const pkgAgents = fs.readFileSync(
    path.resolve('src/orc-vfx-foundry/AGENTS.md'),
    'utf8',
  );
  const pubAgents = fs.readFileSync(path.resolve('public/AGENTS.md'), 'utf8');
  assert.equal(pkgAgents, pubAgents, 'public/AGENTS.md and package AGENTS.md must stay synced');
  assert.ok(pubAgents.includes('openrollclient.com'));
  assert.ok(pubAgents.includes('openrollclient.com/privacy'));
  assert.ok(/non-commercial/i.test(pubAgents));
  assert.ok(/OpenRollClient License/i.test(pubAgents));
});
