/**
 * APP-ONLY SHOWCASE MODULE — DO NOT IMPORT FROM `src/orc-vfx-foundry/index.ts`.
 *
 * Cinematic AAA WebGPU TSL Post-Processing Pipeline:
 * - HDR Selective Bloom (`BloomNode`)
 * - Anamorphic Cinema Horizontal Lens Flare Streaks (fast multi-tap TSL streak pass)
 * - Screen-Space Impact Shockwave Heat-Shimmer Distortion (radial UV heat ripple on detonations)
 * - Impact-Reactive Chromatic Aberration (lens-edge RGB dispersion + impact impulse)
 * - Optional Cinematic Bokeh Depth of Field (`DepthOfFieldNode`)
 * - Physical Camera Tone Mapping (ACES Filmic / AgX / Neutral) + EV100 Exposure
 * - Color Grading (White Balance temperature, Saturation, Filmic Vignette, Film Grain)
 * - FXAA Anti-Aliasing (`FXAANode`) + Dynamic Resolution Scaling
 */
import * as THREE from 'three/webgpu';
import {
  Fn,
  abs,
  clamp,
  convertToTexture,
  dot,
  float,
  fract,
  length,
  max,
  mix,
  pass,
  pow,
  rand,
  renderOutput,
  screenUV,
  sin,
  smoothstep,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { dof } from 'three/addons/tsl/display/DepthOfFieldNode.js';
import { fxaa } from 'three/addons/tsl/display/FXAANode.js';
import {
  EToneMappingPreset,
  type IRenderEngineSettings,
  ev100ToExposure,
} from './engineConfig';

export interface IPostProcessPipeline {
  readonly renderPipeline: THREE.RenderPipeline;
  applySettings: (settings: IRenderEngineSettings, renderer: THREE.WebGPURenderer) => void;
  triggerImpactPulse: (screenX: number, screenY: number, strength?: number) => void;
  update: (elapsedSec: number, dtSec: number, focusDistance: number) => void;
  needsRebuildForSettings: (next: IRenderEngineSettings) => boolean;
  dispose: () => void;
}

export function mapToneMappingPreset(preset: EToneMappingPreset): THREE.ToneMapping {
  switch (preset) {
    case EToneMappingPreset.AgX:
      return THREE.AgXToneMapping;
    case EToneMappingPreset.Neutral:
      return THREE.NeutralToneMapping;
    case EToneMappingPreset.ACES:
    default:
      return THREE.ACESFilmicToneMapping;
  }
}

/**
 * Constructs a WebGPU `THREE.RenderPipeline` configured for the current structural
 * pass options (`dofEnabled`, `fxaaEnabled`), with all tuning knobs driven live via
 * uniforms so toggling bloom, flare, grain, vignette, exposure, or white balance
 * never triggers pipeline recompilation.
 */
export function createPostProcessPipeline(
  renderer: THREE.WebGPURenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  initialSettings: IRenderEngineSettings,
): IPostProcessPipeline {
  const dofActive = initialSettings.dofEnabled;
  const fxaaActive = initialSettings.fxaaEnabled;

  // Live uniforms
  const uTime = uniform(0.0);
  const uBloomMix = uniform(initialSettings.bloomEnabled ? 1.0 : 0.0);
  const uAnamorphicMix = uniform(initialSettings.anamorphicFlare ? 0.32 : 0.0);
  const uChromaticStrength = uniform(initialSettings.chromaticAberration ? 0.0022 : 0.0);
  const uVignetteStrength = uniform(initialSettings.vignette ? 0.36 : 0.0);
  const uFilmGrainStrength = uniform(initialSettings.filmGrain ? 0.026 : 0.0);
  const uWhiteBalance = uniform(initialSettings.whiteBalance);
  const uSaturation = uniform(initialSettings.saturation);
  const uShockUv = uniform(new THREE.Vector2(0.5, 0.5));
  const uShockPulse = uniform(0.0);
  const uShockAge = uniform(10.0);
  const uFocusDistance = uniform(11.5);

  const scenePass = pass(scene, camera);
  const sceneTexNode = scenePass.getTextureNode('output');

  // Optional Bokeh Depth of Field using real hardware scene viewZ buffer
  const baseTexNode = dofActive
    ? convertToTexture(
        dof(
          sceneTexNode,
          scenePass.getViewZNode(),
          uFocusDistance,
          float(9.5),
          float(2.2),
        ),
      )
    : sceneTexNode;

  // Multi-scale Half-Res Selective HDR Bloom: lush cinema halation around incandescent VFX cores
  // while keeping dark obsidian stone crisp and deep
  const bloomPass = bloom(
    baseTexNode,
    initialSettings.bloomStrength,
    0.52,
    0.82,
  );
  bloomPass.setResolutionScale(0.5);

  // Fast single-pass Cinema Composite:
  // 1. Screen-Space Impact Shockwave Heat-Shimmer UV Warp + Chromatic Aberration
  // 2. Anamorphic Horizontal Lens Flare Streaks (multi-tap bright-threshold horizontal smear)
  // 3. HDR Bloom Additive Blend
  // 4. White Balance Temperature + Saturation + Filmic Vignette + Subtle Film Grain
  const compositeFn = Fn(() => {
    const uvBase = screenUV;

    // Expanding radial heat-shimmer shockwave ring around spell impact screen coordinate
    const fromShock = uvBase.sub(uShockUv);
    const distShock = length(fromShock).add(0.0001);
    const shockRadius = uShockAge.mul(0.95);
    const ringProfile = smoothstep(float(0.18), float(0.0), abs(distShock.sub(shockRadius)));
    const heatWave = sin(distShock.mul(48.0).sub(uTime.mul(22.0))).mul(0.5).add(0.5);
    const shockOffset = fromShock
      .div(distShock)
      .mul(ringProfile.mul(uShockPulse).mul(0.014).mul(float(0.6).add(heatWave.mul(0.4))));

    const warpedUv = clamp(uvBase.add(shockOffset), vec2(0.001, 0.001), vec2(0.999, 0.999));

    // Lens-edge radial Chromatic Aberration + detonation impulse spike
    const fromCenter = warpedUv.sub(vec2(0.5, 0.5));
    const edgeDist = length(fromCenter);
    const caAmount = uChromaticStrength
      .add(uShockPulse.mul(0.009))
      .mul(edgeDist.mul(edgeDist).add(ringProfile.mul(uShockPulse).mul(0.75)));
    const caDir = fromCenter.mul(caAmount);

    const uvR = clamp(warpedUv.add(caDir), vec2(0.001, 0.001), vec2(0.999, 0.999));
    const uvB = clamp(warpedUv.sub(caDir), vec2(0.001, 0.001), vec2(0.999, 0.999));

    // Sample RGB channels directly from base texture node (with optional DoF already baked)
    const colG = baseTexNode.sample(warpedUv).rgb;
    const colR = baseTexNode.sample(uvR).r;
    const colB = baseTexNode.sample(uvB).b;
    const baseRgb = vec3(colR, colG.y, colB);

    // Fast horizontal Anamorphic Lens Flare streak from super-bright HDR VFX cores (> 1.25)
    const tap1 = max(sceneTexNode.sample(clamp(warpedUv.add(vec2(0.022, 0.0)), vec2(0.001), vec2(0.999))).rgb.sub(1.25), vec3(0.0))
      .add(max(sceneTexNode.sample(clamp(warpedUv.sub(vec2(0.022, 0.0)), vec2(0.001), vec2(0.999))).rgb.sub(1.25), vec3(0.0)));
    const tap2 = max(sceneTexNode.sample(clamp(warpedUv.add(vec2(0.055, 0.0)), vec2(0.001), vec2(0.999))).rgb.sub(1.32), vec3(0.0))
      .add(max(sceneTexNode.sample(clamp(warpedUv.sub(vec2(0.055, 0.0)), vec2(0.001), vec2(0.999))).rgb.sub(1.32), vec3(0.0)));
    const tap3 = max(sceneTexNode.sample(clamp(warpedUv.add(vec2(0.105, 0.0)), vec2(0.001), vec2(0.999))).rgb.sub(1.42), vec3(0.0))
      .add(max(sceneTexNode.sample(clamp(warpedUv.sub(vec2(0.105, 0.0)), vec2(0.001), vec2(0.999))).rgb.sub(1.42), vec3(0.0)));
    const anamorphicStreak = tap1.mul(0.45).add(tap2.mul(0.32)).add(tap3.mul(0.2))
      .mul(vec3(0.84, 0.96, 1.18))
      .mul(uAnamorphicMix);

    // Combine base + HDR bloom + anamorphic cinema flare
    let graded = baseRgb.add(bloomPass.rgb.mul(uBloomMix)).add(anamorphicStreak);

    // Filmic shadow-toe contrast deepens obsidian blacks while preserving vibrant HDR spell highlights
    graded = pow(max(graded, vec3(0.0)), vec3(1.06));

    // White Balance color temperature shift (-1 cool moonlit .. +1 warm amber)
    const wbTint = vec3(
      float(1.0).add(uWhiteBalance.mul(0.16)),
      float(1.0).add(uWhiteBalance.mul(0.03)),
      float(1.0).sub(uWhiteBalance.mul(0.16)),
    );
    graded = graded.mul(wbTint);

    // Filmic saturation control (Rec. 709 luminance preserving)
    const luma = dot(graded, vec3(0.2126, 0.7152, 0.0722));
    graded = mix(vec3(luma, luma, luma), graded, uSaturation);

    // Soft cinema lens vignette
    const vigRadius = length(uvBase.sub(vec2(0.5, 0.5)).mul(vec2(1.22, 1.0)));
    const vigFactor = float(1.0).sub(smoothstep(float(0.38), float(0.96), vigRadius).mul(uVignetteStrength));
    graded = graded.mul(vigFactor);

    // Subtle organic animated film grain (scaled down in deep shadows)
    const grain = rand(fract(uvBase.mul(311.7).add(vec2(uTime.mul(13.1), uTime.mul(7.3))))).sub(0.5);
    const grainMask = clamp(luma.mul(1.4).add(0.18), float(0.15), float(1.0));
    graded = max(graded.add(grain.mul(uFilmGrainStrength).mul(grainMask)), vec3(0.0));

    return vec4(graded, float(1.0));
  });

  const gradedOutput = compositeFn();
  const renderPipeline = new THREE.RenderPipeline(renderer);
  if (fxaaActive) {
    // FXAANode strictly requires post-tonemapped sRGB input via renderOutput()
    renderPipeline.outputColorTransform = false;
    renderPipeline.outputNode = fxaa(renderOutput(gradedOutput));
  } else {
    renderPipeline.outputColorTransform = true;
    renderPipeline.outputNode = gradedOutput;
  }

  let shockPulseVal = 0;
  let shockAgeVal = 10;

  const applySettings = (settings: IRenderEngineSettings, targetRenderer: THREE.WebGPURenderer): void => {
    targetRenderer.toneMapping = mapToneMappingPreset(settings.toneMapping);
    targetRenderer.toneMappingExposure = ev100ToExposure(settings.exposureEv);
    uBloomMix.value = settings.bloomEnabled ? 1.0 : 0.0;
    bloomPass.strength.value = settings.bloomStrength;
    uAnamorphicMix.value = settings.anamorphicFlare ? 0.3 : 0.0;
    uChromaticStrength.value = settings.chromaticAberration ? 0.0022 : 0.0;
    uVignetteStrength.value = settings.vignette ? 0.36 : 0.0;
    uFilmGrainStrength.value = settings.filmGrain ? 0.025 : 0.0;
    uWhiteBalance.value = settings.whiteBalance;
    uSaturation.value = settings.saturation;
  };

  applySettings(initialSettings, renderer);

  return {
    renderPipeline,
    applySettings,
    triggerImpactPulse: (screenX: number, screenY: number, strength = 1.0) => {
      uShockUv.value.set(
        Math.max(0.05, Math.min(0.95, screenX)),
        Math.max(0.05, Math.min(0.95, screenY)),
      );
      shockPulseVal = Math.max(shockPulseVal, Math.min(1.5, strength));
      shockAgeVal = 0;
      uShockPulse.value = shockPulseVal;
      uShockAge.value = 0;
    },
    update: (elapsedSec: number, dtSec: number, focusDistance: number) => {
      uTime.value = elapsedSec;
      uFocusDistance.value = Math.max(2.5, Math.min(35.0, focusDistance));
      if (shockPulseVal > 0.001) {
        shockAgeVal += dtSec;
        shockPulseVal = Math.max(0, shockPulseVal * Math.exp(-4.2 * dtSec) - dtSec * 0.25);
        uShockPulse.value = shockPulseVal;
        uShockAge.value = shockAgeVal;
      }
    },
    needsRebuildForSettings: (next: IRenderEngineSettings) =>
      next.dofEnabled !== dofActive || next.fxaaEnabled !== fxaaActive,
    dispose: () => {
      renderPipeline.dispose();
    },
  };
}
