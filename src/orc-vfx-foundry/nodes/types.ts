import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { EVfxEnergy } from '../contracts/types';

export { EVfxEnergy };

function _sampleFloatUniform() {
  return uniform(0);
}
function _sampleColorUniform() {
  return uniform(new THREE.Color(1, 1, 1));
}
function _sampleVec3Uniform() {
  return uniform(new THREE.Vector3(0, 0, 0));
}

export type TslFloat = THREE.Node<'float'>;
export type TslVec2 = THREE.Node<'vec2'>;
export type TslVec3 = THREE.Node<'vec3'>;
export type TslVec4 = THREE.Node<'vec4'>;

export type TslFloatUniform = ReturnType<typeof _sampleFloatUniform>;
export type TslColorUniform = ReturnType<typeof _sampleColorUniform>;
export type TslVec3Uniform = ReturnType<typeof _sampleVec3Uniform>;

export enum EVfxRibbonKind {
  Trail = 0,
  Beam = 1,
  Lightning = 2,
  Chain = 3,
}

export enum EVfxRibbonThickness {
  Constant = 0,
  TaperTail = 1,
  TaperBoth = 2,
  PinchEndpoints = 3,
}

export enum EVfxRibbonCamera {
  CameraFacing = 0,
  WorldUp = 1,
  ScreenConsistent = 2,
}

/**
 * Shared clock uniforms driven by the host (`orc.time` or showcase transport).
 * Never uses Three's built-in `time` node.
 */
export interface IVfxClock {
  seconds: TslFloatUniform;
  rate: TslFloatUniform;
  motion: TslFloatUniform;
}

/**
 * Per-instance lifetime & deterministic seed uniforms.
 * All numeric counts use float uniforms for uniform buffer alignment in WebGPU/TSL.
 */
export interface IVfxLifetime {
  bornAt: TslFloatUniform;
  duration: TslFloatUniform;
  fadeIn: TslFloatUniform;
  hold: TslFloatUniform;
  fadeOut: TslFloatUniform;
  seed: TslFloatUniform;
  looping: TslFloatUniform;
}

/**
 * Geometry-agnostic shape contract.
 * Shapes own the noise domain and silhouette mask; energy looks may NEVER
 * inspect geometry beyond these three nodes.
 */
export interface IVfxShapeArgs {
  mask: TslFloat;
  gradient: TslFloat;
  domain: TslVec3;
}

/**
 * Runtime uniform handles controlling an energy look without triggering shader recompilation.
 */
export interface IVfxEnergyUniforms {
  colorCore: TslColorUniform;
  colorMid: TslColorUniform;
  colorEdge: TslColorUniform;
  tint: TslColorUniform;
  intensity: TslFloatUniform;
  opacity: TslFloatUniform;
  turbulence: TslFloatUniform;
  erosion: TslFloatUniform;
  rimPower: TslFloatUniform;
  bands: TslFloatUniform;
  octaves: TslFloatUniform;
  speed: TslFloatUniform;
  softness: TslFloatUniform;
  scale: TslFloatUniform;
}

/**
 * Single shared input contract for every energy look and the shared energy compositor.
 */
export interface IVfxEnergyArgs {
  look: EVfxEnergy;
  shape: IVfxShapeArgs;
  clock: IVfxClock;
  lifetime: IVfxLifetime;
  uniforms: IVfxEnergyUniforms;
  envelope: TslFloat;
  rim: TslFloat;
  fastMode?: boolean;
}

export interface IVfxEnergyOutput {
  color: TslVec3;
  alpha: TslFloat;
}

export interface IVfxRibbonUniforms {
  width: TslFloatUniform;
  head: TslFloatUniform;
  tailLength: TslFloatUniform;
  jitterAmp: TslFloatUniform;
  kinkFreq: TslFloatUniform;
  strobeRate: TslFloatUniform;
  minScreenWidth: TslFloatUniform;
  thicknessMode: TslFloatUniform;
  cameraMode: TslFloatUniform;
  kinkEnabled: TslFloatUniform;
}

export interface IVfxSparkUniforms {
  spread: TslFloatUniform;
  speed: TslFloatUniform;
  size: TslFloatUniform;
  activeRatio: TslFloatUniform;
  pattern: TslFloatUniform;
  coneAngle: TslFloatUniform;
  gravity: TslFloatUniform;
  scale: TslFloatUniform;
}

export interface IVfxBezierBarrageUniforms {
  startPos: TslVec3Uniform;
  endPos: TslVec3Uniform;
  width: TslFloatUniform;
  tailLength: TslFloatUniform;
  originSpread: TslFloatUniform;
  curveSpread: TslFloatUniform;
  arcHeight: TslFloatUniform;
  areaRadius: TslFloatUniform;
  spiralTurns: TslFloatUniform;
  usageMode: TslFloatUniform;
  easingMode: TslFloatUniform;
  staggerSpan: TslFloatUniform;
  activeRatio: TslFloatUniform;
  scale: TslFloatUniform;
}
