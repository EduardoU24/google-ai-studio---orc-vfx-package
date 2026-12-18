/**
 * APP-ONLY SHOWCASE MODULE — DO NOT IMPORT FROM `src/orc-vfx-foundry/index.ts`.
 *
 * True WebGPU Compute Shader GPU Particle & Dynamic Weather Engine.
 * Simulates 6,144 Niagara-style curl-noise fluid embers, fireflies, storm rain streaks,
 * blizzard snowflakes, caster-anticipation vortex attraction, and radial spell-impact
 * explosions 100% on the GPU via `instancedArray` + `Fn(...).compute(count)`.
 * Zero CPU-to-GPU buffer uploads per frame; rendered in a single InstancedMesh draw call.
 */
import * as THREE from 'three/webgpu';
import {
  Fn,
  If,
  abs,
  cameraProjectionMatrix,
  cameraViewMatrix,
  clamp,
  cos,
  cross,
  float,
  hash,
  instancedArray,
  instanceIndex,
  length,
  max,
  mix,
  normalize,
  positionLocal,
  select,
  sin,
  smoothstep,
  uniform,
  uv,
  vec3,
  vec4,
} from 'three/tsl';
import { EWeatherPreset, getWeatherParameters } from './engineConfig';

export const GPU_PARTICLE_COUNT = 6144;

export interface IGpuParticleEngine {
  readonly mesh: THREE.InstancedMesh;
  readonly count: number;
  setEnabled: (enabled: boolean) => void;
  setWeather: (preset: EWeatherPreset) => void;
  setCasterVortex: (x: number, y: number, z: number, strength: number) => void;
  triggerImpactBlast: (x: number, y: number, z: number, colorHex: number, strength?: number) => void;
  update: (
    renderer: THREE.WebGPURenderer | null,
    dtSec: number,
    elapsedSec: number,
    isSoftwareAdapter: boolean,
  ) => void;
  dispose: () => void;
}

/**
 * Builds the WebGPU compute-driven particle engine and mounts its single InstancedMesh
 * into `scene`. Gracefully skips compute dispatch in headless/software environments.
 */
export function createGpuParticleEngine(scene: THREE.Scene, count: number = GPU_PARTICLE_COUNT): IGpuParticleEngine {
  const posLifeBuf = instancedArray(count, 'vec4');
  const velSeedBuf = instancedArray(count, 'vec4');

  // Dynamic simulation uniforms
  const uDt = uniform(0.016);
  const uTime = uniform(0.0);
  const uWeatherMode = uniform(0.0);
  const uGravity = uniform(0.12);
  const uWind = uniform(new THREE.Vector3(0.6, 0.0, 0.55));
  const uCasterPos = uniform(new THREE.Vector3(-2.6, 1.2, 0.8));
  const uVortexStrength = uniform(0.0);
  const uImpactPos = uniform(new THREE.Vector3(2.6, 0.4, -0.6));
  const uBlastPulse = uniform(0.0);
  const uParticleColor = uniform(new THREE.Color(0x8cc2ff));
  const uImpactColor = uniform(new THREE.Color(0xff6e1c));
  const uParticleSize = uniform(0.036);
  const uStretch = uniform(0.06);

  // GPU Compute Pass 1: Deterministic spatial & seed initialization
  const computeInit = Fn(() => {
    const idx = float(instanceIndex);
    const rx = hash(idx.mul(1.13).add(11.7)).sub(0.5).mul(22.0);
    const ry = hash(idx.mul(2.37).add(29.3)).mul(11.5).add(0.15);
    const rz = hash(idx.mul(3.71).add(47.9)).sub(0.5).mul(22.0);
    const life = hash(idx.mul(5.19).add(73.1));
    const seed = hash(idx.mul(7.43).add(97.7));

    posLifeBuf.element(instanceIndex).assign(vec4(rx, ry, rz, life));
    velSeedBuf.element(instanceIndex).assign(vec4(0.0, 0.0, 0.0, seed));
  })().compute(count);

  // GPU Compute Pass 2: Curl-turbulence + Weather Physics + Caster Vortex + Impact Blast + Ground Bounce
  const computeUpdate = Fn(() => {
    const pl = posLifeBuf.element(instanceIndex).toVar();
    const vs = velSeedBuf.element(instanceIndex).toVar();

    const pos = pl.xyz.toVar();
    const life = pl.w.toVar();
    const vel = vs.xyz.toVar();
    const seed = vs.w;
    const dt = clamp(uDt, float(0.001), float(0.045));

    const isRain = smoothstep(float(0.5), float(0.9), uWeatherMode).mul(
      float(1.0).sub(smoothstep(float(1.1), float(1.5), uWeatherMode)),
    );
    const isSnow = smoothstep(float(1.5), float(1.9), uWeatherMode).mul(
      float(1.0).sub(smoothstep(float(2.1), float(2.5), uWeatherMode)),
    );
    const isEmber = smoothstep(float(2.5), float(2.9), uWeatherMode);

    // 3D divergence-free trigonometric curl-noise fluid turbulence
    const freq = float(0.42);
    const phase = uTime.mul(0.85).add(seed.mul(6.283));
    const pScaled = pos.mul(freq);
    const curlX = sin(pScaled.y.add(phase)).sub(cos(pScaled.z.sub(phase.mul(0.7))));
    const curlY = sin(pScaled.z.add(phase.mul(0.8))).sub(cos(pScaled.x.add(phase.mul(0.6))));
    const curlZ = sin(pScaled.x.sub(phase.mul(0.9))).sub(cos(pScaled.y.add(phase.mul(0.5))));
    const curlForce = vec3(curlX, curlY, curlZ).mul(
      mix(float(1.35), float(0.35), isRain),
    );

    // Weather base forces (wind + gravity + turbulence)
    const windScale = mix(float(0.65), float(1.45), max(isRain, isSnow));
    const accel = vec3(
      uWind.x.mul(windScale).add(curlForce.x),
      uGravity.add(curlForce.y.mul(0.55)),
      uWind.z.mul(windScale).add(curlForce.z),
    ).toVar();

    // Caster anticipation vortex attraction (spirals nearby particles toward caster orb)
    const toCaster = uCasterPos.sub(pos);
    const distCaster = length(toCaster).add(0.001);
    const casterMask = float(1.0).sub(smoothstep(float(0.5), float(5.2), distCaster));
    const casterDir = toCaster.div(distCaster);
    const swirlTangent = normalize(cross(casterDir, vec3(0.0, 1.0, 0.0)).add(vec3(0.001, 0.0, 0.0)));
    accel.addAssign(
      casterDir.mul(5.8).add(swirlTangent.mul(4.6)).mul(casterMask.mul(uVortexStrength)),
    );

    // Radial spell impact shockwave impulse
    const fromImpact = pos.sub(uImpactPos);
    const distImpact = length(fromImpact).add(0.001);
    const blastMask = float(1.0).sub(smoothstep(float(0.3), float(5.4), distImpact));
    const blastDir = fromImpact.div(distImpact);
    vel.addAssign(
      vec3(blastDir.x, max(blastDir.y, float(0.45)), blastDir.z)
        .mul(blastMask.mul(uBlastPulse).mul(16.0)),
    );

    // Integrate velocity with weather-appropriate aerodynamic drag
    const drag = mix(float(0.955), float(0.985), isRain);
    vel.assign(vel.add(accel.mul(dt)).mul(drag));

    // Clamp max terminal speed so rain streaks stay crisp and never explode to NaN
    const speedLen = length(vel).add(0.0001);
    const maxSpeed = mix(float(5.5), float(19.0), isRain);
    const speedClamp = select(speedLen.greaterThan(maxSpeed), maxSpeed.div(speedLen), float(1.0));
    vel.mulAssign(speedClamp);

    // Integrate position
    pos.addAssign(vel.mul(dt));

    // Ground collision bounce (rain splashes & bouncing fiery embers!)
    If(pos.y.lessThan(0.04), () => {
      pos.y.assign(0.04);
      const bounce = mix(float(0.42), float(0.24), isSnow);
      vel.y.assign(abs(vel.y).mul(bounce));
      vel.x.mulAssign(0.62);
      vel.z.mulAssign(0.62);
      // Rain drops respawn shortly after splashing
      If(isRain.greaterThan(0.5), () => {
        life.subAssign(0.45);
      });
    });

    // Advance lifetime
    const decayRate = mix(float(0.14), float(0.55), isRain);
    life.subAssign(dt.mul(decayRate.mul(float(0.75).add(seed.mul(0.5)))));

    // Respawn out-of-bounds or expired particles seamlessly
    const outOfBounds = abs(pos.x).greaterThan(11.8)
      .or(abs(pos.z).greaterThan(11.8))
      .or(pos.y.greaterThan(12.2))
      .or(life.lessThanEqual(0.0));

    If(outOfBounds, () => {
      const hSeed = float(instanceIndex).add(uTime.mul(17.3));
      const nx = hash(hSeed.mul(1.73).add(3.1)).sub(0.5).mul(21.0);
      const nz = hash(hSeed.mul(2.91).add(9.7)).sub(0.5).mul(21.0);
      const highSpawnY = hash(hSeed.mul(4.17).add(19.3)).mul(4.5).add(7.2);
      const lowSpawnY = hash(hSeed.mul(3.31).add(23.7)).mul(1.8).add(0.12);
      const midSpawnY = hash(hSeed.mul(5.11).add(31.1)).mul(6.5).add(0.25);

      const spawnY = select(
        isRain.add(isSnow).greaterThan(0.5),
        highSpawnY,
        select(isEmber.greaterThan(0.5), lowSpawnY, midSpawnY),
      );

      pos.assign(vec3(nx, spawnY, nz));
      const initVy = select(
        isRain.greaterThan(0.5),
        float(-14.5),
        select(isSnow.greaterThan(0.5), float(-1.2), select(isEmber.greaterThan(0.5), float(1.1), float(0.18))),
      );
      vel.assign(vec3(uWind.x.mul(0.4), initVy, uWind.z.mul(0.4)));
      life.assign(float(0.65).add(hash(hSeed.mul(6.13)).mul(0.35)));
    });

    posLifeBuf.element(instanceIndex).assign(vec4(pos, life));
    velSeedBuf.element(instanceIndex).assign(vec4(vel, seed));
  })().compute(count);

  // Single instanced billboard quad rendered directly from GPU compute buffers
  const quadGeom = new THREE.PlaneGeometry(1, 1);
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  // Camera-aligned velocity-stretched billboard vertex TSL
  const pData = posLifeBuf.element(instanceIndex);
  const vData = velSeedBuf.element(instanceIndex);

  const worldCenter = pData.xyz;
  const velVec = vData.xyz;
  const lifeVal = pData.w;
  const seedVal = vData.w;

  const speed = length(velVec);
  const stretchFactor = float(1.0).add(clamp(speed.mul(0.35), float(0.0), float(8.5)).mul(uStretch));
  const sizeJitter = float(0.62).add(seedVal.mul(0.76));
  const width = uParticleSize.mul(sizeJitter);
  const height = width.mul(stretchFactor);

  // Orient billboard directly in camera view space, aligning streak axis with projected velocity
  const viewCenter = cameraViewMatrix.mul(vec4(worldCenter, 1.0));
  const viewVel = cameraViewMatrix.mul(vec4(velVec, 0.0)).xyz;
  const viewVelXY = vec3(viewVel.x, viewVel.y, 0.0);
  const velDir2D = normalize(viewVelXY.add(vec3(0.0, 0.001, 0.0)));
  const alignAmt = clamp(uStretch.mul(2.4).add(smoothstep(float(4.0), float(10.0), speed)), float(0.0), float(1.0));
  const upAxis = normalize(mix(vec3(0.0, 1.0, 0.0), velDir2D, alignAmt));
  const rightAxis = vec3(upAxis.y, upAxis.x.negate(), 0.0);

  const viewOffset = rightAxis
    .mul(positionLocal.x.mul(width))
    .add(upAxis.mul(positionLocal.y.mul(height)));

  mat.vertexNode = cameraProjectionMatrix.mul(
    vec4(viewCenter.xyz.add(viewOffset), 1.0),
  );

  // Soft radial feathered ember/raindrop/snowflake fragment TSL
  const centeredUv = uv().sub(0.5).mul(2.0);
  const r2 = centeredUv.x.mul(centeredUv.x).add(centeredUv.y.mul(centeredUv.y));
  const coreGlow = smoothstep(float(1.0), float(0.08), r2);
  const hotCenter = smoothstep(float(0.38), float(0.0), r2);

  // Subtle twinkle + life fade in/out
  const twinkle = float(0.72).add(sin(uTime.mul(4.5).add(seedVal.mul(25.0))).mul(0.28));
  const lifeFade = smoothstep(float(0.0), float(0.14), lifeVal).mul(smoothstep(float(1.0), float(0.84), lifeVal));

  // Proximity to active spell impact shifts particle color toward hot element glow
  const distToImpact = length(worldCenter.sub(uImpactPos));
  const impactTint = float(1.0).sub(smoothstep(float(0.6), float(4.8), distToImpact));
  const speedSpark = smoothstep(float(3.2), float(8.5), speed).mul(impactTint);
  const baseCol = mix(uParticleColor, uImpactColor, clamp(impactTint.mul(0.55).add(speedSpark), float(0.0), float(1.0)));

  mat.colorNode = baseCol.mul(float(1.15).add(hotCenter.mul(1.85))).mul(twinkle);
  mat.opacityNode = coreGlow.mul(lifeFade).mul(float(0.68).add(speedSpark.mul(0.32)));

  const mesh = new THREE.InstancedMesh(quadGeom, mat, count);
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  scene.add(mesh);

  let enabled = true;
  let initialized = false;
  let blastPulseVal = 0;

  const setWeather = (preset: EWeatherPreset): void => {
    const wp = getWeatherParameters(preset);
    uWeatherMode.value = preset;
    uGravity.value = wp.particleGravity;
    uWind.value.set(wp.windDirX * wp.windStrength, 0, wp.windDirZ * wp.windStrength);
    uParticleColor.value.setHex(wp.particleColorHex);
    uParticleSize.value = wp.particleSize;
    uStretch.value = wp.particleStretch;
  };

  setWeather(EWeatherPreset.ClearNight);

  return {
    mesh,
    count,
    setEnabled: (nextEnabled: boolean) => {
      enabled = nextEnabled;
      mesh.visible = nextEnabled;
    },
    setWeather,
    setCasterVortex: (x: number, y: number, z: number, strength: number) => {
      uCasterPos.value.set(x, y, z);
      uVortexStrength.value = Math.max(0, Math.min(2.0, strength));
    },
    triggerImpactBlast: (x: number, y: number, z: number, colorHex: number, strength = 1.0) => {
      uImpactPos.value.set(x, y, z);
      uImpactColor.value.setHex(colorHex);
      blastPulseVal = Math.max(blastPulseVal, Math.min(1.6, strength));
      uBlastPulse.value = blastPulseVal;
    },
    update: (renderer, dtSec, elapsedSec, isSoftwareAdapter) => {
      if (!enabled || !renderer || isSoftwareAdapter) return;
      uDt.value = Math.min(0.045, Math.max(0.001, dtSec));
      uTime.value = elapsedSec;
      uBlastPulse.value = blastPulseVal;
      blastPulseVal = Math.max(0, blastPulseVal - dtSec * 4.8);

      try {
        if (!initialized) {
          renderer.compute(computeInit);
          initialized = true;
        }
        renderer.compute(computeUpdate);
      } catch {
        // Gracefully tolerate restricted adapters lacking compute support
        mesh.visible = false;
      }
    },
    dispose: () => {
      scene.remove(mesh);
      quadGeom.dispose();
      mat.dispose();
    },
  };
}
