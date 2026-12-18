/**
 * APP-ONLY SHOWCASE MODULE — DO NOT IMPORT FROM `src/orc-vfx-foundry/index.ts`.
 *
 * Mounts Three.js WebGPURenderer (pure WebGPU + TSL), builds the dark-fantasy
 * wet-cobblestone courtyard diorama, articulated CasterRig (floating grimoire + mapped sigil)
 * and reactive TargetRig (impact recoil + elemental hit flash + lingering scorch decals),
 * camera presets, hex picking, and drives `FoundryDriver` + `FoundryRealizer`.
 */
import * as THREE from 'three/webgpu';
import { color, float } from 'three/tsl';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  EVfxAnchorKind,
  EVfxEnergy,
  EVfxQualityTier,
  EVfxRecipeCategory,
  EVfxStealPolicy,
  EVfxUsageKind,
  cloneStyle,
  cloneUsage,
  createDefaultStyle,
  createDefaultUsage,
  type IVfxBudgetSnapshot,
  type IVfxRecipe,
  type IVfxStyle,
  type IVfxUsageConfig,
  type IVfxVec3,
} from '../contracts/types';
import {
  clearRecipeOverride,
  getAllRecipes,
  getRecipeAnticipationMs,
  getRecipeById,
  getSequenceForRecipe,
  registerRecipeOverride,
  resolveCasterSigil,
} from '../data/catalog';
import { preloadArcaneTextures } from '../nodes/arcaneTextures';
import { preloadVfxTextures } from '../nodes/vfxTextures';
import { FoundryDriver, type IFoundryTickOptions } from '../runtime/driver';
import { createFoundryRealizer, type FoundryRealizer } from '../runtime/realizer';
import { CasterRig } from './CasterRig';
import {
  axialToWorld,
  buildCourtyardDiorama,
  type IHexCell,
} from './CourtyardDiorama';
import { decideDeviceRecovery, getWebGpuRecoveryDelayMs } from './deviceRecovery';
import {
  buildAllVfxGalleryLayout,
  buildNeighborPrewarmOrder,
  type IAllVfxGallerySlot,
} from './galleryLayout';
import { TargetRig } from './TargetRig';
import {
  createAtmosphereWaterFoliage,
  type IAtmosphereWaterFoliage,
} from './AtmosphereWaterFoliage';
import {
  DEFAULT_RENDER_SETTINGS,
  EWeatherPreset,
  clampRenderSettings,
  evaluateDynamicSpellLightState,
  getWeatherParameters,
  resolveImpactElementColor,
  type IRenderEngineSettings,
} from './engineConfig';
import {
  createGpuParticleEngine,
  type IGpuParticleEngine,
} from './GpuParticleEngine';
import {
  CameraShakeController,
  createImpactDebrisSystem,
  type IImpactDebrisSystem,
} from './ImpactDebrisSystem';
import {
  createPostProcessPipeline,
  type IPostProcessPipeline,
} from './PostProcessPipeline';

export type { IHexCell };

export enum ECameraPreset {
  Tabletop = 0,
  CloseUp = 1,
  Overview = 2,
  LowAngle = 3,
  Gallery = 4,
}

export interface IStageTelemetry {
  backend: string;
  isSoftwareAdapter: boolean;
  bloomActive: boolean;
  fps: number;
  frameMs: number;
  drawCalls: number;
  triangles: number;
  pipelines: number;
  activeInstances: number;
  pooledInstances: number;
  estimatedVfxDraws: number;
  peakRecipeDraws: number;
  budget: IVfxBudgetSnapshot;
  transportSeconds: number;
  normalizedProgress: number;
  anticipationFraction: number;
  phase: 'anticipate' | 'active' | 'idle';
  error: string;
}

export interface IStageInitOptions {
  container: HTMLElement;
  onTelemetry: (telemetry: IStageTelemetry) => void;
  onHexSelected: (cell: IHexCell, isCaster: boolean) => void;
}

interface IWebGpuProbeResult {
  available: boolean;
  isSoftwareAdapter: boolean;
  reason?: string;
}

async function probeWebGpuAdapter(): Promise<IWebGpuProbeResult> {
  if (typeof navigator === 'undefined') {
    return { available: false, isSoftwareAdapter: false, reason: 'WebGPU is unavailable in this environment.' };
  }
  const gpu = (navigator as Navigator & {
    gpu?: {
      requestAdapter?: (opts?: { powerPreference?: string; fallbackAdapter?: boolean }) => Promise<unknown>;
    };
  }).gpu;
  if (!gpu || typeof gpu.requestAdapter !== 'function') {
    return {
      available: false,
      isSoftwareAdapter: false,
      reason: 'WebGPU is required to run ORC VFX Foundry. Open in a WebGPU-enabled browser (Chrome 113+, Edge 113+, Safari 18+, or Firefox Nightly).',
    };
  }
  try {
    const rawAdapter =
      (await gpu.requestAdapter({ powerPreference: 'high-performance' })) ??
      (await gpu.requestAdapter());
    if (!rawAdapter || typeof rawAdapter !== 'object') {
      return {
        available: false,
        isSoftwareAdapter: false,
        reason: 'No WebGPU adapter is available on this device. Enable hardware acceleration and WebGPU in your browser settings.',
      };
    }
    const adapter = rawAdapter as {
      isFallbackAdapter?: boolean;
      info?: {
        isFallbackAdapter?: boolean;
        vendor?: string;
        architecture?: string;
        description?: string;
      };
    };
    const desc = `${adapter.info?.vendor ?? ''} ${adapter.info?.architecture ?? ''} ${adapter.info?.description ?? ''}`;
    const isSoftwareAdapter = Boolean(
      adapter.isFallbackAdapter ||
      adapter.info?.isFallbackAdapter ||
      /SwiftShader|llvmpipe|softpipe|Software|Basic Render|WARP/i.test(desc),
    );
    return { available: true, isSoftwareAdapter };
  } catch (err) {
    return {
      available: false,
      isSoftwareAdapter: false,
      reason: err instanceof Error ? err.message : 'Unable to query WebGPU adapter.',
    };
  }
}

function destroyWebGpuDeviceSync(renderer: THREE.WebGPURenderer | null): void {
  if (!renderer) return;
  try {
    const backend = renderer.backend as { device?: { destroy?: () => void } } | undefined;
    backend?.device?.destroy?.();
  } catch {
    // Ignore already-lost device errors during teardown
  }
}

function buildAnchorMarker(hexColor: number): THREE.Mesh {
  const geom = new THREE.RingGeometry(0.43, 0.465, 6);
  geom.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicNodeMaterial();
  mat.colorNode = color(hexColor);
  mat.opacityNode = float(0.24);
  mat.transparent = true;
  mat.depthWrite = false;
  mat.side = THREE.DoubleSide;
  const mesh = new THREE.Mesh(geom, mat);
  mesh.position.y = 0.014;
  return mesh;
}

function buildAreaZoneRing(): THREE.Group {
  const group = new THREE.Group();
  const outerGeom = new THREE.RingGeometry(0.965, 1.0, 48);
  outerGeom.rotateX(-Math.PI / 2);
  const outerMat = new THREE.MeshBasicNodeMaterial();
  outerMat.colorNode = color(0xc9a25b);
  outerMat.opacityNode = float(0.58);
  outerMat.transparent = true;
  outerMat.depthWrite = false;
  outerMat.side = THREE.DoubleSide;
  group.add(new THREE.Mesh(outerGeom, outerMat));

  const fillGeom = new THREE.CircleGeometry(0.965, 48);
  fillGeom.rotateX(-Math.PI / 2);
  const fillMat = new THREE.MeshBasicNodeMaterial();
  fillMat.colorNode = color(0x7c5eff);
  fillMat.opacityNode = float(0.08);
  fillMat.transparent = true;
  fillMat.depthWrite = false;
  fillMat.side = THREE.DoubleSide;
  group.add(new THREE.Mesh(fillGeom, fillMat));

  group.position.y = 0.022;
  group.visible = false;
  return group;
}

export class FoundryStageController {
  private readonly container: HTMLElement;
  private readonly onTelemetry: (telemetry: IStageTelemetry) => void;
  private readonly onHexSelected: (cell: IHexCell, isCaster: boolean) => void;

  private renderer: THREE.WebGPURenderer | null = null;
  private postPipeline: IPostProcessPipeline | null = null;
  private renderPipeline: THREE.RenderPipeline | null = null;
  private scenePassTarget: THREE.RenderTarget | null = null;
  private envRenderTarget: THREE.RenderTarget | null = null;
  private readonly cullFrustum = new THREE.Frustum();
  private readonly cullProjScreen = new THREE.Matrix4();
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 140);
  private controls: OrbitControls | null = null;

  private realizer: FoundryRealizer;
  private driver: FoundryDriver;
  private hexCells: IHexCell[] = [];
  private hexMesh: THREE.InstancedMesh | null = null;
  private torchLights: THREE.PointLight[] = [];
  private torchEmbers: THREE.Mesh[] = [];
  private disposeCourtyard: (() => void) | null = null;
  private setGroundWeather: ((wetness: number, snowAccumulation: number, rainRipples: number) => void) | null = null;
  private updateGroundTime: ((elapsedSec: number) => void) | null = null;
  private atmosphere: IAtmosphereWaterFoliage;
  private gpuParticles: IGpuParticleEngine;
  private debrisSystem: IImpactDebrisSystem;
  private cameraShake = new CameraShakeController();
  private readonly spellCastLight = new THREE.PointLight(0xff7a22, 0, 10.5, 1.85);
  private readonly spellProjectileLight = new THREE.PointLight(0xff7a22, 0, 12.5, 1.8);
  private readonly spellImpactLight = new THREE.PointLight(0xff7a22, 0, 16.5, 1.7);
  private renderSettings: IRenderEngineSettings = { ...DEFAULT_RENDER_SETTINGS };
  private impactTriggeredForCast = false;
  private readonly scratchImpactProj = new THREE.Vector3();
  private readonly appliedShakeOffset = new THREE.Vector3();
  private casterRig: CasterRig;
  private targetRig: TargetRig;
  private casterMarker: THREE.Mesh;
  private targetMarker: THREE.Mesh;
  private areaZoneRing: THREE.Group;

  private casterPos: IVfxVec3 = { x: -2.0, y: 0, z: 1.0 };
  private targetPos: IVfxVec3 = { x: 2.0, y: 0, z: -0.8 };

  private activeRecipeId = 'spell.arcane-barrage';
  private allShowcaseMode = false;
  private savedBudgetCeiling = 180;
  private savedStealPolicy: EVfxStealPolicy = EVfxStealPolicy.Oldest;
  private activeStyle: IVfxStyle = createDefaultStyle();
  private activeUsage: IVfxUsageConfig = createDefaultUsage();
  private intensityMultiplier = 1.0;
  private motion = 1.0;
  private quality: EVfxQualityTier = EVfxQualityTier.High;
  private seed = 1042;
  private loopEnabled = true;
  private playing = true;
  private bloomEnabled = true;
  private isSoftwareAdapter = false;
  private backendLabel = 'WebGPU (TSL)';
  private initError = '';

  private transportSeconds = 0;
  private castStartSeconds = 0;
  private activeAnticipationSec = 0.68;
  private activeImpactSec = 1.5;
  private activeHasImpact = true;
  private activeCycleDuration = 2.85;
  private isScrubbing = false;
  private placeCasterMode = false;

  private camGoalPos: THREE.Vector3 | null = null;
  private camGoalTarget: THREE.Vector3 | null = null;

  private frameHandle = 0;
  private recoveryTimer = 0;
  private prewarmTimer = 0;
  private prewarmInFlight = false;
  private prewarmQueue: string[] = [];
  private galleryHydrationQueue: IAllVfxGallerySlot[] = [];
  private galleryHydrationStyle: IVfxStyle | null = null;
  private galleryHydrationTimer = 0;
  private galleryHydrationInFlight = false;
  private gallerySessionId = 0;
  private gallerySlotSeedCursor = 0;
  private readonly compiledPipelineKeys = new Set<string>();
  private hasRenderedFirstFrame = false;
  private lastWallMs = 0;
  private smoothFrameMs = 16.6;
  private lastTelemetryWallMs = 0;
  private needsSoftwareRender = true;
  private disposed = false;
  private isUnloading = false;
  private isRecovering = false;
  private deviceLossCount = 0;
  private hasInitialCast = false;

  private readonly scratchTickOptions: IFoundryTickOptions = {
    seconds: 0,
    motion: 1,
    quality: EVfxQualityTier.High,
    intensityMultiplier: 1,
    styleOverride: undefined,
    usageOverride: undefined,
    keepExpiredForScrub: false,
  };
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2();
  private pointerDownX = 0;
  private pointerDownY = 0;
  private resizeObserver: ResizeObserver | null = null;

  constructor(options: IStageInitOptions) {
    this.container = options.container;
    this.onTelemetry = options.onTelemetry;
    this.onHexSelected = options.onHexSelected;
    preloadArcaneTextures();
    preloadVfxTextures();

    const vfxGroup = new THREE.Group();
    vfxGroup.name = 'board-vfx-layer';
    this.scene.add(vfxGroup);

    this.realizer = createFoundryRealizer({ root: vfxGroup });
    this.driver = new FoundryDriver({
      realizer: this.realizer,
      budget: { ceiling: 180, stealPolicy: EVfxStealPolicy.Oldest },
    });

    this.casterRig = new CasterRig();
    this.targetRig = new TargetRig();
    this.casterMarker = buildAnchorMarker(0xd4a95e);
    this.targetMarker = buildAnchorMarker(0xd4625a);
    this.areaZoneRing = buildAreaZoneRing();

    const courtyard = buildCourtyardDiorama(this.scene);
    this.hexCells = courtyard.hexCells;
    this.hexMesh = courtyard.hexMesh;
    this.torchLights = courtyard.torchLights;
    this.torchEmbers = courtyard.torchEmbers;
    this.setGroundWeather = courtyard.setWeatherSurface;
    this.updateGroundTime = courtyard.updateSurfaceTime;
    this.disposeCourtyard = courtyard.dispose;

    this.atmosphere = createAtmosphereWaterFoliage(this.scene);
    this.gpuParticles = createGpuParticleEngine(this.scene);
    this.debrisSystem = createImpactDebrisSystem(this.scene);
    this.applyWeatherPreset(this.renderSettings.weather);

    this.scene.add(this.casterRig.root);
    this.scene.add(this.targetRig.root);
    this.scene.add(this.casterMarker);
    this.scene.add(this.targetMarker);
    this.scene.add(this.areaZoneRing);
    this.scene.add(this.spellCastLight);
    this.scene.add(this.spellProjectileLight);
    this.scene.add(this.spellImpactLight);

    this.setCasterTargetCells(-2, 1, 2, -1);

    window.addEventListener('pagehide', this.handlePageUnload);
    window.addEventListener('beforeunload', this.handlePageUnload);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);

    void this.initRenderer();
  }

  private handlePageUnload = (): void => {
    this.isUnloading = true;
    this.cancelFrameLoop();
    window.clearTimeout(this.recoveryTimer);
    // Destroy the WebGPU device synchronously so Dawn resolves device.lost with
    // reason="destroyed" instead of "unknown" ("A valid external Instance reference no longer exists.")
    destroyWebGpuDeviceSync(this.renderer);
  };

  private handleVisibilityChange = (): void => {
    if (this.disposed || this.isUnloading || this.isRecovering) return;
    if (document.hidden) {
      this.cancelFrameLoop();
    } else if (this.renderer) {
      this.lastWallMs = Date.now();
      this.needsSoftwareRender = true;
      this.scheduleNextFrame();
    }
  };

  private cancelFrameLoop(): void {
    window.cancelAnimationFrame(this.frameHandle);
    window.clearTimeout(this.frameHandle);
    this.frameHandle = 0;
  }

  private attachRendererGuards(candidate: THREE.WebGPURenderer): void {
    candidate.onDeviceLost = (info) => {
      this.handleDeviceLost(candidate, {
        api: info?.api,
        reason: info?.reason ?? null,
        message: info?.message ?? '',
      });
    };
    candidate.onError = (errInfo) => {
      if (this.disposed || this.isUnloading || candidate !== this.renderer) return;
      const msg = typeof errInfo === 'string' ? errInfo : String((errInfo as { message?: string })?.message ?? errInfo);
      console.warn('[ORC VFX Foundry] GPU backend warning:', msg);
    };
  }

  private handleDeviceLost(
    sourceRenderer: THREE.WebGPURenderer,
    info: { api?: string; reason?: string | null; message?: string },
  ): void {
    const isActiveRenderer = sourceRenderer === this.renderer;
    const tentativeCount = this.deviceLossCount + 1;
    const action = decideDeviceRecovery({
      disposed: this.disposed,
      unloading: this.isUnloading,
      isActiveRenderer,
      reason: info.reason,
      lossCount: tentativeCount,
    });

    if (action === 'ignore') return;

    this.deviceLossCount = tentativeCount;
    if (this.isRecovering) return;
    this.isRecovering = true;
    this.cancelFrameLoop();

    if (action === 'fail') {
      this.initError = 'WebGPU device was lost repeatedly. Click Retry WebGPU or refresh the page to restore rendering.';
      this.backendLabel = 'WebGPU Unavailable';
      this.emitTelemetry(0, 0);
      return;
    }

    const savedCamPos = this.camera.position.clone();
    const savedCamTarget = this.controls ? this.controls.target.clone() : new THREE.Vector3(0, 0.55, 0);
    const delayMs = getWebGpuRecoveryDelayMs(this.deviceLossCount);

    console.warn(
      `[ORC VFX Foundry] WebGPU device lost (${info.reason ?? 'unknown'}). Recovering WebGPU device in ${delayMs}ms...`,
    );

    this.teardownRenderer();

    window.clearTimeout(this.recoveryTimer);
    this.recoveryTimer = window.setTimeout(() => {
      if (this.disposed || this.isUnloading) return;
      void this.initRenderer(savedCamPos, savedCamTarget);
    }, delayMs);
  }

  private cancelGalleryHydration(): void {
    this.gallerySessionId += 1;
    this.galleryHydrationQueue.length = 0;
    this.galleryHydrationStyle = null;
    window.clearTimeout(this.galleryHydrationTimer);
    this.galleryHydrationTimer = 0;
    this.galleryHydrationInFlight = false;
  }

  private teardownRenderer(): void {
    this.cancelFrameLoop();
    this.cancelGalleryHydration();
    window.clearTimeout(this.prewarmTimer);
    this.prewarmTimer = 0;
    this.prewarmInFlight = false;
    this.compiledPipelineKeys.clear();
    this.hasRenderedFirstFrame = false;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;

    if (this.scene.environment) {
      this.scene.environment = null;
    }
    if (this.envRenderTarget) {
      this.envRenderTarget.dispose();
      this.envRenderTarget = null;
    }
    if (this.postPipeline) {
      this.postPipeline.dispose();
      this.postPipeline = null;
    }
    this.renderPipeline = null;
    this.scenePassTarget = null;

    const oldRenderer = this.renderer;
    this.renderer = null;

    this.controls?.dispose();
    this.controls = null;

    if (oldRenderer) {
      oldRenderer.onDeviceLost = () => {};
      oldRenderer.onError = () => {};
      const dom = oldRenderer.domElement;
      dom.removeEventListener('pointerdown', this.handlePointerDown);
      dom.removeEventListener('pointerup', this.handlePointerUp);
      if (dom.parentElement === this.container) {
        this.container.removeChild(dom);
      }
      destroyWebGpuDeviceSync(oldRenderer);
      void Promise.resolve(oldRenderer.dispose()).catch(() => {
        // Ignore disposal errors on an already-lost device
      });
    }
  }

  private async initRenderer(
    restoreCamPos?: THREE.Vector3,
    restoreCamTarget?: THREE.Vector3,
  ): Promise<void> {
    const probe = await probeWebGpuAdapter();
    if (this.disposed || this.isUnloading) return;

    if (!probe.available) {
      this.isRecovering = false;
      this.initError = probe.reason ?? 'WebGPU is required to run ORC VFX Foundry.';
      this.backendLabel = 'WebGPU Unavailable';
      this.emitTelemetry(0, 0);
      return;
    }

    this.isSoftwareAdapter = probe.isSoftwareAdapter;

    const width = Math.max(320, this.container.clientWidth);
    const height = Math.max(240, this.container.clientHeight);
    this.camera.aspect = width / height;
    if (restoreCamPos && restoreCamTarget) {
      this.camera.position.copy(restoreCamPos);
      this.camera.lookAt(restoreCamTarget);
    } else {
      this.camera.position.set(0.4, 8.6, 9.8);
      this.camera.lookAt(0, 0.5, 0);
    }
    this.camera.updateProjectionMatrix();

    let created: THREE.WebGPURenderer | null = null;
    try {
      created = new THREE.WebGPURenderer({
        antialias: !this.isSoftwareAdapter,
        powerPreference: 'high-performance',
      });
      this.attachRendererGuards(created);
      await created.init();

      // Strictly enforce pure WebGPU backend (never accept silent WebGL backend fallback)
      const backend = created.backend as { isWebGLBackend?: boolean } | undefined;
      if (backend?.isWebGLBackend) {
        created.onDeviceLost = () => {};
        created.onError = () => {};
        void Promise.resolve(created.dispose()).catch(() => {});
        this.isRecovering = false;
        this.initError = 'WebGPU backend could not be initialized on this browser. Enable WebGPU hardware acceleration to run this stage.';
        this.backendLabel = 'WebGPU Unavailable';
        this.emitTelemetry(0, 0);
        return;
      }

      this.backendLabel = 'WebGPU (TSL)';
    } catch (err) {
      if (created) {
        created.onDeviceLost = () => {};
        created.onError = () => {};
        destroyWebGpuDeviceSync(created);
        void Promise.resolve(created.dispose()).catch(() => {});
      }
      this.isRecovering = false;
      this.initError = err instanceof Error ? err.message : 'Unable to initialize WebGPU renderer.';
      this.backendLabel = 'WebGPU Unavailable';
      this.emitTelemetry(0, 0);
      return;
    }

    if (this.disposed || this.isUnloading) {
      created.onDeviceLost = () => {};
      created.onError = () => {};
      destroyWebGpuDeviceSync(created);
      void Promise.resolve(created.dispose()).catch(() => {});
      return;
    }

    this.renderer = created;
    this.initError = '';
    this.isRecovering = false;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = !this.isSoftwareAdapter;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.info.autoReset = false;
    // Cap DPR at 1.25 on hardware WebGPU adapters (61% less fill-rate on 2x displays) and 1.0 on software adapters
    this.renderer.setPixelRatio(this.isSoftwareAdapter ? 1 : Math.min(window.devicePixelRatio || 1, 1.25));
    this.renderer.setSize(width, height);

    // Calibrated RoomEnvironment reflections bring hammered armor, antique gold & wet cobblestone puddles alive
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const envScene = new RoomEnvironment();
      const envTarget = pmrem.fromScene(envScene, 0.04);
      this.envRenderTarget = envTarget;
      this.scene.environment = envTarget.texture;
      this.scene.environmentIntensity = 0.28;
      envScene.dispose();
      pmrem.dispose();
    } catch {
      // Lights remain active on restricted drivers
    }

    // Cinematic WebGPU TSL RenderPipeline (HDR Bloom, Anamorphic Flare, Heat Shimmer, CA, DoF, Grading, FXAA)
    this.rebuildPostPipeline();

    const dom = this.renderer.domElement;
    dom.style.width = '100%';
    dom.style.height = '100%';
    dom.style.display = 'block';
    dom.dataset.testid = 'foundry-canvas';
    this.container.appendChild(dom);

    this.controls = new OrbitControls(this.camera, dom);
    if (restoreCamTarget) {
      this.controls.target.copy(restoreCamTarget);
    } else {
      this.controls.target.set(0, 0.55, 0);
    }
    this.controls.enableDamping = !this.isSoftwareAdapter;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 3.0;
    this.controls.maxDistance = 30.0;
    this.controls.maxPolarAngle = Math.PI * 0.47;
    this.controls.addEventListener('start', () => {
      this.camGoalPos = null;
      this.camGoalTarget = null;
    });
    this.controls.addEventListener('change', () => {
      this.needsSoftwareRender = true;
    });

    dom.addEventListener('pointerdown', this.handlePointerDown);
    dom.addEventListener('pointerup', this.handlePointerUp);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);

    if (!this.hasInitialCast) {
      this.hasInitialCast = true;
      this.castActiveRecipe();
    } else {
      this.needsSoftwareRender = true;
      this.updateStageActors();
    }

    this.prioritizePrewarmAround(this.activeRecipeId);
    this.lastWallMs = Date.now();
    this.scheduleNextFrame();
  }

  /**
   * Asynchronously pre-compiles a hidden pooled rig or decal mesh against the exact target
   * WebGPU render pass (HalfFloat bloom PassNode target for single-VFX inspection, or direct
   * swapchain for ALL VFX gallery mode) without ever flashing on screen or stalling the main loop.
   */
  private async compileObjectForActivePass(
    obj: THREE.Object3D,
    forBloomPass?: boolean,
  ): Promise<void> {
    if (!this.renderer || this.disposed || this.isUnloading || this.isRecovering) {
      return;
    }

    const useBloomTarget =
      forBloomPass !== undefined
        ? Boolean(forBloomPass && this.renderPipeline && this.scenePassTarget && !this.isSoftwareAdapter)
        : Boolean(
            this.bloomEnabled &&
              this.renderPipeline &&
              this.scenePassTarget &&
              !this.isSoftwareAdapter &&
              !this.allShowcaseMode,
          );
    const passKey = `${obj.id}:${useBloomTarget ? 'b' : 'd'}`;
    if (this.compiledPipelineKeys.has(passKey)) {
      return;
    }

    this.compiledPipelineKeys.add(passKey);
    const prevRootVis = obj.visible;
    const savedChildren: Array<{ child: THREE.Object3D; vis: boolean; culled: boolean }> = [];
    obj.visible = true;
    obj.traverse((child) => {
      if (child !== obj) {
        savedChildren.push({ child, vis: child.visible, culled: child.frustumCulled });
        child.visible = true;
        child.frustumCulled = false;
      }
    });

    const prevTarget = this.renderer.getRenderTarget();
    let compilePromise: Promise<unknown> | null = null;
    try {
      this.renderer.setRenderTarget(useBloomTarget && this.scenePassTarget ? this.scenePassTarget : null);
      // Synchronous traversal + pipeline creation starts here; visibility & target restore immediately below
      compilePromise = this.renderer.compileAsync(obj, this.camera, this.scene);
    } catch {
      compilePromise = null;
    } finally {
      this.renderer.setRenderTarget(prevTarget);
      obj.visible = prevRootVis;
      for (let i = 0; i < savedChildren.length; i += 1) {
        const entry = savedChildren[i];
        entry.child.visible = entry.vis;
        entry.child.frustumCulled = entry.culled;
      }
    }

    if (compilePromise) {
      try {
        await compilePromise;
      } catch {
        // Ignore compilation cancellations on device teardown
      }
    }
  }

  private prioritizePrewarmAround(recipeId: string): void {
    const order = buildNeighborPrewarmOrder(getAllRecipes(), recipeId);
    this.prewarmQueue = order;
    this.schedulePrewarmStep(60);
  }

  private schedulePrewarmStep(delayMs = 22): void {
    if (
      this.disposed ||
      this.isUnloading ||
      this.isRecovering ||
      this.isSoftwareAdapter ||
      this.allShowcaseMode
    ) {
      return;
    }
    if (this.prewarmTimer !== 0 || this.prewarmInFlight || this.prewarmQueue.length === 0) return;

    this.prewarmTimer = window.setTimeout(() => {
      this.prewarmTimer = 0;
      void this.pumpPrewarmStep();
    }, delayMs);
  }

  private async pumpPrewarmStep(): Promise<void> {
    if (
      this.disposed ||
      this.isUnloading ||
      this.isRecovering ||
      this.isSoftwareAdapter ||
      this.allShowcaseMode ||
      !this.renderer ||
      this.prewarmInFlight
    ) {
      return;
    }

    // Wait until at least one frame has rendered so PassNode's HalfFloat render target is sized
    if (!this.hasRenderedFirstFrame) {
      this.schedulePrewarmStep(80);
      return;
    }

    const nextId = this.prewarmQueue.shift();
    if (!nextId) return;

    this.prewarmInFlight = true;
    try {
      const recipe = getRecipeById(nextId);
      if (recipe) {
        const root = this.realizer.prewarmRecipe(recipe.id);
        if (root) {
          await this.compileObjectForActivePass(root);
        }

        // Also pre-compile linked impact recipe if this spell triggers one
        const seq = getSequenceForRecipe(recipe.id);
        if (seq) {
          for (let i = 0; i < seq.steps.length; i += 1) {
            const stepId = seq.steps[i].recipeId;
            if (stepId !== recipe.id) {
              const stepRoot = this.realizer.prewarmRecipe(stepId);
              if (stepRoot) {
                await this.compileObjectForActivePass(stepRoot);
              }
            }
          }
        }

        // Pre-compile stage-owned caster sigil + target impact decal for this recipe's energy look
        const sigilSpec = resolveCasterSigil(recipe);
        if (sigilSpec) {
          const sigilMesh = this.casterRig.prewarmSigil(sigilSpec);
          await this.compileObjectForActivePass(sigilMesh);
        }
        const decalMesh = this.targetRig.prewarmImpactDecal(recipe.primaryLook);
        await this.compileObjectForActivePass(decalMesh);
      }
    } finally {
      this.prewarmInFlight = false;
      if (this.prewarmQueue.length > 0) {
        this.schedulePrewarmStep(18);
      }
    }
  }

  private handleResize(): void {
    if (!this.renderer || this.disposed) return;
    const width = Math.max(240, this.container.clientWidth);
    const height = Math.max(200, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.needsSoftwareRender = true;
  }

  private handlePointerDown = (ev: PointerEvent): void => {
    this.pointerDownX = ev.clientX;
    this.pointerDownY = ev.clientY;
  };

  private handlePointerUp = (ev: PointerEvent): void => {
    if (!this.renderer || !this.hexMesh || this.allShowcaseMode) return;
    const dist = Math.hypot(ev.clientX - this.pointerDownX, ev.clientY - this.pointerDownY);
    if (dist > 6) return;

    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    this.pointerNdc.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hits = this.raycaster.intersectObject(this.hexMesh, false);
    if (hits.length === 0) return;

    const idx = hits[0].instanceId;
    if (idx === undefined || idx < 0 || idx >= this.hexCells.length) return;
    const cell = this.hexCells[idx];

    const placeCaster = this.placeCasterMode || ev.shiftKey;
    if (placeCaster) {
      this.casterPos = { x: cell.x, y: 0, z: cell.z };
    } else {
      this.targetPos = { x: cell.x, y: 0, z: cell.z };
    }
    this.syncTokenMarkers();
    this.onHexSelected(cell, placeCaster);
    this.castActiveRecipe();
  };

  private setCasterTargetCells(cq: number, cr: number, tq: number, tr: number): void {
    const cw = axialToWorld(cq, cr);
    const tw = axialToWorld(tq, tr);
    this.casterPos = { x: cw.x, y: 0, z: cw.z };
    this.targetPos = { x: tw.x, y: 0, z: tw.z };
    this.syncTokenMarkers();
  }

  private syncTokenMarkers(): void {
    const recipe = getRecipeById(this.activeRecipeId);
    const isBetween = recipe?.anchor === EVfxAnchorKind.Between;
    const isSpell = recipe !== undefined && recipe.category === EVfxRecipeCategory.Spell;
    const isProp = recipe !== undefined && recipe.category === EVfxRecipeCategory.Prop;
    const usageKind = this.activeUsage.kind;
    const isOriginZone =
      usageKind === EVfxUsageKind.OriginSpiral || usageKind === EVfxUsageKind.OriginRing;
    const isFloorZone =
      usageKind === EVfxUsageKind.AreaScatter || usageKind === EVfxUsageKind.TargetRing;
    const showZoneRing = !isProp && usageKind !== EVfxUsageKind.TargetToTarget;

    if (showZoneRing) {
      const zoneCenter = isOriginZone ? this.casterPos : this.targetPos;
      this.areaZoneRing.visible = true;
      this.areaZoneRing.position.set(zoneCenter.x, 0.022, zoneCenter.z);
      const r = Math.max(0.5, this.activeUsage.areaRadius * this.activeStyle.scale);
      this.areaZoneRing.scale.set(r, 1, r);
    } else {
      this.areaZoneRing.visible = false;
    }

    const yaw = Math.atan2(this.targetPos.x - this.casterPos.x, this.targetPos.z - this.casterPos.z);
    const showCaster = isSpell || isOriginZone;

    this.casterRig.root.visible = showCaster;
    this.casterMarker.visible = showCaster;
    this.casterRig.root.position.set(this.casterPos.x, 0, this.casterPos.z);
    this.casterRig.root.rotation.y = yaw;
    this.casterMarker.position.set(this.casterPos.x, 0.016, this.casterPos.z);

    this.targetRig.root.position.set(this.targetPos.x, 0, this.targetPos.z);
    this.targetRig.root.rotation.y = yaw + Math.PI;
    this.targetMarker.position.set(this.targetPos.x, 0.016, this.targetPos.z);

    if (isBetween) {
      this.targetRig.root.visible = !isFloorZone && !isOriginZone;
      this.targetMarker.visible = !isOriginZone;
    } else {
      this.targetRig.root.visible =
        !isProp && !isFloorZone && !isOriginZone && recipe?.anchor === EVfxAnchorKind.Actor;
      this.targetMarker.visible = !isOriginZone;
    }
  }

  private updateStageActors(): void {
    if (!this.allShowcaseMode) {
      const recipe = getRecipeById(this.activeRecipeId);
      const elapsed = Math.max(0, this.transportSeconds - this.castStartSeconds);
      this.casterRig.update({
        elapsedSec: elapsed,
        anticipationSec: this.activeAnticipationSec,
        totalSec: this.activeCycleDuration,
        sigil: recipe ? resolveCasterSigil(recipe) : null,
        motion: this.motion,
        quality: this.quality,
      });

      this.targetRig.update({
        elapsedSec: elapsed,
        impactSec: this.activeImpactSec,
        look: recipe ? recipe.primaryLook : EVfxEnergy.Arcane,
        hasImpact: this.activeHasImpact && this.targetRig.root.visible,
        motion: this.motion,
        quality: this.quality,
      });

      // Drive real-time dynamic HDR VFX PointLights (cast ignition, traveling projectile, impact detonation)
      const lightState = evaluateDynamicSpellLightState({
        recipeId: this.activeRecipeId,
        isLoopProp: recipe ? recipe.durationMs === 0 : false,
        isBetween: recipe ? recipe.anchor === EVfxAnchorKind.Between : false,
        hasImpact: this.activeHasImpact,
        elapsedSec: elapsed,
        anticipationSec: this.activeAnticipationSec,
        impactSec: this.activeImpactSec,
        arcHeight: recipe ? recipe.arcHeight : 1.0,
        casterX: this.casterPos.x,
        casterZ: this.casterPos.z,
        targetX: this.targetPos.x,
        targetZ: this.targetPos.z,
        transportSec: this.transportSeconds,
        motion: this.motion,
        intensityMul: this.intensityMultiplier,
      });

      this.spellCastLight.color.setHex(lightState.colorHex);
      this.spellCastLight.intensity = lightState.castIntensity;
      this.spellCastLight.position.set(lightState.castX, lightState.castY, lightState.castZ);

      this.spellProjectileLight.color.setHex(lightState.colorHex);
      this.spellProjectileLight.intensity = lightState.projectileIntensity;
      this.spellProjectileLight.position.set(lightState.projectileX, lightState.projectileY, lightState.projectileZ);

      this.spellImpactLight.color.setHex(lightState.colorHex);
      this.spellImpactLight.intensity = lightState.impactIntensity;
      this.spellImpactLight.position.set(lightState.impactX, lightState.impactY, lightState.impactZ);
    } else {
      this.spellCastLight.intensity = 0;
      this.spellProjectileLight.intensity = 0;
      this.spellImpactLight.intensity = 0;
    }

    // Subtle deterministic ember shimmer on the perimeter gothic sanctum braziers
    for (let i = 0; i < this.torchLights.length; i += 1) {
      const phase = this.transportSeconds * (5.2 + i * 1.1) * this.motion + i * 2.3;
      const flicker = 0.88 + Math.sin(phase) * 0.08 + Math.sin(phase * 2.3) * 0.04;
      this.torchLights[i].intensity = 2.2 * flicker;
      const ember = this.torchEmbers[i];
      if (ember) {
        ember.scale.set(1, 0.9 + flicker * 0.25, 1);
      }
    }
  }

  private scheduleNextFrame(): void {
    if (this.disposed || this.isUnloading || this.isRecovering || document.hidden) return;
    if (this.isSoftwareAdapter) {
      this.frameHandle = window.setTimeout(() => this.tickFrame(), 220);
    } else {
      this.frameHandle = window.requestAnimationFrame(() => this.tickFrame());
    }
  }

  private tickFrame(): void {
    if (this.disposed || this.isUnloading || this.isRecovering || document.hidden || !this.renderer) return;

    const nowWall = Date.now();
    const dt = Math.min(0.1, Math.max(0.001, (nowWall - this.lastWallMs) / 1000));
    this.lastWallMs = nowWall;

    // Remove previous frame's camera shake offset before OrbitControls/camera preset updates
    if (this.appliedShakeOffset.lengthSq() > 0) {
      this.camera.position.sub(this.appliedShakeOffset);
      this.appliedShakeOffset.set(0, 0, 0);
    }

    let cameraMoved = false;
    if (this.camGoalPos && this.camGoalTarget && this.controls) {
      cameraMoved = true;
      const alpha = this.isSoftwareAdapter ? 1 : 1 - Math.exp(-7.5 * dt);
      this.camera.position.lerp(this.camGoalPos, alpha);
      this.controls.target.lerp(this.camGoalTarget, alpha);
      if (this.camera.position.distanceTo(this.camGoalPos) < 0.04) {
        this.camera.position.copy(this.camGoalPos);
        this.controls.target.copy(this.camGoalTarget);
        this.camGoalPos = null;
        this.camGoalTarget = null;
      }
    }

    this.controls?.update();

    const shouldAdvance = this.playing && !this.isScrubbing;
    if (shouldAdvance) {
      this.transportSeconds += dt;
      if (!this.allShowcaseMode) {
        const elapsed = this.transportSeconds - this.castStartSeconds;
        const recipe = getRecipeById(this.activeRecipeId);
        const isLoopRecipe = recipe ? recipe.durationMs === 0 : false;

        if (!isLoopRecipe && this.loopEnabled && elapsed >= this.activeCycleDuration) {
          this.castStartSeconds = this.transportSeconds;
          this.castActiveRecipeInternal(false);
        }
      }
    }

    const shouldRender = !this.isSoftwareAdapter || shouldAdvance || cameraMoved || this.needsSoftwareRender;
    if (shouldRender) {
      this.needsSoftwareRender = false;
      this.updateStageActors();

      // Update world environment, Gerstner water, wind-reactive grass, and rigid-body debris
      this.updateGroundTime?.(this.transportSeconds);
      this.atmosphere.update(this.transportSeconds, shouldAdvance ? dt : 0);
      this.debrisSystem.update(shouldAdvance ? dt : 0);

      // Drive Caster Anticipation GPU Vortex + Impact Shockwave / Fracture Debris / Camera Shake
      if (!this.allShowcaseMode && shouldAdvance) {
        const elapsed = Math.max(0, this.transportSeconds - this.castStartSeconds);
        const vortexStrength =
          this.activeAnticipationSec > 0.05 && elapsed < this.activeAnticipationSec
            ? Math.sin((elapsed / this.activeAnticipationSec) * Math.PI) * 1.4
            : 0;
        this.gpuParticles.setCasterVortex(
          this.casterPos.x,
          1.22,
          this.casterPos.z,
          vortexStrength,
        );

        if (this.activeHasImpact && !this.impactTriggeredForCast && elapsed >= this.activeImpactSec) {
          this.impactTriggeredForCast = true;
          this.dispatchImpactFeedback();
        }
      } else {
        this.gpuParticles.setCasterVortex(this.casterPos.x, 1.22, this.casterPos.z, 0);
      }

      // Run WebGPU compute shader GPU particle & dynamic weather simulation
      this.gpuParticles.update(
        this.renderer,
        shouldAdvance ? dt : 0.001,
        this.transportSeconds,
        this.isSoftwareAdapter || this.allShowcaseMode,
      );

      // Apply physical damped camera shake offset right before rendering
      const shake = this.cameraShake.step(shouldAdvance ? dt : 0);
      if (shake.x !== 0 || shake.y !== 0 || shake.z !== 0) {
        this.appliedShakeOffset.set(shake.x, shake.y, shake.z);
        this.camera.position.add(this.appliedShakeOffset);
      }

      const focusDist = this.controls
        ? this.camera.position.distanceTo(this.controls.target)
        : 11.5;
      this.postPipeline?.update(this.transportSeconds, shouldAdvance ? dt : 0, focusDist);

      const tickOpts = this.scratchTickOptions;
      tickOpts.seconds = this.transportSeconds;
      tickOpts.motion = this.motion;
      tickOpts.quality = this.allShowcaseMode ? EVfxQualityTier.Low : this.quality;
      tickOpts.intensityMultiplier = this.intensityMultiplier;
      tickOpts.styleOverride = this.allShowcaseMode ? undefined : this.activeStyle;
      tickOpts.usageOverride = this.allShowcaseMode ? undefined : this.activeUsage;
      tickOpts.keepExpiredForScrub = this.isScrubbing || !this.playing;

      if (this.allShowcaseMode) {
        this.camera.updateMatrixWorld();
        this.cullProjScreen.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
        this.cullFrustum.setFromProjectionMatrix(this.cullProjScreen);
        this.realizer.cullToFrustum(this.cullFrustum);
      } else {
        this.realizer.cullToFrustum(null);
      }

      this.driver.tick(tickOpts);

      this.renderer.info.reset();
      const renderStart = Date.now();
      const usePostPipeline = Boolean(
        this.renderPipeline && !this.isSoftwareAdapter && !this.allShowcaseMode,
      );
      try {
        if (usePostPipeline && this.renderPipeline) {
          this.renderPipeline.render();
        } else {
          this.renderer.render(this.scene, this.camera);
        }
        this.hasRenderedFirstFrame = true;
      } catch (err) {
        if (usePostPipeline && this.renderPipeline) {
          // Disable post-processing pipeline if it fails on a restricted WebGPU driver and retry direct WebGPU render
          this.postPipeline?.dispose();
          this.postPipeline = null;
          this.renderPipeline = null;
          try {
            this.renderer.render(this.scene, this.camera);
          } catch {
            this.handleDeviceLost(this.renderer, {
              api: 'WebGPU',
              reason: 'unknown',
              message: err instanceof Error ? err.message : 'WebGPU render error',
            });
            return;
          }
        } else {
          this.handleDeviceLost(this.renderer, {
            api: 'WebGPU',
            reason: 'unknown',
            message: err instanceof Error ? err.message : 'WebGPU render error',
          });
          return;
        }
      }
      const renderElapsed = Math.max(0.5, Date.now() - renderStart);
      this.smoothFrameMs = this.smoothFrameMs * 0.85 + Math.max(dt * 1000, renderElapsed) * 0.15;

      if (nowWall - this.lastTelemetryWallMs >= 200) {
        this.lastTelemetryWallMs = nowWall;
        this.emitTelemetry(renderElapsed, this.smoothFrameMs);
      }
    }

    this.scheduleNextFrame();
  }

  private emitTelemetry(_renderMs: number, frameMs: number): void {
    const state = this.driver.getState();
    const renderInfo = this.renderer?.info.render;
    const memInfo = this.renderer?.info.memory;
    const drawCalls = renderInfo ? renderInfo.drawCalls : 0;
    const triangles = renderInfo ? renderInfo.triangles : 0;
    const pipelines = memInfo ? memInfo.programs : 0;

    const elapsed = Math.max(0, this.transportSeconds - this.castStartSeconds);
    const dur = Math.max(0.1, this.activeCycleDuration);
    const normalizedProgress = Math.min(1, (elapsed % dur) / dur);
    const anticipationFraction =
      this.activeAnticipationSec > 0 ? Math.min(0.65, this.activeAnticipationSec / dur) : 0;
    const phase: 'anticipate' | 'active' | 'idle' =
      this.activeAnticipationSec > 0 && elapsed < this.activeAnticipationSec
        ? 'anticipate'
        : state.activeInstances > 0
          ? 'active'
          : 'idle';

    this.onTelemetry({
      backend: this.backendLabel,
      isSoftwareAdapter: this.isSoftwareAdapter,
      bloomActive: Boolean(
        this.bloomEnabled && this.renderPipeline && !this.isSoftwareAdapter && !this.allShowcaseMode,
      ),
      fps: frameMs > 0 ? Math.min(120, Math.round(1000 / frameMs)) : 0,
      frameMs: Number(frameMs.toFixed(1)),
      drawCalls,
      triangles,
      pipelines,
      activeInstances: state.activeInstances,
      pooledInstances: state.realizer.pooledInstances,
      estimatedVfxDraws: state.realizer.estimatedDraws,
      peakRecipeDraws: state.realizer.peakRecipeDraws,
      budget: state.budget,
      transportSeconds: this.transportSeconds,
      normalizedProgress,
      anticipationFraction,
      phase,
      error: this.initError,
    });
  }

  public retryWebGpu(): void {
    if (this.disposed || this.isUnloading) return;
    this.deviceLossCount = 0;
    this.initError = '';
    this.isRecovering = false;
    this.teardownRenderer();
    void this.initRenderer();
  }

  // =========================================================================
  // PUBLIC SHOWCASE CONTROLS
  // =========================================================================

  public selectRecipe(recipeId: string, autoCast: boolean = true): void {
    if (!getRecipeById(recipeId)) return;
    const wasGallery = this.allShowcaseMode;
    this.activeRecipeId = recipeId;
    if (wasGallery) {
      this.cancelGalleryHydration();
      this.allShowcaseMode = false;
      this.applyPerformanceProfile(false);
      this.realizer.cullToFrustum(null);
      this.driver.setBudgetConfig({
        ceiling: this.savedBudgetCeiling,
        stealPolicy: this.savedStealPolicy,
      });
      this.setCameraPreset(ECameraPreset.Tabletop);
    }
    this.syncTokenMarkers();
    if (autoCast) {
      this.castActiveRecipe();
    }
    this.prioritizePrewarmAround(recipeId);
  }

  private rebuildPostPipeline(): void {
    if (this.postPipeline) {
      this.postPipeline.dispose();
      this.postPipeline = null;
    }
    this.renderPipeline = null;
    this.scenePassTarget = null;

    if (!this.renderer || this.isSoftwareAdapter) return;
    try {
      const pp = createPostProcessPipeline(
        this.renderer,
        this.scene,
        this.camera,
        this.renderSettings,
      );
      this.postPipeline = pp;
      this.renderPipeline = pp.renderPipeline;
    } catch {
      this.postPipeline = null;
      this.renderPipeline = null;
    }
  }

  private applyWeatherPreset(preset: EWeatherPreset): void {
    const wp = getWeatherParameters(preset);
    this.scene.fog = new THREE.FogExp2(wp.fogColorHex, wp.fogDensity);
    this.setGroundWeather?.(wp.wetness, wp.snowAccumulation, wp.rainRippleStrength);
    this.atmosphere.setWeather(preset);
    this.gpuParticles.setWeather(preset);
  }

  private dispatchImpactFeedback(): void {
    const colHex = resolveImpactElementColor(this.activeRecipeId);
    const tx = this.targetPos.x;
    const tz = this.targetPos.z;
    const impactSeed = this.seed + Math.floor(this.transportSeconds * 10);

    this.debrisSystem.triggerImpact(tx, 0.14, tz, colHex, impactSeed, 1.0);
    this.gpuParticles.triggerImpactBlast(tx, 0.48, tz, colHex, 1.15);
    this.atmosphere.triggerSpellShockwave(tx, tz, 1.15);
    this.cameraShake.addTrauma(0.62);

    // Project target world position into normalized screen UV for radial heat-shimmer shockwave
    this.scratchImpactProj.set(tx, 0.55, tz).project(this.camera);
    const sx = this.scratchImpactProj.x * 0.5 + 0.5;
    const sy = 0.5 - this.scratchImpactProj.y * 0.5;
    this.postPipeline?.triggerImpactPulse(sx, sy, 1.0);
  }

  public updateRenderSettings(next: IRenderEngineSettings): void {
    const clamped = clampRenderSettings(next);
    const weatherChanged = clamped.weather !== this.renderSettings.weather;
    const needsPipelineRebuild = this.postPipeline
      ? this.postPipeline.needsRebuildForSettings(clamped)
      : false;

    this.renderSettings = clamped;
    this.bloomEnabled = clamped.bloomEnabled;

    if (weatherChanged) {
      this.applyWeatherPreset(clamped.weather);
    }

    this.gpuParticles.setEnabled(clamped.gpuParticles && !this.allShowcaseMode);
    this.debrisSystem.setEnabled(clamped.impactDebris && !this.allShowcaseMode);
    this.cameraShake.setEnabled(clamped.cameraShake && !this.allShowcaseMode);
    this.atmosphere.setWaterEnabled(clamped.gerstnerWater);
    this.atmosphere.setFoliageEnabled(clamped.windFoliage);
    this.atmosphere.setVolumetricSkyEnabled(clamped.volumetricSky);

    this.applyPerformanceProfile(this.allShowcaseMode);

    if (this.renderer && !this.isSoftwareAdapter) {
      if (needsPipelineRebuild) {
        this.rebuildPostPipeline();
      } else if (this.postPipeline) {
        this.postPipeline.applySettings(clamped, this.renderer);
      }
    }
    this.needsSoftwareRender = true;
  }

  private applyPerformanceProfile(galleryMode: boolean): void {
    if (this.renderer) {
      const baseDpr = this.isSoftwareAdapter
        ? 1
        : galleryMode
          ? 1
          : Math.min(window.devicePixelRatio || 1, 1.25);
      const scaledDpr = galleryMode ? 1 : Math.max(0.65, Math.min(1.6, baseDpr * this.renderSettings.resolutionScale));
      this.renderer.setPixelRatio(scaledDpr);
    }
    this.gpuParticles.setEnabled(this.renderSettings.gpuParticles && !galleryMode);
    this.debrisSystem.setEnabled(this.renderSettings.impactDebris && !galleryMode);
    this.cameraShake.setEnabled(this.renderSettings.cameraShake && !galleryMode);
  }

  /**
   * Progressively hydrates ALL VFX gallery bays closest-to-camera first:
   * - Already-compiled rigs appear on frame 0 with zero stall.
   * - Remaining bays async-compile 2 at a time against the direct WebGPU swapchain pass
   *   so clicking `ALL VFX` never freezes the main thread.
   */
  private startGalleryHydration(): void {
    this.cancelGalleryHydration();
    window.clearTimeout(this.prewarmTimer);
    this.prewarmTimer = 0;
    this.driver.clearAll();

    const slots = buildAllVfxGalleryLayout(getAllRecipes());
    // Sort closest to gallery camera (0, 15.8, 15.4) first so foreground bays light up immediately
    slots.sort((a, b) => {
      const da = a.position.x * a.position.x + (a.position.z - 15.4) * (a.position.z - 15.4);
      const db = b.position.x * b.position.x + (b.position.z - 15.4) * (b.position.z - 15.4);
      return da - db;
    });

    const galleryStyle = cloneStyle(this.activeStyle);
    galleryStyle.scale = Math.max(0.4, this.activeStyle.scale * 0.72);
    this.galleryHydrationStyle = galleryStyle;
    this.gallerySlotSeedCursor = 0;

    if (this.isSoftwareAdapter || !this.renderer) {
      this.driver.spawnAllRecipes(slots, this.transportSeconds, this.seed, galleryStyle);
      this.needsSoftwareRender = true;
      return;
    }

    const pending: IAllVfxGallerySlot[] = [];
    for (let i = 0; i < slots.length; i += 1) {
      const slot = slots[i];
      const warmRoot = this.realizer.prewarmRecipe(slot.recipeId);
      if (warmRoot && this.compiledPipelineKeys.has(`${warmRoot.id}:d`)) {
        const slotIdx = this.gallerySlotSeedCursor;
        this.gallerySlotSeedCursor += 1;
        this.driver.spawnRecipe({
          recipeId: slot.recipeId,
          position: slot.position,
          target: slot.target,
          bornAt: this.transportSeconds - slot.phaseOffsetSec,
          seed: this.seed + slotIdx * 31,
          style: galleryStyle,
          loopOverride: true,
        });
      } else {
        pending.push(slot);
      }
    }

    this.galleryHydrationQueue = pending;
    if (pending.length > 0) {
      this.scheduleGalleryHydrationStep(0);
    }
    this.needsSoftwareRender = true;
  }

  private scheduleGalleryHydrationStep(delayMs = 8): void {
    if (
      this.disposed ||
      this.isUnloading ||
      this.isRecovering ||
      !this.allShowcaseMode ||
      this.galleryHydrationTimer !== 0 ||
      this.galleryHydrationInFlight ||
      this.galleryHydrationQueue.length === 0
    ) {
      return;
    }

    this.galleryHydrationTimer = window.setTimeout(() => {
      this.galleryHydrationTimer = 0;
      void this.pumpGalleryHydrationStep();
    }, delayMs);
  }

  private async pumpGalleryHydrationStep(): Promise<void> {
    if (
      this.disposed ||
      this.isUnloading ||
      this.isRecovering ||
      !this.allShowcaseMode ||
      !this.renderer ||
      this.galleryHydrationInFlight
    ) {
      return;
    }

    const sessionId = this.gallerySessionId;
    const batchSize = 2;
    const batch = this.galleryHydrationQueue.splice(0, batchSize);
    if (batch.length === 0) return;

    this.galleryHydrationInFlight = true;
    try {
      for (let i = 0; i < batch.length; i += 1) {
        if (sessionId !== this.gallerySessionId || !this.allShowcaseMode || this.disposed) {
          return;
        }
        const slot = batch[i];
        const warmRoot = this.realizer.prewarmRecipe(slot.recipeId);
        if (warmRoot) {
          await this.compileObjectForActivePass(warmRoot, false);
        }
        if (sessionId !== this.gallerySessionId || !this.allShowcaseMode || this.disposed) {
          return;
        }
        const slotIdx = this.gallerySlotSeedCursor;
        this.gallerySlotSeedCursor += 1;
        this.driver.spawnRecipe({
          recipeId: slot.recipeId,
          position: slot.position,
          target: slot.target,
          bornAt: this.transportSeconds - slot.phaseOffsetSec,
          seed: this.seed + slotIdx * 31,
          style: this.galleryHydrationStyle ?? this.activeStyle,
          loopOverride: true,
        });
      }
      this.needsSoftwareRender = true;
    } finally {
      this.galleryHydrationInFlight = false;
      if (
        sessionId === this.gallerySessionId &&
        this.allShowcaseMode &&
        this.galleryHydrationQueue.length > 0
      ) {
        this.scheduleGalleryHydrationStep(8);
      }
    }
  }

  public setAllShowcaseMode(enabled: boolean): void {
    if (this.allShowcaseMode === enabled) return;
    this.allShowcaseMode = enabled;
    this.isScrubbing = false;
    this.playing = true;
    this.lastWallMs = Date.now();
    this.applyPerformanceProfile(enabled);

    if (enabled) {
      this.driver.setBudgetConfig({
        ceiling: 2600,
        stealPolicy: EVfxStealPolicy.Oldest,
      });
      this.casterRig.root.visible = false;
      this.targetRig.root.visible = false;
      this.casterMarker.visible = false;
      this.targetMarker.visible = false;
      this.areaZoneRing.visible = false;

      this.activeAnticipationSec = 0;
      this.activeCycleDuration = 3.2;
      this.setCameraPreset(ECameraPreset.Gallery);
      this.startGalleryHydration();
      this.emitTelemetry(0, this.smoothFrameMs);
    } else {
      this.cancelGalleryHydration();
      this.realizer.cullToFrustum(null);
      this.driver.clearAll();
      this.driver.setBudgetConfig({
        ceiling: this.savedBudgetCeiling,
        stealPolicy: this.savedStealPolicy,
      });
      this.syncTokenMarkers();
      this.setCameraPreset(ECameraPreset.Tabletop);
      this.castActiveRecipe();
      this.prioritizePrewarmAround(this.activeRecipeId);
    }
  }

  public castActiveRecipe(): void {
    if (this.allShowcaseMode) {
      this.startGalleryHydration();
      return;
    }
    this.isScrubbing = false;
    this.playing = true;
    this.lastWallMs = Date.now();
    this.castStartSeconds = this.transportSeconds;
    this.castActiveRecipeInternal(true);
  }

  private castActiveRecipeInternal(clearExisting: boolean): void {
    const recipe = getRecipeById(this.activeRecipeId);
    if (!recipe) return;

    this.impactTriggeredForCast = false;
    if (clearExisting) {
      this.driver.clearAll();
      this.debrisSystem.clear();
    }

    const seq = getSequenceForRecipe(recipe.id);
    const speed = Math.max(0.05, this.activeStyle.speed);
    const anticipationSec = getRecipeAnticipationMs(recipe) / 1000 / speed;
    this.activeAnticipationSec = anticipationSec;

    let vfxDurationSec = 4.0;
    if (seq) {
      const impactStep = seq.steps[seq.steps.length - 1];
      const impactRec = getRecipeById(impactStep.recipeId);
      const impactDur = impactRec && impactRec.durationMs > 0 ? impactRec.durationMs / 1000 : 0.9;
      vfxDurationSec = (impactStep.delayMs / 1000 + impactDur + 0.35) / speed;
      this.activeImpactSec = anticipationSec + impactStep.delayMs / 1000 / speed;
      this.activeHasImpact = true;
    } else if (recipe.durationMs > 0) {
      vfxDurationSec = (recipe.durationMs / 1000 + 0.3) / speed;
      this.activeImpactSec =
        recipe.category === EVfxRecipeCategory.Impact
          ? 0.04
          : anticipationSec + Math.min(0.45, (recipe.durationMs / 1000) * 0.25) / speed;
      this.activeHasImpact = recipe.category !== EVfxRecipeCategory.Prop;
    } else {
      this.activeHasImpact = false;
    }

    if (this.activeUsage.kind !== EVfxUsageKind.TargetToTarget && recipe.durationMs > 0) {
      vfxDurationSec += 0.55 / speed;
    }

    this.activeCycleDuration = anticipationSec + vfxDurationSec;

    const isBetween = recipe.anchor === EVfxAnchorKind.Between;
    const origin = isBetween ? this.casterPos : this.targetPos;
    const target = this.targetPos;

    this.driver.castWithUsage({
      recipeId: recipe.id,
      position: origin,
      target,
      bornAt: this.castStartSeconds + anticipationSec,
      seed: this.seed,
      style: this.activeStyle,
      usage: this.activeUsage,
      cameraPosition: {
        x: this.camera.position.x,
        y: this.camera.position.y,
        z: this.camera.position.z,
      },
    });

    this.needsSoftwareRender = true;
    this.updateStageActors();
  }

  public applyRecipeData(recipe: IVfxRecipe, recast: boolean = true): void {
    registerRecipeOverride(recipe);
    this.realizer.invalidateRecipe(recipe.id);
    this.activeRecipeId = recipe.id;
    this.syncTokenMarkers();
    if (recast) {
      this.castActiveRecipe();
    } else {
      this.needsSoftwareRender = true;
      this.updateStageActors();
      this.emitTelemetry(0, this.smoothFrameMs);
    }
  }

  public resetRecipeData(recipeId: string): void {
    clearRecipeOverride(recipeId);
    this.realizer.invalidateRecipe(recipeId);
    if (this.activeRecipeId === recipeId) {
      this.syncTokenMarkers();
      this.castActiveRecipe();
    }
  }

  public setPlaying(playing: boolean): void {
    this.playing = playing;
    if (playing) {
      this.isScrubbing = false;
      this.lastWallMs = Date.now();
    }
  }

  public setLoopEnabled(loop: boolean): void {
    this.loopEnabled = loop;
  }

  public setSeed(seed: number): void {
    this.seed = Math.max(1, Math.floor(seed));
    this.castActiveRecipe();
  }

  public scrubNormalized(u: number): void {
    const clamped = Math.min(0.995, Math.max(0, u));
    this.isScrubbing = true;
    this.playing = false;
    this.transportSeconds = this.castStartSeconds + clamped * this.activeCycleDuration;
    this.updateStageActors();
    this.driver.tick({
      seconds: this.transportSeconds,
      motion: this.motion,
      quality: this.quality,
      intensityMultiplier: this.intensityMultiplier,
      styleOverride: this.activeStyle,
      usageOverride: this.activeUsage,
      keepExpiredForScrub: true,
    });
    this.needsSoftwareRender = true;
    this.emitTelemetry(0, this.smoothFrameMs);
  }

  public updateStyle(next: IVfxStyle, intensityMul: number, motionVal: number, qualityTier: EVfxQualityTier): void {
    this.activeStyle = cloneStyle(next);
    this.intensityMultiplier = intensityMul;
    this.motion = motionVal;
    this.quality = qualityTier;
    this.syncTokenMarkers();
    this.needsSoftwareRender = true;
  }

  public updateUsage(next: IVfxUsageConfig, recast: boolean = false): void {
    const kindChanged = next.kind !== this.activeUsage.kind;
    this.activeUsage = cloneUsage(next);
    this.syncTokenMarkers();
    if (recast || kindChanged) {
      this.castActiveRecipe();
    }
  }

  public setBloomEnabled(enabled: boolean): void {
    this.bloomEnabled = enabled;
    this.renderSettings = { ...this.renderSettings, bloomEnabled: enabled };
    if (this.renderer && this.postPipeline) {
      this.postPipeline.applySettings(this.renderSettings, this.renderer);
    }
  }

  public setPlaceCasterMode(enabled: boolean): void {
    this.placeCasterMode = enabled;
  }

  public setBudgetConfig(ceiling: number, stealPolicy: EVfxStealPolicy): void {
    this.savedBudgetCeiling = ceiling;
    this.savedStealPolicy = stealPolicy;
    if (!this.allShowcaseMode) {
      this.driver.setBudgetConfig({ ceiling, stealPolicy });
    }
    this.emitTelemetry(0, this.smoothFrameMs);
  }

  public castBurstStress(count: number, recipeId?: string): void {
    this.isScrubbing = false;
    this.playing = true;
    this.lastWallMs = Date.now();
    const id = recipeId ?? 'spell.fireball.impact';
    const positions: IVfxVec3[] = this.hexCells.map((c) => ({ x: c.x, y: 0, z: c.z }));
    const baseBorn = Math.max(0, this.transportSeconds - 0.28);
    this.driver.castBurst(
      id,
      count,
      positions,
      baseBorn,
      this.seed,
      this.activeStyle,
      {
        x: this.camera.position.x,
        y: this.camera.position.y,
        z: this.camera.position.z,
      },
    );
    this.emitTelemetry(0, this.smoothFrameMs);
  }

  public spawnPropsRow(): void {
    this.isScrubbing = false;
    this.playing = true;
    this.lastWallMs = Date.now();
    this.driver.clearAll();
    const rowCoords: Array<[number, number]> = [
      [-4, -1],
      [-2, -2],
      [0, -2],
      [2, -2],
      [4, -1],
      [-4, 2],
      [-2, 2],
      [0, 2],
      [2, 2],
      [4, 1],
      [0, 0],
    ];
    const cells: IVfxVec3[] = rowCoords.map(([q, r]) => {
      const w = axialToWorld(q, r);
      return { x: w.x, y: 0, z: w.z };
    });
    this.casterRig.root.visible = false;
    this.targetRig.root.visible = false;
    this.casterMarker.visible = false;
    this.targetMarker.visible = false;
    this.driver.spawnPropsRow(cells, this.transportSeconds, this.seed, this.activeStyle);
    this.setCameraPreset(ECameraPreset.Overview);
    this.emitTelemetry(0, this.smoothFrameMs);
  }

  public clearAll(): void {
    this.driver.clearAll();
    this.driver.resetBudgetCounters();
    this.needsSoftwareRender = true;
    this.emitTelemetry(0, this.smoothFrameMs);
  }

  public setCameraPreset(preset: ECameraPreset): void {
    switch (preset) {
      case ECameraPreset.CloseUp:
        this.camGoalPos = new THREE.Vector3(this.casterPos.x + 2.35, 2.35, this.casterPos.z + 2.85);
        this.camGoalTarget = new THREE.Vector3(this.casterPos.x + 0.35, 1.05, this.casterPos.z - 0.1);
        break;
      case ECameraPreset.Overview:
        this.camGoalPos = new THREE.Vector3(0.0, 13.0, 12.2);
        this.camGoalTarget = new THREE.Vector3(0, 0.3, -0.4);
        break;
      case ECameraPreset.LowAngle:
        this.camGoalPos = new THREE.Vector3(4.8, 2.3, 6.2);
        this.camGoalTarget = new THREE.Vector3(0, 1.0, 0);
        break;
      case ECameraPreset.Gallery:
        this.camGoalPos = new THREE.Vector3(0.0, 15.8, 15.4);
        this.camGoalTarget = new THREE.Vector3(0, 0.3, 0.2);
        break;
      case ECameraPreset.Tabletop:
      default:
        this.camGoalPos = new THREE.Vector3(0.4, 8.6, 9.8);
        this.camGoalTarget = new THREE.Vector3(0, 0.5, 0);
        break;
    }
    this.needsSoftwareRender = true;
  }

  public dispose(): void {
    this.disposed = true;
    window.clearTimeout(this.recoveryTimer);
    window.clearTimeout(this.prewarmTimer);
    window.removeEventListener('pagehide', this.handlePageUnload);
    window.removeEventListener('beforeunload', this.handlePageUnload);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    this.teardownRenderer();
    this.atmosphere.dispose();
    this.gpuParticles.dispose();
    this.debrisSystem.dispose();
    this.disposeCourtyard?.();
    this.disposeCourtyard = null;
    this.casterRig.dispose();
    this.targetRig.dispose();
    this.driver.dispose();
  }
}
