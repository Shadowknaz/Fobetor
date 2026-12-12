import {CrtPaletteId, GamePhase} from '../core/config';
import {megastructureStore, useMegastructureState} from '../core/ssot';
import {requestRawPointerLock} from '../physics/mouseLook';

const ACCENT_HEX: Record<CrtPaletteId, string> = {
  [CrtPaletteId.PHOSPHOR_WHITE]: '#e6ebf2',
  [CrtPaletteId.INK_STARK]: '#f7f7f5',
  [CrtPaletteId.TERMINAL_AMBER]: '#ffb85c',
};

function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function GameOverModal() {
  const state = useMegastructureState();
  if (state.phase !== GamePhase.GAMEOVER) return null;

  const accent = ACCENT_HEX[state.crtPalette];
  const run = state.finalRun ?? {
    survivalTimeSec: state.survivalTimeSec,
    bestSurvivalSec: state.survivalTimeSec,
    wave: state.wave,
    ghostsBanished: state.ghostsBanished,
    survivorLevel: state.survivorLevel,
    carvedVoxels: state.carvedVoxels,
  };

  const handleTryAgain = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    megastructureStore.triggerRestartRun();
    megastructureStore.setPhase(GamePhase.PLAYING);
    const canvas = document.querySelector('canvas');
    canvas?.focus();
    void requestRawPointerLock(canvas);
  };

  const handleExitToTitle = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    megastructureStore.triggerRestartRun();
    megastructureStore.setPhase(GamePhase.TITLE);
  };

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-6"
      style={{
        backgroundColor: 'rgba(5, 6, 8, 0.88)',
        color: accent,
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="gameover-modal-title"
        className="w-full max-w-md border p-7 flex flex-col gap-5"
        style={{
          backgroundColor: '#090b0e',
          borderColor: 'rgba(230,235,242,0.32)',
        }}
      >
        <div
          className="flex items-baseline justify-between border-b pb-4"
          style={{borderColor: 'rgba(230,235,242,0.16)'}}
        >
          <h2
            id="gameover-modal-title"
            className="font-display text-3xl font-bold tracking-wider uppercase"
          >
            Signal Extinguished
          </h2>
          <span className="font-mono-tech text-xs opacity-70">WAVE {run.wave}</span>
        </div>

        {/* Progress-Toward-Goal & Survival Metrics (Tabular Numerals) */}
        <div className="grid grid-cols-3 gap-4 py-1">
          <div className="flex flex-col">
            <span className="font-mono-tech text-[10px] tracking-widest opacity-60 uppercase">
              Survived
            </span>
            <span
              className="font-display text-3xl font-bold font-mono-tech mt-1"
              data-testid="gameover-time"
            >
              {formatClock(run.survivalTimeSec)}
            </span>
            <span className="font-mono-tech text-[10px] opacity-55 mt-0.5">
              BEST {formatClock(run.bestSurvivalSec)}
            </span>
          </div>

          <div className="flex flex-col">
            <span className="font-mono-tech text-[10px] tracking-widest opacity-60 uppercase">
              Banished
            </span>
            <span
              className="font-display text-3xl font-bold font-mono-tech mt-1"
              data-testid="gameover-kills"
            >
              {run.ghostsBanished}
            </span>
            <span className="font-mono-tech text-[10px] opacity-55 mt-0.5">
              LVL {run.survivorLevel}
            </span>
          </div>

          <div className="flex flex-col">
            <span className="font-mono-tech text-[10px] tracking-widest opacity-60 uppercase">
              Voxels Cut
            </span>
            <span className="font-display text-3xl font-bold font-mono-tech mt-1">
              {run.carvedVoxels}
            </span>
            <span className="font-mono-tech text-[10px] opacity-55 mt-0.5">
              WAVE {run.wave}
            </span>
          </div>
        </div>

        <div className="flex flex-col gap-2.5 pt-2">
          <button
            type="button"
            data-start="true"
            onClick={handleTryAgain}
            className="w-full py-3 font-mono-tech text-xs font-semibold tracking-wider uppercase cursor-pointer transition-opacity hover:opacity-90 whitespace-nowrap"
            style={{
              backgroundColor: accent,
              color: '#07080a',
            }}
          >
            Try Again
          </button>

          <button
            type="button"
            onClick={handleExitToTitle}
            className="w-full py-2.5 border font-mono-tech text-xs opacity-75 hover:opacity-100 cursor-pointer whitespace-nowrap"
            style={{borderColor: 'rgba(230,235,242,0.24)'}}
          >
            Exit to Title Screen
          </button>
        </div>
      </div>
    </div>
  );
}
