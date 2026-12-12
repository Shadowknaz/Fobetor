import {CrtPaletteId, GamePhase} from '../core/config';
import {megastructureStore, useMegastructureState} from '../core/ssot';
import {requestRawPointerLock} from '../physics/mouseLook';

const ACCENT_HEX: Record<CrtPaletteId, string> = {
  [CrtPaletteId.PHOSPHOR_WHITE]: '#e6ebf2',
  [CrtPaletteId.INK_STARK]: '#f7f7f5',
  [CrtPaletteId.TERMINAL_AMBER]: '#ffb85c',
};

export function PauseModal() {
  const state = useMegastructureState();
  if (state.phase !== GamePhase.PAUSED) return null;

  const accent = ACCENT_HEX[state.crtPalette];
  const verticalSpan = Math.max(0, state.maxAltitudeReached - state.minAltitudeReached);

  const focusAndLockCanvas = () => {
    const canvas = document.querySelector('canvas');
    canvas?.focus();
    void requestRawPointerLock(canvas);
  };

  const handleResume = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    megastructureStore.setPhase(GamePhase.PLAYING);
    focusAndLockCanvas();
  };

  const handleReturnToViaduct = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    megastructureStore.triggerPositionReset();
    megastructureStore.setPhase(GamePhase.PLAYING);
    focusAndLockCanvas();
  };

  const handleRestartRun = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    megastructureStore.triggerRestartRun();
    megastructureStore.setPhase(GamePhase.PLAYING);
    focusAndLockCanvas();
  };

  const handleExitToTitle = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    megastructureStore.setPhase(GamePhase.TITLE);
  };

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-6"
      style={{
        backgroundColor: 'rgba(5, 6, 8, 0.84)',
        color: accent,
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="pause-modal-title"
        className="w-full max-w-md border p-7 flex flex-col gap-5"
        style={{
          backgroundColor: '#090b0e',
          borderColor: 'rgba(230,235,242,0.28)',
        }}
      >
        <div className="flex items-baseline justify-between border-b pb-4" style={{borderColor: 'rgba(230,235,242,0.14)'}}>
          <h2 id="pause-modal-title" className="font-display text-3xl font-bold tracking-wider uppercase">
            Run Suspended
          </h2>
          <span className="font-mono-tech text-xs opacity-60">
            HP {state.playerHp}/{state.playerMaxHp} · LVL {state.survivorLevel}
          </span>
        </div>

        {/* 3 Tabular Integer Survival & Traversal Stat Tiles */}
        <div className="grid grid-cols-3 gap-4 py-0.5">
          <div className="flex flex-col">
            <span className="font-mono-tech text-[10px] tracking-widest opacity-60 uppercase">
              Swarm Wave
            </span>
            <span className="font-display text-3xl font-bold font-mono-tech mt-1">
              W{state.wave}
            </span>
          </div>
          <div className="flex flex-col">
            <span className="font-mono-tech text-[10px] tracking-widest opacity-60 uppercase">
              Banished
            </span>
            <span className="font-display text-3xl font-bold font-mono-tech mt-1">
              {state.ghostsBanished}
            </span>
          </div>
          <div className="flex flex-col">
            <span className="font-mono-tech text-[10px] tracking-widest opacity-60 uppercase">
              Voxels Cut
            </span>
            <span className="font-display text-3xl font-bold font-mono-tech mt-1">
              {state.carvedVoxels} ({verticalSpan}m)
            </span>
          </div>
        </div>

        {/* Mouse Look Calibration (Sensitivity & Anti-Jitter Filter) */}
        <div
          className="font-mono-tech text-xs space-y-3 border-t py-3.5"
          style={{borderColor: 'rgba(230,235,242,0.14)'}}
        >
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="mouse-sensitivity-range" className="opacity-80">
                Mouse Sensitivity
              </label>
              <span className="font-semibold" data-testid="mouse-sensitivity-value">
                {Math.round(state.mouseSensitivity * 100)}%
              </span>
            </div>
            <input
              id="mouse-sensitivity-range"
              type="range"
              min="0.25"
              max="2.5"
              step="0.05"
              value={state.mouseSensitivity}
              onChange={(e) => {
                megastructureStore.setMouseSensitivity(Number(e.currentTarget.value));
              }}
              className="w-full accent-current cursor-pointer h-1.5"
            />
          </div>

          <div className="flex items-center justify-between">
            <span className="opacity-80">Mouse Input Filter</span>
            <button
              type="button"
              onClick={() => {
                megastructureStore.toggleMouseSmoothing();
              }}
              aria-pressed={state.mouseSmoothing}
              className="px-2.5 py-1 border text-[11px] tracking-wide cursor-pointer transition-opacity opacity-90 hover:opacity-100"
              style={{borderColor: 'rgba(230,235,242,0.28)'}}
            >
              {state.mouseSmoothing ? 'Stabilized' : 'Raw 1:1'}
            </button>
          </div>
        </div>

        {/* Controls Reference */}
        <div className="font-mono-tech text-xs opacity-75 space-y-1.5 border-t border-b py-3.5" style={{borderColor: 'rgba(230,235,242,0.14)'}}>
          <div className="flex justify-between">
            <span>Move / Sprint / Jump</span>
            <span>WASD · Shift · Space</span>
          </div>
          <div className="flex justify-between">
            <span>Fire Cutter &amp; Banish Ghosts</span>
            <span>LMB / F (Hold)</span>
          </div>
          <div className="flex justify-between">
            <span>Kinetic Grapple Hook</span>
            <span>RMB / Q</span>
          </div>
          <div className="flex justify-between">
            <span>Weapon Mode (Beam / AoE / Lance)</span>
            <span>1 · 2 · 3 / Wheel / R</span>
          </div>
        </div>

        {/* Modal Action Buttons */}
        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={handleResume}
            className="w-full py-3 font-mono-tech text-xs font-semibold tracking-wider uppercase cursor-pointer transition-opacity hover:opacity-90 whitespace-nowrap"
            style={{
              backgroundColor: accent,
              color: '#07080a',
            }}
          >
            Resume Run
          </button>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleReturnToViaduct}
              className="py-2.5 px-3 border font-mono-tech text-xs tracking-wide opacity-80 hover:opacity-100 cursor-pointer whitespace-nowrap"
              style={{borderColor: 'rgba(230,235,242,0.24)'}}
            >
              Return to Viaduct
            </button>
            <button
              type="button"
              onClick={handleRestartRun}
              className="py-2.5 px-3 border font-mono-tech text-xs tracking-wide opacity-80 hover:opacity-100 cursor-pointer whitespace-nowrap"
              style={{borderColor: 'rgba(230,235,242,0.24)'}}
            >
              Restart Run
            </button>
          </div>

          <button
            type="button"
            onClick={handleExitToTitle}
            className="w-full py-2 font-mono-tech text-xs opacity-60 hover:opacity-100 cursor-pointer whitespace-nowrap"
          >
            Exit to Title Screen
          </button>
        </div>
      </div>
    </div>
  );
}
