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

const WEAPON_ROLE_CLUE: Record<CutterModeId, string> = {
  [CutterModeId.PRECISION]: 'Rapid Beam',
  [CutterModeId.BREACH]: 'Blast AoE',
  [CutterModeId.LANCE]: 'Pierce Lance',
};

function formatSurvivalClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export function MinimalHud() {
  const state = useMegastructureState();
  if (state.phase !== GamePhase.PLAYING) return null;

  const accent = ACCENT_HEX[state.crtPalette];
  const crtLabel = CRT_PALETTES[state.crtPalette].label;

  const maxHp = Math.max(1, state.playerMaxHp);
  const hpRatio = Math.max(0, Math.min(1, state.playerHp / maxHp));
  const ghostHpRatio = Math.max(hpRatio, Math.min(1, state.playerGhostHp / maxHp));
  const isCriticalHp = hpRatio <= 0.3;

  // Peripheral damage / critical-HP screen vignette intensity (compositor-safe radial gradient)
  const lowHpPulse = isCriticalHp ? 0.34 : 0;
  const vignetteStrength = Math.min(0.75, Math.max(lowHpPulse, state.hurtFlashAlpha * 0.65));

  return (
    <div
      className="fixed inset-0 z-10 pointer-events-none select-none"
      style={{color: accent}}
    >
      {/* Peripheral Damage & Critical Low-HP Screen Vignette (Zero center occlusion) */}
      {vignetteStrength > 0.01 && (
        <div
          className="fixed inset-0 pointer-events-none transition-opacity duration-100"
          style={{
            opacity: vignetteStrength,
            background:
              'radial-gradient(circle at 50% 50%, rgba(180,28,28,0) 54%, rgba(185,28,28,0.45) 86%, rgba(220,38,38,0.85) 100%)',
          }}
          aria-hidden="true"
        />
      )}

      {/* 1. Top-Left Vitality, Wave Survival & Spatial Telemetry Cluster */}
      <div className="absolute top-5 left-6 flex flex-col gap-1.5 max-w-[320px]">
        {/* Hero Vitality Readout & Continuous Rally Health Bar with Trailing Ghost Damage Bar */}
        <div className="flex items-end justify-between gap-4">
          <div className="flex items-center gap-2">
            {/* Code-authored SVG Vitality Core Icon (dark silhouette + interior structural heart + top highlight) */}
            <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0" aria-hidden="true">
              <polygon
                points="12,2 21,7 21,15 12,22 3,15 3,7"
                fill="#07080a"
                stroke="currentColor"
                strokeWidth="1.8"
              />
              <polygon
                points="12,5.5 17.5,8.5 17.5,13.8 12,18.2 6.5,13.8 6.5,8.5"
                fill={isCriticalHp ? '#f87171' : 'currentColor'}
                opacity={isCriticalHp ? '0.95' : '0.88'}
              />
              <line x1="8" y1="8.5" x2="16" y2="8.5" stroke="#ffffff" strokeWidth="1.1" opacity="0.65" />
            </svg>

            <div className="flex items-baseline gap-1.5">
              <span className="font-mono-tech text-[10px] tracking-[0.18em] opacity-65 uppercase">
                HP
              </span>
              <span
                className="font-display text-3xl font-bold leading-none font-mono-tech"
                style={{
                  color: isCriticalHp ? '#fca5a5' : accent,
                  textShadow: '0 2px 10px rgba(0,0,0,0.88)',
                }}
                data-testid="hud-hp"
              >
                {state.playerHp}
              </span>
              <span className="font-mono-tech text-xs opacity-55">/{state.playerMaxHp}</span>
              {isCriticalHp && (
                <span className="font-mono-tech text-[10px] font-semibold tracking-wider text-[#fca5a5] ml-1">
                  LOW
                </span>
              )}
            </div>
          </div>

          <div
            className="font-mono-tech text-xs font-semibold tracking-wider opacity-90"
            style={{textShadow: '0 1px 6px rgba(0,0,0,0.9)'}}
            data-testid="hud-wave"
          >
            WAVE {state.wave} · {formatSurvivalClock(state.survivalTimeSec)}
          </div>
        </div>

        {/* Brutalist Vitality Bar + Trailing Damage Ghost Bar + Resonance XP Hairline */}
        <div
          className="w-68 sm:w-76 border p-0.5"
          style={{
            backgroundColor: 'rgba(7,8,10,0.82)',
            borderColor: isCriticalHp ? 'rgba(248,113,113,0.6)' : 'rgba(230,235,242,0.28)',
          }}
          role="progressbar"
          aria-label="Player Health"
          aria-valuemin={0}
          aria-valuemax={state.playerMaxHp}
          aria-valuenow={state.playerHp}
        >
          <div className="relative h-2.5 w-full overflow-hidden bg-[#12151c]">
            {/* Delayed Trailing Damage Ghost Bar */}
            <div
              className="absolute inset-y-0 left-0 origin-left transition-transform duration-150"
              style={{
                width: '100%',
                transform: `scaleX(${ghostHpRatio})`,
                backgroundColor: '#ef4444',
                opacity: 0.65,
              }}
            />
            {/* Active Live HP Fill */}
            <div
              className="absolute inset-y-0 left-0 origin-left"
              style={{
                width: '100%',
                transform: `scaleX(${hpRatio})`,
                backgroundColor: isCriticalHp ? '#f87171' : accent,
              }}
            />
          </div>

          {/* Resonance Level XP Progress Hairline */}
          <div className="relative h-1 w-full bg-[#0c0e13] mt-0.5 overflow-hidden">
            <div
              className="absolute inset-y-0 left-0 origin-left transition-transform duration-150"
              style={{
                width: '100%',
                transform: `scaleX(${Math.max(0.03, Math.min(1, state.xpProgressRatio))})`,
                backgroundColor: accent,
                opacity: 0.72,
              }}
            />
          </div>
        </div>

        {/* Clean Unboxed Survivor & Spatial Metadata (Zero-Pill Discipline) */}
        <div
          className="font-mono-tech text-[11px] opacity-82 flex items-center flex-wrap gap-1.5 mt-0.5"
          style={{textShadow: '0 1px 6px rgba(0,0,0,0.92)'}}
        >
          <span data-testid="hud-level">LVL {state.survivorLevel}</span>
          <span aria-hidden="true">·</span>
          <span data-testid="hud-kills">BANISHED {state.ghostsBanished}</span>
          <span aria-hidden="true">·</span>
          <span data-testid="hud-swarm">GHOSTS {state.activeGhostsCount}</span>
        </div>

        <div
          className="font-mono-tech text-[10px] opacity-62 flex items-center gap-1.5"
          style={{textShadow: '0 1px 6px rgba(0,0,0,0.92)'}}
        >
          <span data-testid="hud-altitude">
            ALT {state.altitudeMeters >= 0 ? `+${state.altitudeMeters}` : state.altitudeMeters}m
          </span>
          <span aria-hidden="true">·</span>
          <span data-testid="hud-stratum">
            {state.stratumY >= 0 ? `L+${state.stratumY}` : `L${state.stratumY}`}
          </span>
          <span aria-hidden="true">·</span>
          <span data-testid="hud-carved">CUT {state.carvedVoxels}</span>
          {state.syncedBeacons > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span data-testid="hud-beacons">NODES {state.syncedBeacons}</span>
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
          aria-label="Pause Game [P]"
          title="Pause [P / Esc]"
        >
          <svg viewBox="0 0 24 24" className="w-4 h-4" fill="currentColor">
            <rect x="6" y="5" width="3.5" height="14" />
            <rect x="14.5" y="5" width="3.5" height="14" />
          </svg>
        </button>
      </div>

      {/* 3. Exact Center Gaze Crosshair, Dynamic Recoil Bloom, Charge Arc & Hit/Crit/Kill Confirm */}
      <div className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center pointer-events-none">
        {(() => {
          const bloom = Math.round(state.weaponRecoilBloom * 5.5 * 10) / 10;
          const charge = Math.max(0, Math.min(1, state.weaponChargeRatio));
          const ringCirc = 2 * Math.PI * 12;
          return (
            <svg viewBox="0 0 56 56" className="w-12 h-12 overflow-visible">
              {/* Core pinpoint */}
              <rect x="27" y="27" width="2" height="2" fill="currentColor" />

              {/* Gaze-routed Capacitor Recharge Arc around center bore (visible while recharging) */}
              {charge < 0.99 && (
                <circle
                  cx="28"
                  cy="28"
                  r="12"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.2"
                  strokeDasharray={ringCirc.toFixed(2)}
                  strokeDashoffset={((1 - charge) * ringCirc).toFixed(2)}
                  transform="rotate(-90 28 28)"
                  opacity="0.55"
                />
              )}

              {/* Dynamic Cutter Bore Frame matched to 1x1 / 3x3 / BEAM with live recoil bloom */}
              {state.cutterMode === CutterModeId.PRECISION && (
                <g stroke="currentColor" strokeWidth="1.3" opacity="0.85">
                  <line x1="28" y1={17 - bloom} x2="28" y2={22.5 - bloom * 0.6} />
                  <line x1="28" y1={33.5 + bloom * 0.6} x2="28" y2={39 + bloom} />
                  <line x1={17 - bloom} y1="28" x2={22.5 - bloom * 0.6} y2="28" />
                  <line x1={33.5 + bloom * 0.6} y1="28" x2={39 + bloom} y2="28" />
                </g>
              )}
              {state.cutterMode === CutterModeId.BREACH && (
                <g stroke="currentColor" strokeWidth="1.4" fill="none" opacity="0.88">
                  <path d={`M${16 - bloom} ${21 - bloom * 0.4} V${16 - bloom} H${21 - bloom * 0.4}`} />
                  <path d={`M${40 + bloom} ${21 - bloom * 0.4} V${16 - bloom} H${35 + bloom * 0.4}`} />
                  <path d={`M${16 - bloom} ${35 + bloom * 0.4} V${40 + bloom} H${21 - bloom * 0.4}`} />
                  <path d={`M${40 + bloom} ${35 + bloom * 0.4} V${40 + bloom} H${35 + bloom * 0.4}`} />
                </g>
              )}
              {state.cutterMode === CutterModeId.LANCE && (
                <g stroke="currentColor" strokeWidth="1.35" fill="none" opacity="0.92">
                  <circle cx="28" cy="28" r={9.5 + bloom * 0.55} strokeDasharray="4 3" />
                  <line x1={10 - bloom} y1="28" x2={17.5 - bloom * 0.5} y2="28" />
                  <line x1={38.5 + bloom * 0.5} y1="28" x2={46 + bloom} y2="28" />
                  <line x1="28" y1={13 - bloom * 0.7} x2="28" y2={17 - bloom * 0.4} />
                  <line x1="28" y1={39 + bloom * 0.4} x2="28" y2={43 + bloom * 0.7} />
                </g>
              )}

              {/* Differentiated Combat Hit / Counter-Crit / Lethal Kill Confirmations */}
              {state.hitMarkerActive && state.hitMarkerKind === 'hit' && (
                <g stroke="#ffffff" strokeWidth="2.0" data-testid="hud-hitmarker-hit">
                  <line x1="17" y1="17" x2="22.5" y2="22.5" />
                  <line x1="39" y1="17" x2="33.5" y2="22.5" />
                  <line x1="17" y1="39" x2="22.5" y2="33.5" />
                  <line x1="39" y1="39" x2="33.5" y2="33.5" />
                </g>
              )}

              {state.hitMarkerActive && state.hitMarkerKind === 'crit' && (
                <g stroke="#ffffff" fill="none" data-testid="hud-hitmarker-crit">
                  <g strokeWidth="2.3">
                    <line x1="14.5" y1="14.5" x2="22" y2="22" />
                    <line x1="41.5" y1="14.5" x2="34" y2="22" />
                    <line x1="14.5" y1="41.5" x2="22" y2="34" />
                    <line x1="41.5" y1="41.5" x2="34" y2="34" />
                  </g>
                  <rect x="23" y="23" width="10" height="10" strokeWidth="1.2" opacity="0.9" />
                </g>
              )}

              {state.hitMarkerActive && state.hitMarkerKind === 'kill' && (
                <g stroke="#ffffff" fill="none" data-testid="hud-hitmarker-kill">
                  <g strokeWidth="2.6">
                    <line x1="13" y1="13" x2="21.5" y2="21.5" />
                    <line x1="43" y1="13" x2="34.5" y2="21.5" />
                    <line x1="13" y1="43" x2="21.5" y2="34.5" />
                    <line x1="43" y1="43" x2="34.5" y2="34.5" />
                  </g>
                  <polygon points="28,15 41,28 28,41 15,28" strokeWidth="1.4" opacity="0.92" />
                </g>
              )}

              {/* Outer Grapple Anchor Range Diamond when surface is within 96m */}
              {(state.grappleTargetValid || state.grappleActive) && (
                <polygon
                  points="28,7 49,28 28,49 7,28"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={state.grappleActive ? '1.8' : '0.9'}
                  opacity={state.grappleActive ? '1' : '0.45'}
                />
              )}
            </svg>
          );
        })()}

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

      {/* 4. Collapsible Bottom Center Weapon & Grapple Dock (Zero Side-Panel Clutter, Zen Mode [H]) */}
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
            {/* Voxel Cutter / Anti-Specter Weapon Mode Selector */}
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
                    audioEngine.playModeSwitch(spec.id);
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
                  <span className="hidden md:inline">
                    {spec.label} · {WEAPON_ROLE_CLUE[spec.id]}
                  </span>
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
