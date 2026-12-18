import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import * as THREE from 'three/webgpu';
import {
  DEFAULT_RENDER_SETTINGS,
  EToneMappingPreset,
  EWeatherPreset,
  clampRenderSettings,
  ev100ToExposure,
  evaluateDynamicSpellLightState,
  getWeatherParameters,
  resolveImpactElementColor,
} from '../showcase/engineConfig';
import {
  CameraShakeController,
  createDebrisSimulationState,
  createImpactDebrisSystem,
  spawnDebrisBurst,
  stepDebrisBodies,
} from '../showcase/ImpactDebrisSystem';
import { createGpuParticleEngine } from '../showcase/GpuParticleEngine';
import { createAtmosphereWaterFoliage } from '../showcase/AtmosphereWaterFoliage';
import { mapToneMappingPreset } from '../showcase/PostProcessPipeline';

test('engineConfig: EV100 exposure conversion is monotonic and clamped', () => {
  const low = ev100ToExposure(-1.5);
  const mid = ev100ToExposure(0.0);
  const high = ev100ToExposure(1.5);
  assert.ok(low < mid && mid < high, 'exposure must increase monotonically with EV');
  assert.ok(Math.abs(mid - 1.15) < 1e-6, 'EV 0 maps to nominal 1.15 exposure');
  assert.equal(ev100ToExposure(-99), ev100ToExposure(-2.0), 'extreme negative EV clamps cleanly');
  assert.equal(ev100ToExposure(99), ev100ToExposure(2.0), 'extreme positive EV clamps cleanly');
});

test('engineConfig: weather presets expose distinct physical atmosphere, wind & wetness parameters', () => {
  const clear = getWeatherParameters(EWeatherPreset.ClearNight);
  const rain = getWeatherParameters(EWeatherPreset.StormRain);
  const snow = getWeatherParameters(EWeatherPreset.BlizzardSnow);
  const ember = getWeatherParameters(EWeatherPreset.EmberAsh);

  assert.ok(rain.wetness > clear.wetness, 'storm rain increases surface wetness over clear night');
  assert.ok(rain.rainRippleStrength > clear.rainRippleStrength, 'storm rain drives stronger puddle ripples');
  assert.ok(rain.particleGravity < -10, 'storm rain drops fall rapidly under gravity');
  assert.ok(snow.snowAccumulation > 0.5, 'blizzard accumulates snow on stone and grass');
  assert.ok(ember.particleGravity > 0, 'ember ash rises thermally');
});

test('engineConfig: clampRenderSettings bounds sliders and maps tone mapping presets', () => {
  const clamped = clampRenderSettings({
    ...DEFAULT_RENDER_SETTINGS,
    exposureEv: 9,
    whiteBalance: -5,
    saturation: 4,
    bloomStrength: -2,
    resolutionScale: 3,
  });
  assert.equal(clamped.exposureEv, 1.5);
  assert.equal(clamped.whiteBalance, -1.0);
  assert.equal(clamped.saturation, 1.45);
  assert.equal(clamped.bloomStrength, 0.0);
  assert.equal(clamped.resolutionScale, 1.25);

  assert.equal(mapToneMappingPreset(EToneMappingPreset.ACES), THREE.ACESFilmicToneMapping);
  assert.equal(mapToneMappingPreset(EToneMappingPreset.AgX), THREE.AgXToneMapping);
  assert.equal(mapToneMappingPreset(EToneMappingPreset.Neutral), THREE.NeutralToneMapping);
  assert.equal(resolveImpactElementColor('spell.fireball'), 0xff6e1c);
  assert.equal(resolveImpactElementColor('spell.frost-nova'), 0x58d4ff);
  assert.equal(resolveImpactElementColor('spell.lightning-bolt'), 0x7cb8ff);
});

test('ImpactDebrisSystem: deterministic rigid-body gravity, ground bounce restitution & expiration', () => {
  const stateA = createDebrisSimulationState(32);
  const stateB = createDebrisSimulationState(32);

  spawnDebrisBurst(stateA, 2.0, 0.2, -0.8, 1042, 16, 1.0);
  spawnDebrisBurst(stateB, 2.0, 0.2, -0.8, 1042, 16, 1.0);

  // Deterministic reproducibility
  assert.equal(stateA.bodies[0].vx, stateB.bodies[0].vx);
  assert.equal(stateA.bodies[0].vy, stateB.bodies[0].vy);

  // Step through 1.4 seconds of ballistic flight & ground bouncing
  let totalBounces = 0;
  for (let i = 0; i < 70; i += 1) {
    stepDebrisBodies(stateA, 0.02);
  }
  for (const b of stateA.bodies) {
    if (b.bounces > 0) totalBounces += b.bounces;
    if (b.active) {
      assert.ok(b.py >= 0.055, 'debris never tunnels below ground plane');
    }
  }
  assert.ok(totalBounces > 0, 'fracture shards bounce off courtyard ground with restitution');

  // Step past max lifetime (2.8s) -> all shards expire cleanly
  for (let i = 0; i < 120; i += 1) {
    stepDebrisBodies(stateA, 0.025);
  }
  assert.equal(stateA.activeCount, 0, 'all debris shards expire cleanly after lifetime');
  assert.equal(stateA.heatGlow, 0, 'fracture crack emissive glow cools down to zero');
});

test('CameraShakeController: trauma produces finite offset and decays back to zero', () => {
  const shake = new CameraShakeController();
  assert.deepEqual(shake.step(0.016), { x: 0, y: 0, z: 0 });

  shake.addTrauma(0.8);
  assert.ok(shake.getTrauma() > 0.4);
  const peak = shake.step(0.016);
  assert.ok(Math.hypot(peak.x, peak.y, peak.z) > 0, 'trauma produces non-zero shake offset');

  for (let i = 0; i < 150; i += 1) {
    shake.step(0.02);
  }
  assert.equal(shake.getTrauma(), 0, 'trauma decays completely to zero');
  assert.deepEqual(shake.getOffset(), { x: 0, y: 0, z: 0 });

  shake.addTrauma(0.9);
  shake.setEnabled(false);
  assert.equal(shake.getTrauma(), 0, 'disabling shake resets residual trauma immediately');
});

test('Showcase AAA engine subsystems initialize, toggle, update, and dispose cleanly in headless Node', () => {
  const scene = new THREE.Scene();

  const gpuParticles = createGpuParticleEngine(scene, 256);
  const debris = createImpactDebrisSystem(scene);
  const atmosphere = createAtmosphereWaterFoliage(scene);

  assert.equal(gpuParticles.count, 256);
  assert.ok(atmosphere.grassMesh.count > 400, 'scattered instanced grass tufts mounted');

  gpuParticles.setWeather(EWeatherPreset.StormRain);
  gpuParticles.setCasterVortex(-2, 1.2, 1, 1.0);
  gpuParticles.triggerImpactBlast(2, 0.4, -0.8, 0xff6e1c, 1.2);
  gpuParticles.update(null, 0.016, 1.0, true);
  gpuParticles.setEnabled(false);
  assert.equal(gpuParticles.mesh.visible, false);

  debris.triggerImpact(2, 0.2, -0.8, 0xff6e1c, 42, 1.0);
  debris.update(0.02);
  assert.ok(debris.mesh.count > 0, 'active debris instances written into InstancedMesh');
  debris.clear();
  assert.equal(debris.mesh.count, 0);

  atmosphere.setWeather(EWeatherPreset.BlizzardSnow);
  atmosphere.triggerSpellShockwave(2, -0.8, 1.2);
  atmosphere.update(1.5, 0.016);
  atmosphere.setWaterEnabled(false);
  atmosphere.setFoliageEnabled(false);
  atmosphere.setVolumetricSkyEnabled(false);
  assert.equal(atmosphere.waterGroup.visible, false);
  assert.equal(atmosphere.grassMesh.visible, false);
  assert.equal(atmosphere.skyMesh.visible, false);

  gpuParticles.dispose();
  debris.dispose();
  atmosphere.dispose();
});

test('evaluateDynamicSpellLightState drives cast anticipation, traveling projectile arc, impact detonation, and looping props', () => {
  const base = {
    recipeId: 'spell.fireball',
    isLoopProp: false,
    isBetween: true,
    hasImpact: true,
    anticipationSec: 0.35,
    impactSec: 1.05,
    arcHeight: 1.4,
    casterX: -3.2,
    casterZ: 0.4,
    targetX: 3.2,
    targetZ: -0.4,
    transportSec: 2.0,
    motion: 1.0,
    intensityMul: 1.0,
  };

  // During anticipation: cast light ramps up, projectile & impact are still 0
  const earlyCast = evaluateDynamicSpellLightState({ ...base, elapsedSec: 0.05 });
  const lateCast = evaluateDynamicSpellLightState({ ...base, elapsedSec: 0.32 });
  assert.equal(earlyCast.colorHex, 0xff6e1c);
  assert.ok(lateCast.castIntensity > earlyCast.castIntensity, 'cast light ramps during anticipation');
  assert.equal(lateCast.projectileIntensity, 0);
  assert.equal(lateCast.impactIntensity, 0);

  // Mid-flight: projectile sweeps across midpoint above ground
  const midFlight = evaluateDynamicSpellLightState({ ...base, elapsedSec: 0.7 });
  assert.ok(midFlight.projectileIntensity > 10, 'mid-flight projectile emits strong dynamic light');
  assert.ok(Math.abs(midFlight.projectileX) < 0.05, 'mid-flight projectile X crosses midpoint');
  assert.ok(midFlight.projectileY > 1.5, 'mid-flight projectile rises along quadratic arc');
  assert.equal(midFlight.impactIntensity, 0);

  // Impact detonation: intense flash that decays exponentially
  const impactPeak = evaluateDynamicSpellLightState({ ...base, elapsedSec: 1.09 });
  const impactTail = evaluateDynamicSpellLightState({ ...base, elapsedSec: 1.85 });
  assert.ok(impactPeak.impactIntensity > 15, 'impact detonation produces HDR flash');
  assert.ok(impactTail.impactIntensity < impactPeak.impactIntensity * 0.25, 'impact flash decays over time');
  assert.equal(impactPeak.impactX, 3.2);

  // Looping prop emits continuous anchor glow without cast/projectile lights
  const loopProp = evaluateDynamicSpellLightState({
    ...base,
    recipeId: 'prop.tesla-coil',
    isLoopProp: true,
    elapsedSec: 0.1,
  });
  assert.equal(loopProp.colorHex, 0x7cb8ff);
  assert.equal(loopProp.castIntensity, 0);
  assert.equal(loopProp.projectileIntensity, 0);
  assert.ok(loopProp.impactIntensity > 8, 'looping prop sustains active ambient point light');
});

test('PostProcessPipeline applies FXAA after renderOutput with outputColorTransform disabled and half-res bloom', () => {
  const pipelineSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/orc-vfx-foundry/showcase/PostProcessPipeline.ts'),
    'utf8',
  );
  assert.ok(/renderOutput\s*\(/.test(pipelineSrc), 'PostProcessPipeline must run renderOutput before FXAA');
  assert.ok(/outputColorTransform\s*=\s*false/.test(pipelineSrc), 'PostProcessPipeline must disable automatic outputColorTransform when FXAA runs post-renderOutput');
  assert.ok(/setResolutionScale\s*\(\s*0\.5\s*\)/.test(pipelineSrc), 'PostProcessPipeline must configure half-resolution multi-scale HDR bloom');
});
