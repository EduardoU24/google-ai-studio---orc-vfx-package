import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Download, ExternalLink, RotateCcw, X } from 'lucide-react';
import {
  cloneUsage,
  describeRecipeControls,
  parseRecipeFromMarkdown,
  serializeRecipeToMarkdown,
  type IVfxRecipe,
  type IVfxUsageConfig,
  type VfxDataControl,
} from '../orc-vfx-foundry';
import agentsMdContent from '../orc-vfx-foundry/AGENTS.md?raw';
import {
  DEFAULT_RENDER_SETTINGS,
  EToneMappingPreset,
  EWeatherPreset,
  type IRenderEngineSettings,
} from '../orc-vfx-foundry/showcase/engineConfig';

export type DataDrawerTab = 'controls' | 'engine' | 'markdown' | 'agents';

interface IDataDrawerProps {
  open: boolean;
  tab: DataDrawerTab;
  onTabChange: (tab: DataDrawerTab) => void;
  onClose: () => void;
  recipe: IVfxRecipe;
  isModified: boolean;
  usage: IVfxUsageConfig;
  renderSettings: IRenderEngineSettings;
  onApplyRecipe: (next: IVfxRecipe) => void;
  onResetRecipe: (recipeId: string) => void;
  onUpdateUsage: (next: IVfxUsageConfig) => void;
  onUpdateRenderSettings: (next: IRenderEngineSettings) => void;
}

function cloneRecipe(recipe: IVfxRecipe): IVfxRecipe {
  return {
    ...recipe,
    elements: recipe.elements.map((el) => ({
      ...el,
      offset: { ...el.offset },
      scale: { ...el.scale },
      timing: { ...el.timing },
    })),
  };
}

function patchRecipeFromControl(
  recipe: IVfxRecipe,
  control: VfxDataControl,
  nextValue: number,
): IVfxRecipe {
  const next = cloneRecipe(recipe);
  if (control.scope === 'recipe') {
    if (control.field === 'anticipationMs') next.anticipationMs = Math.round(nextValue);
    else if (control.field === 'durationMs') next.durationMs = Math.round(nextValue);
    else if (control.field === 'arcHeight') next.arcHeight = nextValue;
  } else if (control.scope === 'element' && control.elementIndex !== undefined) {
    const el = next.elements[control.elementIndex];
    if (el) {
      if (control.field === 'intensity') el.intensity = nextValue;
      else if (control.field === 'opacity') el.opacity = nextValue;
      else if (control.field === 'count') el.count = Math.round(nextValue);
      else if (control.field === 'spread') el.spread = nextValue;
      else if (control.field === 'ribbonWidth') el.ribbonWidth = nextValue;
    }
  }
  return next;
}

function patchUsageFromControl(
  usage: IVfxUsageConfig,
  control: VfxDataControl,
  nextValue: number,
): IVfxUsageConfig {
  const next = cloneUsage(usage);
  if (control.field === 'kind') next.kind = nextValue;
  else if (control.field === 'easing') next.easing = nextValue;
  else if (control.field === 'originSpread') next.originSpread = nextValue;
  else if (control.field === 'curveSpread') next.curveSpread = nextValue;
  else if (control.field === 'areaRadius') next.areaRadius = nextValue;
  else if (control.field === 'spiralTurns') next.spiralTurns = nextValue;
  else if (control.field === 'scatterCount') next.scatterCount = Math.round(nextValue);
  return next;
}

function formatNumber(value: number, step: number, unit?: string): string {
  const decimals = step < 0.1 ? 2 : step < 1 ? 1 : 0;
  const formatted = decimals === 0 ? String(Math.round(value)) : value.toFixed(decimals);
  return unit ? `${formatted}${unit}` : formatted;
}

export function DataDrawer({
  open,
  tab,
  onTabChange,
  onClose,
  recipe,
  isModified,
  usage,
  renderSettings,
  onApplyRecipe,
  onResetRecipe,
  onUpdateUsage,
  onUpdateRenderSettings,
}: IDataDrawerProps) {
  const serializedMd = useMemo(() => serializeRecipeToMarkdown(recipe), [recipe]);
  const [draftMd, setDraftMd] = useState(serializedMd);
  const [parseErrors, setParseErrors] = useState<string[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    setDraftMd(serializedMd);
    setParseErrors([]);
  }, [serializedMd]);

  const controlGroups = useMemo(
    () => describeRecipeControls(recipe, usage),
    [recipe, usage],
  );

  if (!open) return null;

  const handleControlChange = (control: VfxDataControl, value: number) => {
    if (control.scope === 'usage') {
      onUpdateUsage(patchUsageFromControl(usage, control, value));
    } else {
      onApplyRecipe(patchRecipeFromControl(recipe, control, value));
    }
  };

  const handleApplyMarkdown = () => {
    const parsed = parseRecipeFromMarkdown(draftMd);
    if (!parsed.recipe || parsed.errors.length > 0) {
      setParseErrors(parsed.errors.length > 0 ? parsed.errors : ['Invalid VFX Markdown document.']);
      return;
    }
    setParseErrors([]);
    onApplyRecipe(parsed.recipe);
  };

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      // Clipboard blocked in restricted context
    }
  };

  const handleDownloadMarkdown = () => {
    const blob = new Blob([draftMd], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${recipe.id}.vfx.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <aside
      aria-label="VFX data and agent instructions"
      className="absolute top-14 right-4 bottom-16 z-20 w-[min(388px,calc(100vw-2rem))] flex flex-col bg-[#0e111a]/95 border border-[#242a3b] rounded-lg shadow-2xl overflow-hidden"
    >
      {/* Minimal tab header */}
      <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-[#1d2231]">
        <div className="flex items-center gap-1 min-w-0" role="tablist">
          {(
            [
              ['controls', 'Data'],
              ['engine', 'Engine'],
              ['markdown', 'Markdown'],
              ['agents', 'Agents'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => onTabChange(id)}
              className={`px-2 py-1 text-xs rounded transition-colors cursor-pointer shrink-0 ${
                tab === id
                  ? 'bg-[#21273a] text-[#f3ead8] font-medium'
                  : 'text-[#848ca2] hover:text-[#dcd6c8]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {isModified && (tab === 'controls' || tab === 'markdown') && (
            <button
              type="button"
              onClick={() => onResetRecipe(recipe.id)}
              title="Reset recipe to default serialized data"
              className="flex items-center gap-1 px-2 py-1 text-[11px] text-[#c9a25b] hover:text-[#e6c47e] cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Reset
            </button>
          )}
          {tab === 'engine' && (
            <button
              type="button"
              onClick={() => onUpdateRenderSettings({ ...DEFAULT_RENDER_SETTINGS })}
              title="Reset engine & post-processing defaults"
              className="flex items-center gap-1 px-2 py-1 text-[11px] text-[#c9a25b] hover:text-[#e6c47e] cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Reset
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close panel"
            className="p-1 text-[#7f879c] hover:text-[#ece5d7] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Tab 1: 100% Data-Driven Controls derived strictly from serialized recipe */}
      {tab === 'controls' && (
        <div className="flex-1 overflow-y-auto p-3.5 space-y-5">
          {controlGroups.map((group) => (
            <section key={group.id} className="space-y-2.5">
              <h3 className="text-[11px] font-mono uppercase tracking-wider text-[#7f889e]">
                {group.title}
              </h3>
              <div className="space-y-2.5">
                {group.controls.map((ctrl) =>
                  ctrl.kind === 'range' ? (
                    <label key={ctrl.id} className="block space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[#cfc9bc]">{ctrl.label}</span>
                        <span className="font-mono text-[11px] text-[#98a1b6]">
                          {formatNumber(ctrl.value, ctrl.step, ctrl.unit)}
                        </span>
                      </div>
                      <input
                        type="range"
                        aria-label={`${group.title} ${ctrl.label}`}
                        min={ctrl.min}
                        max={ctrl.max}
                        step={ctrl.step}
                        value={ctrl.value}
                        onChange={(e) => handleControlChange(ctrl, Number(e.target.value))}
                        className="w-full h-1 bg-[#222838] rounded-lg appearance-none accent-[#c9a25b] cursor-pointer"
                      />
                    </label>
                  ) : (
                    <div key={ctrl.id} className="space-y-1.5">
                      <span className="block text-xs text-[#cfc9bc]">{ctrl.label}</span>
                      <div className="flex flex-wrap gap-1">
                        {ctrl.options.map((opt) => {
                          const active = opt.value === ctrl.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() => handleControlChange(ctrl, opt.value)}
                              className={`px-2 py-1 text-[11px] rounded border transition-colors cursor-pointer ${
                                active
                                  ? 'bg-[#232a3e] border-[#c9a25b]/70 text-[#f5ecd9]'
                                  : 'bg-[#121622] border-[#222838] text-[#8f97ac] hover:text-[#dcd6c8]'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ),
                )}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Tab 2: AAA WebGPU Engine — Atmosphere, Weather, Physics, Water, Foliage & Post-Processing */}
      {tab === 'engine' && (
        <div className="flex-1 overflow-y-auto p-3.5 space-y-5">
          {/* Weather & Atmosphere */}
          <section className="space-y-2">
            <h3 className="text-[11px] font-mono uppercase tracking-wider text-[#7f889e]">
              Weather &amp; Atmosphere
            </h3>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  [EWeatherPreset.ClearNight, 'Clear Night'],
                  [EWeatherPreset.StormRain, 'Storm Rain'],
                  [EWeatherPreset.BlizzardSnow, 'Blizzard'],
                  [EWeatherPreset.EmberAsh, 'Ember Ash'],
                ] as const
              ).map(([preset, label]) => {
                const active = renderSettings.weather === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onUpdateRenderSettings({ ...renderSettings, weather: preset })}
                    className={`px-2.5 py-1.5 text-[11px] rounded border text-left transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#232a3e] border-[#c9a25b]/70 text-[#f5ecd9] font-medium'
                        : 'bg-[#121622] border-[#222838] text-[#8f97ac] hover:text-[#dcd6c8]'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Physical Camera & Tone Mapping */}
          <section className="space-y-2.5">
            <h3 className="text-[11px] font-mono uppercase tracking-wider text-[#7f889e]">
              Camera &amp; Tone Mapping
            </h3>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  [EToneMappingPreset.ACES, 'ACES'],
                  [EToneMappingPreset.AgX, 'AgX'],
                  [EToneMappingPreset.Neutral, 'Neutral'],
                ] as const
              ).map(([tm, label]) => {
                const active = renderSettings.toneMapping === tm;
                return (
                  <button
                    key={tm}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onUpdateRenderSettings({ ...renderSettings, toneMapping: tm })}
                    className={`px-2 py-1 text-[11px] rounded border text-center transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#232a3e] border-[#c9a25b]/70 text-[#f5ecd9] font-medium'
                        : 'bg-[#121622] border-[#222838] text-[#8f97ac] hover:text-[#dcd6c8]'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            <label className="block space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#cfc9bc]">EV100 Exposure</span>
                <span className="font-mono text-[11px] text-[#98a1b6]">
                  {renderSettings.exposureEv >= 0 ? '+' : ''}{renderSettings.exposureEv.toFixed(2)} EV
                </span>
              </div>
              <input
                type="range"
                aria-label="EV100 Exposure"
                min={-1.5}
                max={1.5}
                step={0.05}
                value={renderSettings.exposureEv}
                onChange={(e) =>
                  onUpdateRenderSettings({ ...renderSettings, exposureEv: Number(e.target.value) })
                }
                className="w-full h-1 bg-[#222838] rounded-lg appearance-none accent-[#c9a25b] cursor-pointer"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#cfc9bc]">White Balance</span>
                <span className="font-mono text-[11px] text-[#98a1b6]">
                  {renderSettings.whiteBalance > 0.05
                    ? `Warm +${renderSettings.whiteBalance.toFixed(2)}`
                    : renderSettings.whiteBalance < -0.05
                      ? `Cool ${renderSettings.whiteBalance.toFixed(2)}`
                      : 'Neutral'}
                </span>
              </div>
              <input
                type="range"
                aria-label="White Balance"
                min={-1}
                max={1}
                step={0.05}
                value={renderSettings.whiteBalance}
                onChange={(e) =>
                  onUpdateRenderSettings({ ...renderSettings, whiteBalance: Number(e.target.value) })
                }
                className="w-full h-1 bg-[#222838] rounded-lg appearance-none accent-[#c9a25b] cursor-pointer"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#cfc9bc]">Saturation</span>
                <span className="font-mono text-[11px] text-[#98a1b6]">
                  {Math.round(renderSettings.saturation * 100)}%
                </span>
              </div>
              <input
                type="range"
                aria-label="Saturation"
                min={0.65}
                max={1.45}
                step={0.05}
                value={renderSettings.saturation}
                onChange={(e) =>
                  onUpdateRenderSettings({ ...renderSettings, saturation: Number(e.target.value) })
                }
                className="w-full h-1 bg-[#222838] rounded-lg appearance-none accent-[#c9a25b] cursor-pointer"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#cfc9bc]">Bloom Strength</span>
                <span className="font-mono text-[11px] text-[#98a1b6]">
                  {renderSettings.bloomStrength.toFixed(2)}
                </span>
              </div>
              <input
                type="range"
                aria-label="Bloom Strength"
                min={0}
                max={1.1}
                step={0.04}
                value={renderSettings.bloomStrength}
                onChange={(e) =>
                  onUpdateRenderSettings({ ...renderSettings, bloomStrength: Number(e.target.value) })
                }
                className="w-full h-1 bg-[#222838] rounded-lg appearance-none accent-[#c9a25b] cursor-pointer"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#cfc9bc]">Render Scale</span>
                <span className="font-mono text-[11px] text-[#98a1b6]">
                  {Math.round(renderSettings.resolutionScale * 100)}%
                </span>
              </div>
              <input
                type="range"
                aria-label="Render Scale"
                min={0.65}
                max={1.25}
                step={0.05}
                value={renderSettings.resolutionScale}
                onChange={(e) =>
                  onUpdateRenderSettings({ ...renderSettings, resolutionScale: Number(e.target.value) })
                }
                className="w-full h-1 bg-[#222838] rounded-lg appearance-none accent-[#c9a25b] cursor-pointer"
              />
            </label>
          </section>

          {/* Post-Processing Stack */}
          <section className="space-y-2">
            <h3 className="text-[11px] font-mono uppercase tracking-wider text-[#7f889e]">
              Post-Processing &amp; AA
            </h3>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  ['bloomEnabled', 'HDR Bloom'],
                  ['anamorphicFlare', 'Anamorphic Flare'],
                  ['chromaticAberration', 'Chromatic Aberration'],
                  ['dofEnabled', 'Bokeh DoF'],
                  ['vignette', 'Lens Vignette'],
                  ['filmGrain', 'Film Grain'],
                  ['fxaaEnabled', 'FXAA'],
                  ['cameraShake', 'Impact Shake'],
                ] as const
              ).map(([key, label]) => {
                const active = renderSettings[key];
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onUpdateRenderSettings({ ...renderSettings, [key]: !active })}
                    className={`flex items-center justify-between px-2.5 py-1.5 text-[11px] rounded border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#20273b] border-[#c9a25b]/65 text-[#f3ead8]'
                        : 'bg-[#121622] border-[#222838] text-[#7c8499] hover:text-[#cfc9bc]'
                    }`}
                  >
                    <span className="truncate">{label}</span>
                    <span className={`font-mono text-[10px] ${active ? 'text-[#c9a25b]' : 'text-[#555e75]'}`}>
                      {active ? 'ON' : 'OFF'}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* World, GPU Compute & Physics Systems */}
          <section className="space-y-2">
            <h3 className="text-[11px] font-mono uppercase tracking-wider text-[#7f889e]">
              GPU Compute &amp; World Systems
            </h3>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  ['gpuParticles', 'GPU Compute VFX'],
                  ['impactDebris', 'Fracture Debris'],
                  ['gerstnerWater', 'Gerstner Water'],
                  ['windFoliage', 'Wind Grass'],
                  ['volumetricSky', 'Sky & God Rays'],
                ] as const
              ).map(([key, label]) => {
                const active = renderSettings[key];
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onUpdateRenderSettings({ ...renderSettings, [key]: !active })}
                    className={`flex items-center justify-between px-2.5 py-1.5 text-[11px] rounded border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#20273b] border-[#c9a25b]/65 text-[#f3ead8]'
                        : 'bg-[#121622] border-[#222838] text-[#7c8499] hover:text-[#cfc9bc]'
                    }`}
                  >
                    <span className="truncate">{label}</span>
                    <span className={`font-mono text-[10px] ${active ? 'text-[#c9a25b]' : 'text-[#555e75]'}`}>
                      {active ? 'ON' : 'OFF'}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* Tab 2: Live Editable Markdown (.vfx.md) Serialization */}
      {tab === 'markdown' && (
        <div className="flex-1 flex flex-col min-h-0 p-3 gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[11px] text-[#8e97ad] truncate">
              {recipe.id}.vfx.md
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleCopy('md', draftMd)}
                className="flex items-center gap-1 px-2 py-1 text-[11px] bg-[#171c2b] hover:bg-[#20273b] text-[#d5cfc2] rounded cursor-pointer"
              >
                {copiedKey === 'md' ? <Check className="w-3 h-3 text-[#65d48a]" /> : <Copy className="w-3 h-3" />}
                Copy
              </button>
              <button
                type="button"
                onClick={handleDownloadMarkdown}
                className="flex items-center gap-1 px-2 py-1 text-[11px] bg-[#171c2b] hover:bg-[#20273b] text-[#d5cfc2] rounded cursor-pointer"
              >
                <Download className="w-3 h-3" />
                .md
              </button>
              <button
                type="button"
                onClick={handleApplyMarkdown}
                className="px-2.5 py-1 text-[11px] font-medium bg-[#c9a25b] hover:bg-[#d8b46e] text-[#11131a] rounded cursor-pointer"
              >
                Apply
              </button>
            </div>
          </div>

          {parseErrors.length > 0 && (
            <div className="p-2 text-[11px] font-mono text-[#ff9b95] bg-[#2a1518] border border-[#5a262c] rounded">
              {parseErrors.join(' · ')}
            </div>
          )}

          <textarea
            aria-label="VFX Markdown source"
            spellCheck={false}
            value={draftMd}
            onChange={(e) => setDraftMd(e.target.value)}
            className="flex-1 w-full resize-none bg-[#0a0d14] border border-[#202637] rounded p-2.5 font-mono text-[11px] leading-relaxed text-[#d9d4c7] focus:outline-none focus:border-[#c9a25b]/70"
          />
        </div>
      )}

      {/* Tab 3: Public AGENTS.md + OpenRollClient Privacy & Non-Commercial License */}
      {tab === 'agents' && (
        <div className="flex-1 flex flex-col min-h-0 p-3 gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[11px]">
              <a
                href="https://openrollclient.com"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[#c9a25b] hover:text-[#e6c47e]"
              >
                openrollclient.com
                <ExternalLink className="w-3 h-3" />
              </a>
              <span className="text-[#4a5266]">·</span>
              <a
                href="https://openrollclient.com/privacy"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[#9ca5ba] hover:text-[#ece5d7]"
              >
                Privacy
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
            <div className="flex items-center gap-1.5">
              <a
                href="/AGENTS.md"
                target="_blank"
                rel="noreferrer"
                className="px-2 py-1 text-[11px] bg-[#171c2b] hover:bg-[#20273b] text-[#d5cfc2] rounded"
              >
                Raw
              </a>
              <button
                type="button"
                onClick={() => void handleCopy('agents', agentsMdContent)}
                className="flex items-center gap-1 px-2 py-1 text-[11px] bg-[#171c2b] hover:bg-[#20273b] text-[#d5cfc2] rounded cursor-pointer"
              >
                {copiedKey === 'agents' ? (
                  <Check className="w-3 h-3 text-[#65d48a]" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
                Copy
              </button>
            </div>
          </div>

          <pre
            aria-label="AGENTS.md documentation"
            className="flex-1 overflow-y-auto whitespace-pre-wrap break-words bg-[#0a0d14] border border-[#202637] rounded p-3 font-mono text-[11px] leading-relaxed text-[#cfc9bc]"
          >
            {agentsMdContent}
          </pre>

          <p className="text-[10px] leading-snug text-[#7e879d]">
            Open source for non-commercial use only under the Special OpenRollClient License.
          </p>
        </div>
      )}
    </aside>
  );
}
