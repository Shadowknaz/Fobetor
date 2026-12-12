import {audioEngine} from '../audio/drone';
import {
  CRT_PALETTES,
  CrtPaletteId,
  CUTTER_MODES,
  CutterModeId,
  GamePhase,
} from '../core/config';
import {megastructureStore, useMegastructureState} from '../core/ssot';

const ACCENT_HEX: Record<CrtPaletteId, string> = {
  [CrtPaletteId.PHOSPHOR_WHITE]: '#e6ebf2',
  [CrtPaletteId.INK_STARK]: '#f7f7f5',
  [CrtPaletteId.TERMINAL_AMBER]: '#ffb85c',
};

export function MinimalHud() {
  const state = useMegastructureState();
  if (state.phase !== GamePhase.PLAYING) return null;

  const accent = ACCENT_HEX[state.crtPalette];
  const crtLabel = CRT_PALETTES[state.crtPalette].label;

  return (
    <div
      className="fixed inset-0 z-10 pointer-events-none select-none"
      style={{color: accent}}
    >
      {/* 1. Top-Left Spatial Telemetry Cluster (Hero ~3:1 over unboxed metadata) */}
      <div className="absolute top-5 left-6 flex flex-col gap-0.5">
        <div className="flex items-baseline gap-3">
          <div className="flex flex-col">
            <span className="font-mono-tech text-[10px] tracking-[0.18em] opacity-60 uppercase">
              ALTITUDE
            </span>
            <span
              className="font-display text-3xl sm:text-4xl font-bold leading-none font-mono-tech"
              style={{textShadow: '0 2px 10px rgba(0,0,0,0.85)'}}
              data-testid="hud-altitude"
            >
              {state.altitudeMeters >= 0 ? `+${state.altitudeMeters}` : state.altitudeMeters}m
            </span>
          </div>

          <div className="h-7 w-px bg-current opacity-20 self-end mb-0.5" />

          <div className="flex flex-col">
            <span className="font-mono-tech text-[10px] tracking-[0.18em] opacity-60 uppercase">
              STRATUM
            </span>
            <span
              className="font-display text-2xl sm:text-3xl font-semibold leading-none font-mono-tech opacity-90"
              style={{textShadow: '0 2px 10px rgba(0,0,0,0.85)'}}
              data-testid="hud-stratum"
            >
              {state.stratumY >= 0 ? `L+${state.stratumY}` : `L${state.stratumY}`}
            </span>
          </div>
        </div>

        {/* Clean unboxed metadata with middle-dot separators (Zero-Pill Discipline) */}
        <div
          className="font-mono-tech text-[11px] opacity-72 flex items-center gap-1.5 mt-1"
          style={{textShadow: '0 1px 6px rgba(0,0,0,0.9)'}}
        >
          <span>
            SEC {state.sectorX},{state.sectorZ}
          </span>
          <span aria-hidden="true">·</span>
          <span data-testid="hud-carved">CUT {state.carvedVoxels}</span>
          <span aria-hidden="true">·</span>
          <span data-testid="hud-beacons">NODES {state.syncedBeacons}</span>
          {state.nearestBeaconMeters > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span>SIGNAL {state.nearestBeaconMeters}m</span>
            </>
          )}
        </div>
      </div>

      {/* 2. Top-Right Compact Utility Controls (Square SVG Icon Buttons, tabIndex=-1) */}
      <div className="absolute top-5 right-6 flex items-center gap-2 pointer-events-auto">
        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            e.currentTarget.blur();
            megastructureStore.cycleCrtPalette();
          }}
          className="w-10 h-10 flex items-center justify-center border transition-opacity opacity-80 hover:opacity-100 cursor-pointer"
          style={{
            backgroundColor: 'rgba(7,8,10,0.76)',
            borderColor: 'rgba(230,235,242,0.24)',
          }}
          aria-label={`Cycle CRT Phosphor Filter (${crtLabel}) [C]`}
          title={`CRT Filter: ${crtLabel} [C]`}
        >
          <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.8">
            <rect x="3" y="4" width="18" height="14" />
            <line x1="3" y1="9" x2="21" y2="9" opacity="0.45" />
            <line x1="3" y1="13" x2="21" y2="13" opacity="0.45" />
            <line x1="8" y1="21" x2="16" y2="21" />
          </svg>
        </button>

        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            e.currentTarget.blur();
            const muted = megastructureStore.toggleAudioMuted();
            audioEngine.setMuted(muted);
          }}
          className="w-10 h-10 flex items-center justify-center border transition-opacity opacity-80 hover:opacity-100 cursor-pointer"
          style={{
            backgroundColor: 'rgba(7,8,10,0.76)',
            borderColor: 'rgba(230,235,242,0.24)',
          }}
          aria-label={state.audioMuted ? 'Unmute Ambient Drone [M]' : 'Mute Ambient Drone [M]'}
          title={state.audioMuted ? 'Drone Muted [M]' : 'Drone Active [M]'}
        >
          {state.audioMuted ? (
            <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M11 5L6 9H2v6h4l5 4V5z" />
              <line x1="22" y1="9" x2="16" y2="15" />
              <line x1="16" y1="9" x2="22" y2="15" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M11 5L6 9H2v6h4l5 4V5z" />
              <path d="M15.5 8.5a5 5 0 0 1 0 7" />
              <path d="M19 5a10 10 0 0 1 0 14" />
            </svg>
          )}
        </button>

        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            e.currentTarget.blur();
            document.exitPointerLock?.();
            megastructureStore.setPhase(GamePhase.PAUSED);
          }}
          className="w-10 h-10 flex items-center justify-center border transition-opacity opacity-80 hover:opacity-100 cursor-pointer"
          style={{
            backgroundColor: 'rgba(7,8,10,0.76)',
            borderColor: 'rgba(230,235,242,0.24)',
          }}
          aria-label="Pause Exploration [P]"
          title="Pause [P / Esc]"
        >
          <svg viewBox="0 0 24 24" className="w-4 h-4" fill="currentColor">
            <rect x="6" y="5" width="3.5" height="14" />
            <rect x="14.5" y="5" width="3.5" height="14" />
          </svg>
        </button>
      </div>

      {/* 3. Exact Center Gaze Crosshair & Grapple Range Telemetry */}
      <div className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center pointer-events-none">
        <svg viewBox="0 0 48 48" className="w-10 h-10 overflow-visible">
          {/* Core pinpoint */}
          <rect x="23" y="23" width="2" height="2" fill="currentColor" />

          {/* Dynamic Cutter Bore Frame matched to 1x1 / 3x3 / BEAM */}
          {state.cutterMode === CutterModeId.PRECISION && (
            <g stroke="currentColor" strokeWidth="1.2" opacity="0.8">
              <line x1="24" y1="14" x2="24" y2="19" />
              <line x1="24" y1="29" x2="24" y2="34" />
              <line x1="14" y1="24" x2="19" y2="24" />
              <line x1="29" y1="24" x2="34" y2="24" />
            </g>
          )}
          {state.cutterMode === CutterModeId.BREACH && (
            <g stroke="currentColor" strokeWidth="1.3" fill="none" opacity="0.85">
              <path d="M13 18 V13 H18" />
              <path d="M35 18 V13 H30" />
              <path d="M13 30 V35 H18" />
              <path d="M35 30 V35 H30" />
            </g>
          )}
          {state.cutterMode === CutterModeId.LANCE && (
            <g stroke="currentColor" strokeWidth="1.3" fill="none" opacity="0.9">
              <circle cx="24" cy="24" r="9" strokeDasharray="4 3" />
              <line x1="8" y1="24" x2="15" y2="24" />
              <line x1="33" y1="24" x2="40" y2="24" />
            </g>
          )}

          {/* Outer Grapple Anchor Range Diamond when surface is within 96m */}
          {(state.grappleTargetValid || state.grappleActive) && (
            <polygon
              points="24,6 42,24 24,42 6,24"
              fill="none"
              stroke="currentColor"
              strokeWidth={state.grappleActive ? '1.8' : '0.9'}
              opacity={state.grappleActive ? '1' : '0.45'}
            />
          )}
        </svg>

        {/* Subtle Grapple Distance Readout routed directly below center gaze */}
        {(state.grappleActive || state.grappleTargetValid) && state.grappleDistanceMeters > 0 && (
          <span
            className="font-mono-tech text-[10px] tracking-wider mt-0.5 opacity-80"
            style={{textShadow: '0 1px 4px rgba(0,0,0,0.95)'}}
          >
            {state.grappleActive
              ? `TETHER ${state.grappleDistanceMeters}m`
              : `${state.grappleDistanceMeters}m`}
          </span>
        )}
      </div>

      {/* 4. Collapsible Bottom Center Control Dock (Zero Side-Panel Clutter, Zen Mode [H]) */}
      <div className="fixed bottom-4 left-1/2 -translate-x-1/2 flex flex-col items-center pointer-events-auto max-w-[94vw]">
        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            e.currentTarget.blur();
            megastructureStore.toggleHudCollapsed();
          }}
          className="px-3 py-1 font-mono-tech text-[10px] tracking-widest uppercase opacity-65 hover:opacity-100 transition-opacity cursor-pointer whitespace-nowrap shrink-0"
          style={{backgroundColor: 'rgba(7,8,10,0.78)'}}
          aria-expanded={!state.hudCollapsed}
          aria-label={state.hudCollapsed ? 'Show Tool Controls [H]' : 'Hide Tool Controls [H]'}
        >
          {state.hudCollapsed ? '▴ Controls [H]' : '▾ Zen [H]'}
        </button>

        {!state.hudCollapsed && (
          <div
            className="flex flex-wrap sm:flex-nowrap items-center justify-center gap-1 px-2.5 py-1.5 border"
            style={{
              backgroundColor: 'rgba(7,8,10,0.86)',
              borderColor: 'rgba(230,235,242,0.22)',
            }}
          >
            {/* Voxel Cutter Aperture Selector */}
            {CUTTER_MODES.map((spec, idx) => {
              const active = state.cutterMode === spec.id;
              return (
                <button
                  key={spec.id}
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    megastructureStore.setCutterMode(spec.id);
                  }}
                  className="px-2.5 py-1 font-mono-tech text-[11px] transition-opacity cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-1.5"
                  style={{
                    backgroundColor: active ? accent : 'transparent',
                    color: active ? '#07080a' : accent,
                    opacity: active ? 1 : 0.72,
                  }}
                  aria-pressed={active}
                >
                  <span className="opacity-70">[{idx + 1}]</span>
                  <span className="font-semibold">{spec.shortCode}</span>
                  <span className="hidden md:inline">{spec.label}</span>
                </button>
              );
            })}

            <div className="h-3.5 w-px bg-current opacity-20 mx-1 hidden sm:block" />

            {/* Live Grapple Hook Status */}
            <div className="px-2 py-1 font-mono-tech text-[11px] opacity-85 whitespace-nowrap shrink-0">
              <span>[RMB/Q]</span>{' '}
              <span>
                {state.grappleActive
                  ? 'Grapple Locked'
                  : state.grappleTargetValid
                    ? 'Grapple Ready'
                    : 'Grapple 96m'}
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
