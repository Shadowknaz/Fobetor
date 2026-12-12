import {audioEngine} from '../audio/drone';
import {CRT_PALETTES, CrtPaletteId, GamePhase} from '../core/config';
import {megastructureStore, useMegastructureState} from '../core/ssot';
import {requestRawPointerLock} from '../physics/mouseLook';

const ACCENT_HEX: Record<CrtPaletteId, string> = {
  [CrtPaletteId.PHOSPHOR_WHITE]: '#e6ebf2',
  [CrtPaletteId.INK_STARK]: '#f7f7f5',
  [CrtPaletteId.TERMINAL_AMBER]: '#ffb85c',
};

export function TitleOverlay() {
  const state = useMegastructureState();
  if (state.phase !== GamePhase.TITLE) return null;

  const accent = ACCENT_HEX[state.crtPalette];
  const paletteSpec = CRT_PALETTES[state.crtPalette];

  const handleStart = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    megastructureStore.triggerRestartRun();
    megastructureStore.setPhase(GamePhase.PLAYING);
    const canvas = document.querySelector('canvas');
    canvas?.focus();
    void requestRawPointerLock(canvas);
  };

  const handleCycleCrt = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    megastructureStore.cycleCrtPalette();
  };

  const handleToggleAudio = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    const muted = megastructureStore.toggleAudioMuted();
    audioEngine.setMuted(muted);
  };

  return (
    <div
      className="fixed inset-0 z-20 flex flex-col justify-between pointer-events-none"
      style={{color: accent}}
    >
      {/* Left-third negative-space scrim framing live 3D megastructure tour on right 65% */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'linear-gradient(90deg, rgba(7,8,10,0.92) 0%, rgba(7,8,10,0.68) 38%, rgba(7,8,10,0.08) 72%, rgba(7,8,10,0) 100%)',
        }}
      />

      {/* Main Focal Lockup */}
      <main className="relative z-10 flex-1 flex flex-col justify-center px-8 sm:px-14 md:px-20 max-w-2xl">
        {/* Bespoke Brutalist Architectural SVG Emblem + Wordmark Lockup */}
        <div className="mb-6">
          <svg
            viewBox="0 0 360 96"
            className="w-72 sm:w-88 h-auto overflow-visible"
            role="img"
            aria-label="STRATUM Megastructure"
          >
            {/* Brutalist Monolith Shaft Glyph */}
            <g stroke="currentColor" fill="none">
              <rect x="2" y="8" width="54" height="80" strokeWidth="2.5" />
              <line x1="16" y1="8" x2="16" y2="88" strokeWidth="1.5" opacity="0.6" />
              <line x1="42" y1="8" x2="42" y2="88" strokeWidth="1.5" opacity="0.6" />
              {/* Diagonal Endless Staircase Cut */}
              <path
                d="M 8 76 L 20 76 L 20 62 L 32 62 L 32 48 L 44 48 L 44 34 L 52 34"
                strokeWidth="2.5"
              />
              {/* Breached Voxel Aperture Square */}
              <rect x="23" y="18" width="12" height="12" fill="currentColor" stroke="none" />
            </g>

            {/* Monumental Display Wordmark */}
            <text
              x="74"
              y="66"
              fill="currentColor"
              className="font-display font-bold tracking-[0.14em]"
              fontSize="66"
            >
              STRATUM
            </text>
            <line
              x1="76"
              y1="79"
              x2="348"
              y2="79"
              stroke="currentColor"
              strokeWidth="1.25"
              opacity="0.45"
            />
            <text
              x="76"
              y="92"
              fill="currentColor"
              className="font-mono-tech"
              fontSize="10.5"
              letterSpacing="2.4"
              opacity="0.72"
            >
              SPECTRAL SWARM · INFINITE MEGASTRUCTURE
            </text>
          </svg>
        </div>

        <p className="text-sm sm:text-base leading-relaxed opacity-75 max-w-md mb-8 text-balance">
          Survive escalating waves of flanking spectral apparitions across endless monolithic
          strata while carving concrete passages and grappling over bottomless chasms.
        </p>

        {/* Primary & Secondary Actions (<= 3 total actions, single row on desktop) */}
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-3 pointer-events-auto">
          <button
            type="button"
            data-start="true"
            onClick={handleStart}
            className="px-6 py-3 text-sm font-mono-tech font-semibold tracking-wider uppercase transition-transform duration-150 active:scale-98 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 whitespace-nowrap shrink-0"
            style={{
              backgroundColor: accent,
              color: '#07080a',
            }}
          >
            Enter Structure
          </button>

          <button
            type="button"
            onClick={handleCycleCrt}
            className="px-4 py-3 text-xs font-mono-tech tracking-wide border transition-opacity duration-150 hover:opacity-100 opacity-80 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 whitespace-nowrap shrink-0"
            style={{
              borderColor: 'rgba(230,235,242,0.28)',
              backgroundColor: 'rgba(7,8,10,0.72)',
            }}
            aria-label={`Switch CRT filter mode, current: ${paletteSpec.label}`}
          >
            CRT: {paletteSpec.label}
          </button>

          <button
            type="button"
            onClick={handleToggleAudio}
            className="px-4 py-3 text-xs font-mono-tech tracking-wide border transition-opacity duration-150 hover:opacity-100 opacity-80 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 whitespace-nowrap shrink-0"
            style={{
              borderColor: 'rgba(230,235,242,0.28)',
              backgroundColor: 'rgba(7,8,10,0.72)',
            }}
            aria-label={state.audioMuted ? 'Enable ambient drone audio' : 'Mute ambient drone audio'}
          >
            Drone: {state.audioMuted ? 'Silent' : 'Active'}
          </button>
        </div>
      </main>

      {/* Single flat borderless inline control hint in bottom safe margin */}
      <div className="relative z-10 px-8 sm:px-14 md:px-20 pb-6">
        <p className="font-mono-tech text-xs opacity-65 tracking-wide">
          WASD Move · Space Jump · LMB / F Fire &amp; Cut · RMB / Q Grapple · 1-3 Beam / AoE / Lance · Esc Pause
        </p>
      </div>
    </div>
  );
}
