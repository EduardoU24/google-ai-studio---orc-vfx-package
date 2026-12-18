/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Camera,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import {
  EVfxRecipeCategory,
  EVfxUsageKind,
  cloneUsage,
  createDefaultUsage,
  getAllRecipes,
  getRecipeById,
  hasRecipeOverride,
  type IVfxRecipe,
  type IVfxUsageConfig,
} from './orc-vfx-foundry';
import {
  ECameraPreset,
  FoundryStageController,
  type IStageTelemetry,
} from './orc-vfx-foundry/showcase/FoundryStage';
import {
  DEFAULT_RENDER_SETTINGS,
  type IRenderEngineSettings,
} from './orc-vfx-foundry/showcase/engineConfig';
import { stepRecipeId } from './orc-vfx-foundry/showcase/galleryLayout';
import { DataDrawer, type DataDrawerTab } from './components/DataDrawer';
import { RecipePicker } from './components/RecipePicker';
import { TransportBar } from './components/TransportBar';

const DEFAULT_RECIPE_ID = 'spell.arcane-barrage';

const CAMERA_CYCLE: ReadonlyArray<{ preset: ECameraPreset; label: string }> = [
  { preset: ECameraPreset.Tabletop, label: 'Tabletop' },
  { preset: ECameraPreset.CloseUp, label: 'Caster' },
  { preset: ECameraPreset.Overview, label: 'Top' },
];

const USAGE_OPTIONS: ReadonlyArray<{ value: EVfxUsageKind; label: string }> = [
  { value: EVfxUsageKind.TargetToTarget, label: 'Target' },
  { value: EVfxUsageKind.AreaScatter, label: 'Floor Area' },
  { value: EVfxUsageKind.OriginSpiral, label: 'Origin Spiral' },
  { value: EVfxUsageKind.TargetSpiral, label: 'Target Spiral' },
  { value: EVfxUsageKind.OriginRing, label: 'Origin Ring' },
  { value: EVfxUsageKind.TargetRing, label: 'Target Ring' },
];

const INITIAL_TELEMETRY: IStageTelemetry = {
  backend: 'WebGPU (TSL)',
  isSoftwareAdapter: false,
  bloomActive: false,
  fps: 0,
  frameMs: 0,
  drawCalls: 0,
  triangles: 0,
  pipelines: 0,
  activeInstances: 0,
  pooledInstances: 0,
  estimatedVfxDraws: 0,
  peakRecipeDraws: 0,
  budget: {
    used: 0,
    ceiling: 180,
    activeCount: 0,
    stolenTotal: 0,
    rejectedTotal: 0,
    stealPolicy: 1,
  },
  transportSeconds: 0,
  normalizedProgress: 0,
  anticipationFraction: 0.22,
  phase: 'anticipate',
  error: '',
};

export default function App() {
  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<FoundryStageController | null>(null);

  const [activeRecipeId, setActiveRecipeId] = useState<string>(DEFAULT_RECIPE_ID);
  const activeRecipeIdRef = useRef<string>(DEFAULT_RECIPE_ID);
  const [allShowcaseMode, setAllShowcaseMode] = useState(false);
  const [catalogRevision, setCatalogRevision] = useState(0);
  const [usage, setUsage] = useState<IVfxUsageConfig>(() => createDefaultUsage());
  const [playing, setPlaying] = useState(true);
  const [loopEnabled, setLoopEnabled] = useState(true);
  const [cameraIdx, setCameraIdx] = useState(0);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<DataDrawerTab>('controls');
  const [renderSettings, setRenderSettings] = useState<IRenderEngineSettings>(() => ({
    ...DEFAULT_RENDER_SETTINGS,
  }));
  const [telemetry, setTelemetry] = useState<IStageTelemetry>(INITIAL_TELEMETRY);

  const recipes = useMemo(() => {
    void catalogRevision;
    return getAllRecipes();
  }, [catalogRevision]);

  const activeRecipeIndex = useMemo(() => {
    const idx = recipes.findIndex((r) => r.id === activeRecipeId);
    return idx >= 0 ? idx : 0;
  }, [activeRecipeId, recipes]);

  const activeRecipe = useMemo(() => {
    void catalogRevision;
    return getRecipeById(activeRecipeId) ?? recipes[0];
  }, [activeRecipeId, catalogRevision, recipes]);

  const isRecipeModified = useMemo(() => {
    void catalogRevision;
    return hasRecipeOverride(activeRecipe.id);
  }, [activeRecipe.id, catalogRevision]);

  useEffect(() => {
    activeRecipeIdRef.current = activeRecipeId;
  }, [activeRecipeId]);

  useEffect(() => {
    const el = stageContainerRef.current;
    if (!el) return;

    const controller = new FoundryStageController({
      container: el,
      onTelemetry: (next) => setTelemetry(next),
      onHexSelected: () => {
        setPlaying(true);
      },
    });
    stageRef.current = controller;

    return () => {
      controller.dispose();
      stageRef.current = null;
    };
  }, []);

  const handleSelectRecipe = useCallback((recipeId: string) => {
    activeRecipeIdRef.current = recipeId;
    setActiveRecipeId(recipeId);
    setAllShowcaseMode(false);
    setPlaying(true);
    stageRef.current?.selectRecipe(recipeId, true);
  }, []);

  const handleStepRecipe = useCallback(
    (delta: number) => {
      const nextId = stepRecipeId(recipes, activeRecipeIdRef.current, delta);
      activeRecipeIdRef.current = nextId;
      setActiveRecipeId(nextId);
      setAllShowcaseMode(false);
      setPlaying(true);
      stageRef.current?.selectRecipe(nextId, true);
    },
    [recipes],
  );

  const handleToggleAllShowcase = useCallback(() => {
    setPickerOpen(false);
    setAllShowcaseMode((prev) => {
      const next = !prev;
      setPlaying(true);
      stageRef.current?.setAllShowcaseMode(next);
      return next;
    });
  }, []);

  const handleCast = useCallback(() => {
    setPlaying(true);
    stageRef.current?.castActiveRecipe();
  }, []);

  const handleTogglePlay = useCallback(() => {
    setPlaying((prev) => {
      const next = !prev;
      stageRef.current?.setPlaying(next);
      return next;
    });
  }, []);

  const handleToggleLoop = useCallback(() => {
    setLoopEnabled((prev) => {
      const next = !prev;
      stageRef.current?.setLoopEnabled(next);
      return next;
    });
  }, []);

  const handleScrub = useCallback((normalized: number) => {
    setPlaying(false);
    stageRef.current?.scrubNormalized(normalized);
  }, []);

  const handleUpdateUsage = useCallback((next: IVfxUsageConfig) => {
    const cloned = cloneUsage(next);
    setUsage(cloned);
    setPlaying(true);
    stageRef.current?.updateUsage(cloned, true);
  }, []);

  const handleApplyRecipe = useCallback((next: IVfxRecipe) => {
    stageRef.current?.applyRecipeData(next, true);
    activeRecipeIdRef.current = next.id;
    setActiveRecipeId(next.id);
    setAllShowcaseMode(false);
    setCatalogRevision((r) => r + 1);
    setPlaying(true);
  }, []);

  const handleResetRecipe = useCallback((recipeId: string) => {
    stageRef.current?.resetRecipeData(recipeId);
    setCatalogRevision((r) => r + 1);
    setPlaying(true);
  }, []);

  const handleCycleCamera = useCallback(() => {
    setCameraIdx((prev) => {
      const next = (prev + 1) % CAMERA_CYCLE.length;
      stageRef.current?.setCameraPreset(CAMERA_CYCLE[next].preset);
      return next;
    });
  }, []);

  const handleUpdateRenderSettings = useCallback((next: IRenderEngineSettings) => {
    setRenderSettings(next);
    stageRef.current?.updateRenderSettings(next);
  }, []);

  const openDrawerTo = useCallback((targetTab: DataDrawerTab) => {
    setPickerOpen(false);
    setDrawerOpen((prevOpen) => {
      if (prevOpen && drawerTab === targetTab) return false;
      return true;
    });
    setDrawerTab(targetTab);
  }, [drawerTab]);

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      const target = ev.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target?.isContentEditable ||
        ev.metaKey ||
        ev.ctrlKey ||
        ev.altKey
      ) {
        return;
      }

      if (ev.code === 'KeyQ' || ev.code === 'ArrowLeft' || ev.code === 'ArrowUp') {
        ev.preventDefault();
        handleStepRecipe(-1);
      } else if (ev.code === 'KeyE' || ev.code === 'ArrowRight' || ev.code === 'ArrowDown') {
        ev.preventDefault();
        handleStepRecipe(1);
      } else if (ev.code === 'Space') {
        ev.preventDefault();
        handleCast();
      } else if (ev.code === 'Escape') {
        setPickerOpen(false);
        setDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleCast, handleStepRecipe]);

  const showUsageSelect = !allShowcaseMode && activeRecipe.category !== EVfxRecipeCategory.Prop;

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#0b0d14] text-[#ece5d7] select-none">
      {/* Unobstructed full-bleed 3D WebGPU/TSL Stage */}
      <div
        ref={stageContainerRef}
        className="absolute inset-0 h-full w-full"
      />

      {telemetry.error && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-[#0b0d14]/92 p-6">
          <div className="max-w-md border border-[#3a252a] bg-[#14111a] rounded-lg p-5 space-y-3 text-sm text-[#e8d5d5] shadow-2xl">
            <div className="text-xs font-semibold uppercase tracking-wider text-[#c9a25b]">
              WebGPU Required
            </div>
            <p className="leading-relaxed text-[#d9d0c3]">{telemetry.error}</p>
            <button
              type="button"
              onClick={() => stageRef.current?.retryWebGpu()}
              className="inline-flex items-center justify-center h-8 px-3.5 rounded-md bg-[#c9a25b] hover:bg-[#d8b46f] text-[#0e111a] text-xs font-semibold transition-colors cursor-pointer"
            >
              Retry WebGPU
            </button>
          </div>
        </div>
      )}

      {/* Top-Left: Minimal Recipe switcher (Q/E or Arrows), All VFX gallery toggle, and Usage selector */}
      <div className="absolute top-4 left-4 z-20 flex items-center gap-2">
        <div className="flex items-center h-9 bg-[#0e111a]/92 border border-[#242a3b] rounded-lg shadow-lg overflow-hidden">
          <button
            type="button"
            onClick={() => handleStepRecipe(-1)}
            aria-label="Previous VFX"
            title="Previous VFX (Q / ←)"
            className="flex items-center justify-center w-8 h-full text-[#8c95ac] hover:text-[#f2ead8] hover:bg-[#171d2c] border-r border-[#1f2536] transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setPickerOpen((prev) => !prev)}
            aria-expanded={pickerOpen}
            className="flex items-center gap-2 h-full px-3 hover:bg-[#151a28] text-xs font-medium text-[#f2ead8] transition-colors cursor-pointer"
          >
            <span>{allShowcaseMode ? `All ${recipes.length} VFX` : activeRecipe.name}</span>
            {!allShowcaseMode && (
              <span className="font-mono text-[10px] text-[#78819a] tabular-nums">
                {activeRecipeIndex + 1}/{recipes.length}
              </span>
            )}
            <ChevronDown className="w-3.5 h-3.5 text-[#8891a8]" />
          </button>

          <button
            type="button"
            onClick={() => handleStepRecipe(1)}
            aria-label="Next VFX"
            title="Next VFX (E / →)"
            className="flex items-center justify-center w-8 h-full text-[#8c95ac] hover:text-[#f2ead8] hover:bg-[#171d2c] border-l border-[#1f2536] transition-colors cursor-pointer"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <button
          type="button"
          onClick={handleToggleAllShowcase}
          aria-pressed={allShowcaseMode}
          title={`Run all ${recipes.length} VFX simultaneously in the courtyard`}
          className={`flex items-center gap-1.5 h-9 px-3 border rounded-lg text-xs font-medium shadow-lg transition-colors cursor-pointer ${
            allShowcaseMode
              ? 'bg-[#1f2536] border-[#c9a25b]/75 text-[#f5ecd9]'
              : 'bg-[#0e111a]/92 hover:bg-[#151a28] border-[#242a3b] text-[#cfc9bc]'
          }`}
        >
          <LayoutGrid className={`w-3.5 h-3.5 ${allShowcaseMode ? 'text-[#c9a25b]' : 'text-[#8c95ac]'}`} />
          <span>All VFX</span>
        </button>

        {showUsageSelect && (
          <select
            aria-label="Spatial usage"
            value={usage.kind}
            onChange={(e) =>
              handleUpdateUsage({
                ...usage,
                kind: Number(e.target.value) as EVfxUsageKind,
              })
            }
            className="h-9 px-2.5 bg-[#0e111a]/92 hover:bg-[#151a28] border border-[#242a3b] rounded-lg text-xs text-[#d6d0c3] shadow-lg focus:outline-none focus:border-[#c9a25b]/70 cursor-pointer"
          >
            {USAGE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value} className="bg-[#0e111a]">
                {opt.label}
              </option>
            ))}
          </select>
        )}
      </div>

      {pickerOpen && (
        <RecipePicker
          recipes={recipes}
          activeRecipeId={activeRecipe.id}
          onSelect={handleSelectRecipe}
          onClose={() => setPickerOpen(false)}
        />
      )}

      {/* Top-Right: Minimal Camera, AGENTS.md, and Data/Markdown Drawer toggles */}
      <div className="absolute top-4 right-4 z-20 flex items-center gap-1.5">
        <button
          type="button"
          onClick={handleCycleCamera}
          title="Cycle camera angle"
          className="flex items-center gap-1.5 h-9 px-2.5 bg-[#0e111a]/92 hover:bg-[#151a28] border border-[#242a3b] rounded-lg text-xs text-[#cfc9bc] shadow-lg transition-colors cursor-pointer"
        >
          <Camera className="w-3.5 h-3.5 text-[#8c95ac]" />
          <span>{CAMERA_CYCLE[cameraIdx].label}</span>
        </button>

        <button
          type="button"
          onClick={() => openDrawerTo('agents')}
          aria-expanded={drawerOpen && drawerTab === 'agents'}
          className={`flex items-center gap-1.5 h-9 px-2.5 border rounded-lg text-xs shadow-lg transition-colors cursor-pointer ${
            drawerOpen && drawerTab === 'agents'
              ? 'bg-[#1f2536] border-[#c9a25b]/70 text-[#f3ead8]'
              : 'bg-[#0e111a]/92 hover:bg-[#151a28] border-[#242a3b] text-[#cfc9bc]'
          }`}
        >
          <BookOpen className="w-3.5 h-3.5 text-[#c9a25b]" />
          <span>AGENTS.md</span>
        </button>

        <button
          type="button"
          onClick={() => openDrawerTo('engine')}
          aria-expanded={drawerOpen && drawerTab === 'engine'}
          className={`flex items-center gap-1.5 h-9 px-2.5 border rounded-lg text-xs shadow-lg transition-colors cursor-pointer ${
            drawerOpen && drawerTab === 'engine'
              ? 'bg-[#1f2536] border-[#c9a25b]/70 text-[#f3ead8]'
              : 'bg-[#0e111a]/92 hover:bg-[#151a28] border-[#242a3b] text-[#cfc9bc]'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5 text-[#c9a25b]" />
          <span>Engine</span>
        </button>

        <button
          type="button"
          onClick={() => openDrawerTo('controls')}
          aria-expanded={drawerOpen && (drawerTab === 'controls' || drawerTab === 'markdown')}
          className={`flex items-center gap-1.5 h-9 px-2.5 border rounded-lg text-xs shadow-lg transition-colors cursor-pointer ${
            drawerOpen && (drawerTab === 'controls' || drawerTab === 'markdown')
              ? 'bg-[#1f2536] border-[#c9a25b]/70 text-[#f3ead8]'
              : 'bg-[#0e111a]/92 hover:bg-[#151a28] border-[#242a3b] text-[#cfc9bc]'
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5 text-[#8c95ac]" />
          <span>Data</span>
        </button>
      </div>

      {/* Collapsible Data / Engine / Markdown / AGENTS.md Drawer (closed by default) */}
      <DataDrawer
        open={drawerOpen}
        tab={drawerTab}
        onTabChange={setDrawerTab}
        onClose={() => setDrawerOpen(false)}
        recipe={activeRecipe}
        isModified={isRecipeModified}
        usage={usage}
        renderSettings={renderSettings}
        onApplyRecipe={handleApplyRecipe}
        onResetRecipe={handleResetRecipe}
        onUpdateUsage={handleUpdateUsage}
        onUpdateRenderSettings={handleUpdateRenderSettings}
      />

      {/* Bottom-Center: Ultra-slim Transport Bar with anticipation release tick */}
      <TransportBar
        playing={playing}
        loopEnabled={loopEnabled}
        progress={telemetry.normalizedProgress}
        anticipationFraction={telemetry.anticipationFraction}
        phase={telemetry.phase}
        onCast={handleCast}
        onTogglePlay={handleTogglePlay}
        onToggleLoop={handleToggleLoop}
        onScrub={handleScrub}
      />

      {/* Bottom-Left: Quiet OpenRollClient attribution, privacy & non-commercial license link */}
      <div className="hidden md:flex absolute bottom-4 left-4 z-10 items-center gap-2 text-[11px] text-[#70788e]">
        <a
          href="https://openrollclient.com"
          target="_blank"
          rel="noreferrer"
          className="hover:text-[#d7cfc0] transition-colors"
        >
          openrollclient.com
        </a>
        <span>·</span>
        <a
          href="https://openrollclient.com/privacy"
          target="_blank"
          rel="noreferrer"
          className="hover:text-[#d7cfc0] transition-colors"
        >
          Privacy
        </a>
        <span>·</span>
        <button
          type="button"
          onClick={() => openDrawerTo('agents')}
          className="hover:text-[#d7cfc0] transition-colors cursor-pointer"
        >
          Non-Commercial License
        </button>
      </div>
    </div>
  );
}
