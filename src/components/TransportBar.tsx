import { Pause, Play, Repeat, Sparkles } from 'lucide-react';

interface ITransportBarProps {
  playing: boolean;
  loopEnabled: boolean;
  progress: number;
  anticipationFraction: number;
  phase: 'anticipate' | 'active' | 'idle';
  onCast: () => void;
  onTogglePlay: () => void;
  onToggleLoop: () => void;
  onScrub: (normalized: number) => void;
}

export function TransportBar({
  playing,
  loopEnabled,
  progress,
  anticipationFraction,
  phase,
  onCast,
  onTogglePlay,
  onToggleLoop,
  onScrub,
}: ITransportBarProps) {
  const pct = Math.round(progress * 100);
  const antPct = Math.round(anticipationFraction * 100);

  return (
    <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 w-[min(560px,calc(100vw-2rem))] flex items-center gap-2.5 px-3 py-2 bg-[#0e111a]/92 border border-[#242a3b] rounded-lg shadow-xl">
      <button
        type="button"
        onClick={onCast}
        title="Cast (Space)"
        className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#c9a25b] hover:bg-[#d8b46e] text-[#11131a] rounded transition-colors cursor-pointer shrink-0"
      >
        <Sparkles className="w-3.5 h-3.5" />
        Cast
      </button>

      <button
        type="button"
        onClick={onTogglePlay}
        aria-label={playing ? 'Pause timeline' : 'Play timeline'}
        className="p-1.5 text-[#c8c2b4] hover:text-[#f5ecd9] hover:bg-[#1a2030] rounded transition-colors cursor-pointer shrink-0"
      >
        {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
      </button>

      <button
        type="button"
        onClick={onToggleLoop}
        aria-label="Toggle loop"
        aria-pressed={loopEnabled}
        className={`p-1.5 rounded transition-colors cursor-pointer shrink-0 ${
          loopEnabled
            ? 'text-[#c9a25b] bg-[#1c2131]'
            : 'text-[#6c748a] hover:text-[#c8c2b4]'
        }`}
      >
        <Repeat className="w-3.5 h-3.5" />
      </button>

      <div className="relative flex-1 flex items-center h-6">
        {antPct > 1 && (
          <span
            aria-hidden="true"
            title={`Spell release (${antPct}%)`}
            style={{ left: `${antPct}%` }}
            className="pointer-events-none absolute top-1 bottom-1 w-[2px] -translate-x-1/2 bg-[#c9a25b]/80 rounded-full z-10"
          />
        )}
        <input
          type="range"
          aria-label="Scrub timeline"
          min={0}
          max={1}
          step={0.005}
          value={Number.isFinite(progress) ? progress : 0}
          onChange={(e) => onScrub(Number(e.target.value))}
          className="w-full h-1 bg-[#23293a] rounded-lg appearance-none accent-[#c9a25b] cursor-pointer"
        />
      </div>

      <span className="w-12 text-right font-mono text-[11px] text-[#8d96ad] tabular-nums shrink-0">
        {phase === 'anticipate' ? 'Cast' : `${pct}%`}
      </span>
    </div>
  );
}
