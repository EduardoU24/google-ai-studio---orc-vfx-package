/**
 * ORC VFX Foundry — Core Contracts (Framework- & Renderer-Agnostic)
 *
 * Invariant: This module must NEVER import Three.js, React, or DOM APIs.
 * Mirrors ORC core VFX schema, bitfields, enums, recipe definitions, and
 * realizer/driver boundaries so the package can be copied straight into ORC.
 */

export enum EVfxAnchorKind {
  None = 0,
  Cell = 1,
  Fixture = 2,
  Actor = 3,
  World = 4,
  Camera = 5,
  Between = 6,
}

export enum EVfxLoadPolicy {
  Resident = 0,
  OnDemand = 1,
}

export enum EVfxStealPolicy {
  None = 0,
  Oldest = 1,
  Furthest = 2,
  LowestPriority = 3,
  Smallest = 4,
}

export enum EVfxTrajectoryKind {
  None = 0,
  Linear = 1,
  Arc = 2,
  Homing = 3,
  Bezier = 4,
  Orbit = 5,
}

export enum EVfxTypeFlags {
  None = 0,
  Burst = 1 << 0,
  Aura = 1 << 1,
  Beam = 1 << 2,
  Projectile = 1 << 3,
  Decal = 1 << 4,
  Screen = 1 << 5,
}

export enum EVfxFamilyFlags {
  None = 0,
  Arcane = 1 << 0,
  Fire = 1 << 1,
  Frost = 1 << 2,
  Storm = 1 << 3,
  Nature = 1 << 4,
  Light = 1 << 5,
  Shadow = 1 << 6,
  Physical = 1 << 7,
  Interface = 1 << 8,
}

export enum EVfxEntryFlags {
  None = 0,
  Enabled = 1 << 0,
  Loops = 1 << 1,
  BuiltIn = 1 << 2,
  Positional = 1 << 10,
  Shared = 1 << 11,
  GmOnly = 1 << 12,
  CrossesBoards = 1 << 13,
  Billboard = 1 << 14,
  GroundDecal = 1 << 15,
  FitsFootprint = 1 << 16,
  IsDirty = 1 << 30,
}

export enum EVfxFlagsExtra {
  None = 0,
  RequiresTarget = 1 << 0,
  HasImpactHandoff = 1 << 1,
  PersistentTokenLayer = 1 << 2,
  AmbientProp = 1 << 3,
  BreathWeapon = 1 << 4,
}

export enum EBoardPreloadFlags {
  None = 0,
  Blocking = 1 << 0,
  Cinematic = 1 << 1,
  Idle = 1 << 2,
}

/**
 * Shared energy look enum.
 * Existing ORC values 0..5 MUST keep their exact indices; new looks append at 6+.
 */
export enum EVfxEnergy {
  Fire = 0,
  Lightning = 1,
  Arcane = 2,
  Frost = 3,
  Holy = 4,
  Smoke = 5,
  Nature = 6,
  Acid = 7,
  Shadow = 8,
  Force = 9,
}

export enum EVfxRole {
  BillboardFlash = 0,
  GroundDecal = 1,
  Shell = 2,
  Pillar = 3,
  Ribbon = 4,
  InstancedSparks = 5,
  RingWave = 6,
  PropMesh = 7,
  BezierBarrage = 8,
}

export enum EVfxUsageKind {
  TargetToTarget = 0,
  AreaScatter = 1,
  OriginSpiral = 2,
  TargetSpiral = 3,
  OriginRing = 4,
  TargetRing = 5,
}

export enum EVfxBezierEasing {
  EaseInOutCubic = 0,
  AnticipateSurge = 1,
  WhipSnap = 2,
  Linear = 3,
}

export enum EVfxDecalShape {
  Circle = 0,
  Ring = 1,
  Sector = 2,
  Cone = 3,
  Line = 4,
  Square = 5,
  RuneCircle = 6,
}

export enum EVfxShellShape {
  Sphere = 0,
  Hemisphere = 1,
  Capsule = 2,
  Box = 3,
  Crystal = 4,
}

export enum EVfxSparkPattern {
  RadialBurst = 0,
  RisingEmbers = 1,
  OrbitingMotes = 2,
  ConeSpray = 3,
  IceShards = 4,
  Bubbles = 5,
  FallingDebris = 6,
  VineStrands = 7,
}

export enum EVfxPropKind {
  None = 0,
  Brazier = 1,
  Campfire = 2,
  TorchSconce = 3,
  HangingLantern = 4,
  Forge = 5,
  Chimney = 6,
  CrystalCluster = 7,
  WardObelisk = 8,
  PortalArch = 9,
  Shrine = 10,
  TeslaCoil = 11,
}

export enum EVfxEnvelopeKind {
  OneShotBurst = 0,
  WindupRelease = 1,
  SustainedLoop = 2,
  ProjectileFlight = 3,
  LingeringResidual = 4,
  IdlePropLoop = 5,
}

export enum EVfxQualityTier {
  Low = 0,
  Medium = 1,
  High = 2,
}

export enum EVfxRecipeCategory {
  Spell = 0,
  Impact = 1,
  Prop = 2,
}

export enum EVfxDeliveryKind {
  Burst = 0,
  Projectile = 1,
  Impact = 2,
  Aura = 3,
  Decal = 4,
  Beam = 5,
  ConeLine = 6,
  Ritual = 7,
  Prop = 8,
}

export enum EVfxElementFlags {
  None = 0,
  Additive = 1 << 0,
  FollowProjectile = 1 << 1,
  AtOrigin = 1 << 2,
  AtTarget = 1 << 3,
  LoopElement = 1 << 4,
  QualityMediumPlus = 1 << 5,
  QualityHighOnly = 1 << 6,
  KinkedBolt = 1 << 7,
  MultiHop = 1 << 8,
  CurtainLine = 1 << 9,
  SwarmVolley = 1 << 10,
  VerticalDisc = 1 << 11,
  TeslaArc = 1 << 12,
  HelicalBeam = 1 << 13,
}

export enum EVfxContentKind {
  CueNotes = 0,
  VisualDescription = 1,
}

export enum EVfxInstanceFlags {
  None = 0,
  Active = 1 << 0,
  Looping = 1 << 1,
  Stolen = 1 << 2,
}

export interface IVfxVec3 {
  x: number;
  y: number;
  z: number;
}

export interface IVfxColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

export interface ILocalizedEntry {
  en: string;
  es: string;
  de: string;
  fr: string;
  zh: string;
  jp: string;
}

export interface IVfxEntryContent {
  kind: EVfxContentKind;
  text: string;
}

export interface IVfxStyle {
  scale: number;
  tint: IVfxColor;
  speed: number;
  opacity: number;
}

export interface IVfxUsageConfig {
  kind: EVfxUsageKind;
  areaRadius: number;
  originSpread: number;
  curveSpread: number;
  spiralTurns: number;
  easing: EVfxBezierEasing;
  scatterCount: number;
}

export interface IVfxEntry {
  _kind: 'vfx';
  slug: string;
  name: ILocalizedEntry;
  desc: ILocalizedEntry;
  type: EVfxTypeFlags;
  flags_family: EVfxFamilyFlags;
  flags: EVfxEntryFlags;
  flags_extra: EVfxFlagsExtra;
  flags_visibility: number;
  flags_rarity: number;
  flags_genre: number;
  contents: IVfxEntryContent[];
  pack: string;
  effect: string;
  anchor: EVfxAnchorKind;
  style: IVfxStyle;
  durationMs: number;
  load: EVfxLoadPolicy;
  preload: EBoardPreloadFlags;
  cost: number;
  priority: number;
  cooldownMs: number;
  soundSlug: string;
}

export interface IVfxTiming {
  startFrac: number;
  durationFrac: number;
  fadeInFrac: number;
  holdFrac: number;
  fadeOutFrac: number;
}

export interface IVfxRecipeElement {
  id: string;
  label: string;
  role: EVfxRole;
  look: EVfxEnergy;
  flags: EVfxElementFlags;
  timing: IVfxTiming;
  offset: IVfxVec3;
  scale: IVfxVec3;
  intensity: number;
  opacity: number;
  turbulence: number;
  erosion: number;
  rimPower: number;
  bands: number;
  count: number;
  spread: number;
  speed: number;
  ribbonWidth: number;
  decalShape: EVfxDecalShape;
  shellShape: EVfxShellShape;
  sparkPattern: EVfxSparkPattern;
  propKind: EVfxPropKind;
  arcHeight: number;
  coneAngleRad: number;
  hopIndex: number;
}

export interface IVfxRecipe {
  id: string;
  slug: string;
  name: string;
  summary: string;
  category: EVfxRecipeCategory;
  delivery: EVfxDeliveryKind;
  primaryLook: EVfxEnergy;
  family: EVfxFamilyFlags;
  anchor: EVfxAnchorKind;
  envelope: EVfxEnvelopeKind;
  trajectory: EVfxTrajectoryKind;
  anticipationMs?: number;
  durationMs: number;
  cost: number;
  priority: number;
  cooldownMs: number;
  peakDraws: number;
  impactRecipeId: string;
  arcHeight: number;
  footprintRadius: number;
  elements: IVfxRecipeElement[];
}

export interface IVfxSequenceStep {
  recipeId: string;
  delayMs: number;
  anchorOverride: EVfxAnchorKind;
}

export interface IVfxSequence {
  id: string;
  name: string;
  steps: IVfxSequenceStep[];
}

export interface IVfxCompatibilityMapping {
  existingSlug: string;
  existingName: string;
  suggestedRecipeId: string;
  suggestedEntrySlug: string;
  notes: string;
}

export interface IVfxInstance {
  id: number;
  slug: string;
  pack: string;
  effect: string;
  anchor: EVfxAnchorKind;
  position: IVfxVec3;
  target: IVfxVec3;
  bornAt: number;
  durationSec: number;
  seed: number;
  cost: number;
  priority: number;
  style: IVfxStyle;
  usage?: IVfxUsageConfig;
  flags: EVfxInstanceFlags;
}

export interface IVfxSpawnOptions {
  slug?: string;
  recipeId?: string;
  position?: IVfxVec3;
  target?: IVfxVec3;
  bornAt?: number;
  seed?: number;
  style?: IVfxStyle;
  usage?: IVfxUsageConfig;
  loopOverride?: boolean;
  cameraPosition?: IVfxVec3;
}

export interface IVfxUpdateContext {
  seconds: number;
  motion: number;
  quality: EVfxQualityTier;
  intensityMultiplier: number;
  styleOverride?: IVfxStyle;
  usageOverride?: IVfxUsageConfig;
}

export interface IVfxBudgetConfig {
  ceiling: number;
  stealPolicy: EVfxStealPolicy;
}

export interface IVfxBudgetSnapshot {
  used: number;
  ceiling: number;
  activeCount: number;
  stolenTotal: number;
  rejectedTotal: number;
  stealPolicy: EVfxStealPolicy;
}

export interface IVfxRealizerStats {
  activeInstances: number;
  pooledInstances: number;
  estimatedDraws: number;
  peakRecipeDraws: number;
  diagnosticsCount: number;
}

export interface IVfxRealizer {
  readonly packId: string;
  spawn(instance: IVfxInstance): boolean;
  update(instance: IVfxInstance, context: IVfxUpdateContext): void;
  despawn(instanceId: number): void;
  cost(effectId: string): number;
  clear(): void;
  dispose(): void;
  getStats(): IVfxRealizerStats;
}

export interface IVfxValidationIssue {
  code: string;
  targetId: string;
  message: string;
}

export interface IVfxValidationResult {
  validCount: number;
  issues: IVfxValidationIssue[];
}

export function createDefaultStyle(): IVfxStyle {
  return {
    scale: 1,
    tint: { r: 1, g: 1, b: 1, a: 1 },
    speed: 1,
    opacity: 1,
  };
}

export function cloneStyle(style: IVfxStyle): IVfxStyle {
  return {
    scale: style.scale,
    tint: {
      r: style.tint.r,
      g: style.tint.g,
      b: style.tint.b,
      a: style.tint.a,
    },
    speed: style.speed,
    opacity: style.opacity,
  };
}

export function createDefaultUsage(kind: EVfxUsageKind = EVfxUsageKind.TargetToTarget): IVfxUsageConfig {
  return {
    kind,
    areaRadius: 2.35,
    originSpread: 1.05,
    curveSpread: 1.65,
    spiralTurns: 1.4,
    easing: EVfxBezierEasing.AnticipateSurge,
    scatterCount: 5,
  };
}

export function cloneUsage(usage: IVfxUsageConfig): IVfxUsageConfig {
  return {
    kind: usage.kind,
    areaRadius: usage.areaRadius,
    originSpread: usage.originSpread,
    curveSpread: usage.curveSpread,
    spiralTurns: usage.spiralTurns,
    easing: usage.easing,
    scatterCount: usage.scatterCount,
  };
}
