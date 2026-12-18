import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three/webgpu';
import {
  EVfxTextureSlot,
  VFX_TEXTURE_PATHS,
  disposeVfxTextures,
  getPropMetalTexture,
  getPropStoneTexture,
  getVfxBeamStreakTexture,
  getVfxGroundCraterTexture,
  getVfxImpactBurstTexture,
  getVfxPlasmaTexture,
  getVfxPyroTexture,
  getVfxShockwaveRingTexture,
  getVfxSmokeAtlasTexture,
  getVfxSparkAtlasTexture,
  preloadVfxTextures,
} from '../nodes/vfxTextures';
import { getShowcasePbrPack } from '../showcase/pbrTextures';

const EXPECTED_PUBLIC_TEXTURES = [
  'cobblestone-wet.jpg',
  'moss-earth.jpg',
  'medieval-stone.jpg',
  'aged-metal-armor.jpg',
  'vfx-pyro-noise.jpg',
  'vfx-plasma-caustic.jpg',
  'vfx-impact-burst.jpg',
  'vfx-shockwave-ring.jpg',
  'vfx-ground-crater.jpg',
  'vfx-smoke-atlas.jpg',
  'vfx-spark-atlas.jpg',
  'vfx-beam-streak.jpg',
];

test('all 12 high-resolution AAA VFX and PBR texture plates exist in public/assets/textures', () => {
  const texDir = path.resolve(process.cwd(), 'public/assets/textures');
  for (const file of EXPECTED_PUBLIC_TEXTURES) {
    const fullPath = path.join(texDir, file);
    assert.ok(fs.existsSync(fullPath), `Missing texture asset: public/assets/textures/${file}`);
    const stat = fs.statSync(fullPath);
    assert.ok(stat.size > 100_000, `Texture asset ${file} unexpectedly small (${stat.size} bytes)`);
  }
});

test('vfxTextures loader maps all 10 slots cleanly and falls back safely in headless Node', () => {
  const slots = Object.values(EVfxTextureSlot);
  assert.strictEqual(slots.length, 10, 'Expected 10 VFX/prop texture slots');

  for (const slot of slots) {
    const rel = VFX_TEXTURE_PATHS[slot].replace(/^\//, '');
    const full = path.resolve(process.cwd(), 'public', rel);
    assert.ok(fs.existsSync(full), `VFX texture slot ${slot} path missing: ${rel}`);
  }

  preloadVfxTextures();
  const pyro = getVfxPyroTexture();
  const plasma = getVfxPlasmaTexture();
  const impactBurst = getVfxImpactBurstTexture();
  const shockwaveRing = getVfxShockwaveRingTexture();
  const groundCrater = getVfxGroundCraterTexture();
  const smokeAtlas = getVfxSmokeAtlasTexture();
  const sparkAtlas = getVfxSparkAtlasTexture();
  const beamStreak = getVfxBeamStreakTexture();
  const stone = getPropStoneTexture();
  const metal = getPropMetalTexture();

  assert.strictEqual(pyro, getVfxPyroTexture(), 'pyro texture should be cached singleton');
  assert.strictEqual(plasma, getVfxPlasmaTexture(), 'plasma texture should be cached singleton');
  assert.strictEqual(impactBurst, getVfxImpactBurstTexture(), 'impactBurst should be cached singleton');
  assert.strictEqual(shockwaveRing, getVfxShockwaveRingTexture(), 'shockwaveRing should be cached singleton');
  assert.strictEqual(groundCrater, getVfxGroundCraterTexture(), 'groundCrater should be cached singleton');
  assert.strictEqual(smokeAtlas, getVfxSmokeAtlasTexture(), 'smokeAtlas should be cached singleton');
  assert.strictEqual(sparkAtlas, getVfxSparkAtlasTexture(), 'sparkAtlas should be cached singleton');
  assert.strictEqual(beamStreak, getVfxBeamStreakTexture(), 'beamStreak should be cached singleton');

  const uniqueTextures = new Set([
    pyro,
    plasma,
    impactBurst,
    shockwaveRing,
    groundCrater,
    smokeAtlas,
    sparkAtlas,
    beamStreak,
    stone,
    metal,
  ]);
  assert.strictEqual(uniqueTextures.size, 10, 'All 10 texture slots should resolve to distinct Texture instances');

  disposeVfxTextures();
});

test('showcase PBR pack initializes all 8 map sets safely in headless Node', () => {
  const pack = getShowcasePbrPack();
  assert.ok(pack.cobble.albedo && pack.cobble.normal && pack.cobble.roughness);
  assert.ok(pack.moss.albedo && pack.moss.normal && pack.moss.roughness);
  assert.ok(pack.stone.albedo && pack.stone.normal && pack.stone.roughness);
  assert.ok(pack.metal.albedo && pack.metal.normal && pack.metal.roughness);
  assert.ok(pack.timber.albedo && pack.timber.normal && pack.timber.roughness);
  assert.ok(pack.slateRoof.albedo && pack.slateRoof.normal && pack.slateRoof.roughness);
  assert.ok(pack.plaster.albedo && pack.plaster.normal && pack.plaster.roughness);
  assert.ok(pack.fabric.albedo && pack.fabric.normal && pack.fabric.roughness);
  assert.ok(pack.groundMacroMask);
});

test('VFX shader modules sample all dedicated AAA texture plates instead of raw math shapes', () => {
  const energyContent = fs.readFileSync(
    path.resolve(process.cwd(), 'src/orc-vfx-foundry/nodes/energy.ts'),
    'utf8',
  );
  assert.ok(!/\bcelBand\b/.test(energyContent), 'celBand should not be used in AAA volumetric energy compositor');
  assert.ok(/getVfxPyroTexture/.test(energyContent), 'energy.ts should sample pyro turbulence texture');
  assert.ok(/getVfxPlasmaTexture/.test(energyContent), 'energy.ts should sample plasma caustic texture');

  const shapesContent = fs.readFileSync(
    path.resolve(process.cwd(), 'src/orc-vfx-foundry/nodes/shapes.ts'),
    'utf8',
  );
  assert.ok(/getVfxImpactBurstTexture/.test(shapesContent), 'shapes.ts should sample impact burst plate');
  assert.ok(/getVfxShockwaveRingTexture/.test(shapesContent), 'shapes.ts should sample shockwave ring plate');
  assert.ok(/getVfxGroundCraterTexture/.test(shapesContent), 'shapes.ts should sample ground crater plate');
  assert.ok(/getVfxSmokeAtlasTexture/.test(shapesContent), 'shapes.ts should sample 2x2 smoke/fire atlas');
  assert.ok(/getVfxSparkAtlasTexture/.test(shapesContent), 'shapes.ts should sample 2x2 combat spark atlas');
  assert.ok(/getVfxBeamStreakTexture/.test(shapesContent), 'shapes.ts should sample beam streak texture');

  const ribbonContent = fs.readFileSync(
    path.resolve(process.cwd(), 'src/orc-vfx-foundry/nodes/ribbon.ts'),
    'utf8',
  );
  assert.ok(/getVfxBeamStreakTexture/.test(ribbonContent), 'ribbon.ts should sample beam streak texture');

  const bezierContent = fs.readFileSync(
    path.resolve(process.cwd(), 'src/orc-vfx-foundry/nodes/bezier.ts'),
    'utf8',
  );
  assert.ok(/getVfxBeamStreakTexture/.test(bezierContent), 'bezier.ts should sample beam streak texture');
  assert.ok(/sampleFlipbook4x4/.test(shapesContent), 'shapes.ts should use 4x4 crossfading Houdini flipbook sampler');
});

test('4x4 Houdini flipbook cell indexing maps top-left frame 0 through bottom-right frame 15 with clamping', async () => {
  const { computeFlipbook4x4Cell } = await import('../nodes/shapes');
  assert.deepStrictEqual(computeFlipbook4x4Cell(0), { col: 0, rowFromBottom: 3 });
  assert.deepStrictEqual(computeFlipbook4x4Cell(3), { col: 3, rowFromBottom: 3 });
  assert.deepStrictEqual(computeFlipbook4x4Cell(5), { col: 1, rowFromBottom: 2 });
  assert.deepStrictEqual(computeFlipbook4x4Cell(15), { col: 3, rowFromBottom: 0 });
  assert.deepStrictEqual(computeFlipbook4x4Cell(-4), { col: 0, rowFromBottom: 3 });
  assert.deepStrictEqual(computeFlipbook4x4Cell(99), { col: 3, rowFromBottom: 0 });
});

test('Fireball & elemental overhaul: FrontSide core, synchronized trail head, Pre-VFX & Post-VFX crater/smoke', async () => {
  const {
    EVfxAnchorKind,
    EVfxDecalShape,
    EVfxElementFlags,
    EVfxEnergy,
    EVfxInstanceFlags,
    EVfxQualityTier,
    EVfxRole,
    FOUNDRY_PACK_ID,
    buildEffectRig,
    createDefaultStyle,
    getRecipeById,
  } = await import('../index');

  const fireball = getRecipeById('spell.fireball');
  assert.ok(fireball, 'spell.fireball should exist');
  assert.strictEqual(fireball.peakDraws, 6);

  // Pre-VFX elements at caster origin
  const preCharge = fireball.elements.find((e) => e.id === 'fireball-pre-charge');
  const preRing = fireball.elements.find((e) => e.id === 'fireball-pre-ring');
  assert.ok(preCharge && (preCharge.flags & EVfxElementFlags.AtOrigin) !== 0);
  assert.ok(
    preRing &&
      preRing.role === EVfxRole.RingWave &&
      (preRing.flags & EVfxElementFlags.VerticalDisc) !== 0,
  );

  // Solid spherical core (non-additive) + outer additive mantle
  const coreDef = fireball.elements.find((e) => e.id === 'fireball-core');
  assert.ok(coreDef && (coreDef.flags & EVfxElementFlags.Additive) === 0);
  assert.strictEqual(coreDef.scale.x, coreDef.scale.z, 'Fireball core should preserve a true spherical ball silhouette');

  const rig = buildEffectRig(fireball);
  const coreCtrl = rig.elements.find((c) => c.def.id === 'fireball-core');
  const trailCtrl = rig.elements.find((c) => c.def.id === 'fireball-trail');
  assert.ok(coreCtrl && trailCtrl && trailCtrl.ribbonUniforms);

  const coreMat = (coreCtrl.object as THREE.Mesh).material as THREE.Material;
  assert.strictEqual(coreMat.side, THREE.FrontSide, 'Non-additive fireball core must use FrontSide to prevent backface sorting artifacts');

  const instance = {
    id: 1,
    slug: fireball.slug,
    pack: FOUNDRY_PACK_ID,
    effect: fireball.id,
    anchor: EVfxAnchorKind.Between,
    bornAt: 0,
    durationSec: fireball.durationMs / 1000,
    position: { x: -3.5, y: 0, z: 0 },
    target: { x: 3.5, y: 0, z: 0 },
    style: createDefaultStyle(),
    seed: 42,
    cost: fireball.cost,
    priority: fireball.priority,
    flags: EVfxInstanceFlags.Active,
  };

  // Mid-flight at t = 0.64s: flight is [0.12*1.36=0.1632s .. 0.82*1.36=1.1152s], so projProgress ~= 0.50
  rig.applyInstance(instance, {
    seconds: 0.64,
    motion: 1,
    quality: EVfxQualityTier.High,
    intensityMultiplier: 1,
  });
  const expectedMid = (0.64 - 0.12 * 1.36) / (0.7 * 1.36);
  assert.ok(
    Math.abs(trailCtrl.ribbonUniforms.head.value - expectedMid) < 0.01,
    `Ribbon head (${trailCtrl.ribbonUniforms.head.value}) must lock 1:1 to projectile progress (${expectedMid})`,
  );
  assert.ok(trailCtrl.ribbonUniforms.head.value <= 1.0, 'Ribbon head must never poke ahead of target');

  // Post-impact linger at t = 1.28s: head stays pinned at 1.0 while tailLength smoothly contracts
  rig.applyInstance(instance, {
    seconds: 1.28,
    motion: 1,
    quality: EVfxQualityTier.High,
    intensityMultiplier: 1,
  });
  assert.strictEqual(trailCtrl.ribbonUniforms.head.value, 1.0);
  assert.ok(
    trailCtrl.ribbonUniforms.tailLength.value < 0.3,
    `Ribbon tail should contract cleanly after impact (got ${trailCtrl.ribbonUniforms.tailLength.value})`,
  );
  rig.dispose();

  // Verify Post-VFX fireball impact includes shattered crater + billowing smoke cloud sparks
  const impact = getRecipeById('spell.fireball.impact');
  assert.ok(impact && impact.peakDraws === 6);
  const crater = impact.elements.find((e) => e.id === 'impact-crater');
  const smoke = impact.elements.find((e) => e.id === 'impact-smoke');
  assert.ok(crater && crater.role === EVfxRole.GroundDecal && crater.decalShape === EVfxDecalShape.Circle);
  assert.ok(smoke && smoke.role === EVfxRole.InstancedSparks && smoke.look === EVfxEnergy.Smoke);
});

