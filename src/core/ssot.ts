import {useSyncExternalStore} from 'react';
import {
  CrtPaletteId,
  CRT_ORDER,
  CUTTER_MODES,
  CutterModeId,
  GamePhase,
  PLAYER_CONFIG,
  VoxelType,
  WORLD_CONFIG,
} from './config';

/**
 * DRY Coordinate Conversion Helpers (World <-> Voxel <-> Chunk)
 */
export function worldToVoxel(coordMeters: number): number {
  return Math.floor(coordMeters / WORLD_CONFIG.VOXEL_SIZE);
}

export function voxelToWorldMin(voxelCoord: number): number {
  return voxelCoord * WORLD_CONFIG.VOXEL_SIZE;
}

export function voxelToWorldCenter(voxelCoord: number): number {
  return (voxelCoord + 0.5) * WORLD_CONFIG.VOXEL_SIZE;
}

export function voxelToChunk(voxelCoord: number): number {
  return Math.floor(voxelCoord / WORLD_CONFIG.CHUNK_SIZE);
}

export function positiveMod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

export function makeChunkKey(cx: number, cy: number, cz: number): string {
  return `${cx},${cy},${cz}`;
}

export function parseChunkKey(key: string): [number, number, number] {
  const parts = key.split(',');
  return [Number(parts[0]), Number(parts[1]), Number(parts[2])];
}

export function localVoxelIndex(lx: number, ly: number, lz: number): number {
  const s = WORLD_CONFIG.CHUNK_SIZE;
  return lx + ly * s + lz * s * s;
}

export interface FinalRunSnapshot {
  readonly survivalTimeSec: number;
  readonly bestSurvivalSec: number;
  readonly wave: number;
  readonly ghostsBanished: number;
  readonly survivorLevel: number;
  readonly carvedVoxels: number;
}

export interface HudSnapshot {
  readonly phase: GamePhase;
  readonly cutterMode: CutterModeId;
  readonly crtPalette: CrtPaletteId;
  readonly audioMuted: boolean; // True by default ("без звука"), optional ambient drone toggle
  readonly hudCollapsed: boolean;
  readonly pointerLocked: boolean;
  readonly mouseSensitivity: number; // 0.25 .. 2.5 multiplier
  readonly mouseSmoothing: boolean; // Frame-synced HID micro-smoothing vs Raw 1:1
  readonly playerHp: number;
  readonly playerMaxHp: number;
  readonly playerGhostHp: number; // Trailing rally/damage ghost bar value
  readonly hurtFlashAlpha: number; // 0..1 brief damage vignette cue
  readonly hitMarkerActive: boolean; // Crosshair hit confirm
  readonly hitMarkerKind: 'none' | 'hit' | 'crit' | 'kill';
  readonly weaponChargeRatio: number; // 0..1 live capacitor readiness
  readonly weaponRecoilBloom: number; // 0..1 dynamic crosshair recoil expansion
  readonly wave: number;
  readonly survivalTimeSec: number;
  readonly ghostsBanished: number;
  readonly activeGhostsCount: number;
  readonly survivorLevel: number;
  readonly xpProgressRatio: number; // 0..1 progress to next level
  readonly finalRun: FinalRunSnapshot | null;
  readonly stratumY: number; // Current architectural deck index
  readonly altitudeMeters: number; // Exact Y meters rounded to integer
  readonly sectorX: number;
  readonly sectorZ: number;
  readonly carvedVoxels: number;
  readonly syncedBeacons: number;
  readonly minAltitudeReached: number;
  readonly maxAltitudeReached: number;
  readonly grappleActive: boolean;
  readonly grappleTargetValid: boolean;
  readonly grappleDistanceMeters: number;
  readonly nearestBeaconMeters: number;
}

const MOUSE_PREFS_STORAGE_KEY = 'stratum_mouse_prefs_v1';
const BEST_SURVIVAL_STORAGE_KEY = 'stratum_best_survival_v1';

function loadBestSurvivalSec(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = window.localStorage.getItem(BEST_SURVIVAL_STORAGE_KEY);
    const n = raw ? Number(raw) : 0;
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  } catch {
    return 0;
  }
}

function saveBestSurvivalSec(sec: number): number {
  const prev = loadBestSurvivalSec();
  const best = Math.max(prev, Math.floor(sec));
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(BEST_SURVIVAL_STORAGE_KEY, String(best));
    } catch {
      // Ignore storage quota restrictions
    }
  }
  return best;
}

function loadInitialMousePrefs(): {sensitivity: number; smoothing: boolean} {
  if (typeof window === 'undefined') {
    return {sensitivity: 1.0, smoothing: true};
  }
  try {
    const raw = window.localStorage.getItem(MOUSE_PREFS_STORAGE_KEY);
    if (!raw) return {sensitivity: 1.0, smoothing: true};
    const parsed = JSON.parse(raw) as {sensitivity?: unknown; smoothing?: unknown};
    const sens =
      typeof parsed.sensitivity === 'number' && Number.isFinite(parsed.sensitivity)
        ? Math.max(0.25, Math.min(2.5, parsed.sensitivity))
        : 1.0;
    const smooth = typeof parsed.smoothing === 'boolean' ? parsed.smoothing : true;
    return {sensitivity: sens, smoothing: smooth};
  } catch {
    return {sensitivity: 1.0, smoothing: true};
  }
}

function saveMousePrefs(sensitivity: number, smoothing: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      MOUSE_PREFS_STORAGE_KEY,
      JSON.stringify({sensitivity, smoothing}),
    );
  } catch {
    // Ignore storage quota or sandbox restrictions
  }
}

const INITIAL_STRATUM = Math.floor(
  PLAYER_CONFIG.SPAWN_POS[1] / (WORLD_CONFIG.STRATUM_HEIGHT_VOXELS * WORLD_CONFIG.VOXEL_SIZE),
);

const INITIAL_MOUSE_PREFS = loadInitialMousePrefs();

const INITIAL_SNAPSHOT: HudSnapshot = {
  phase: GamePhase.TITLE,
  cutterMode: CutterModeId.PRECISION,
  crtPalette: CrtPaletteId.PHOSPHOR_WHITE,
  audioMuted: true,
  hudCollapsed: false,
  pointerLocked: false,
  mouseSensitivity: INITIAL_MOUSE_PREFS.sensitivity,
  mouseSmoothing: INITIAL_MOUSE_PREFS.smoothing,
  playerHp: PLAYER_CONFIG.INITIAL_MAX_HP,
  playerMaxHp: PLAYER_CONFIG.INITIAL_MAX_HP,
  playerGhostHp: PLAYER_CONFIG.INITIAL_MAX_HP,
  hurtFlashAlpha: 0,
  hitMarkerActive: false,
  hitMarkerKind: 'none',
  weaponChargeRatio: 1,
  weaponRecoilBloom: 0,
  wave: 1,
  survivalTimeSec: 0,
  ghostsBanished: 0,
  activeGhostsCount: 0,
  survivorLevel: 1,
  xpProgressRatio: 0,
  finalRun: null,
  stratumY: INITIAL_STRATUM,
  altitudeMeters: Math.round(PLAYER_CONFIG.SPAWN_POS[1]),
  sectorX: 0,
  sectorZ: 0,
  carvedVoxels: 0,
  syncedBeacons: 0,
  minAltitudeReached: 0,
  maxAltitudeReached: 0,
  grappleActive: false,
  grappleTargetValid: false,
  grappleDistanceMeters: 0,
  nearestBeaconMeters: 0,
};

/**
 * Authoritative SSOT Store managing UI/HUD snapshot, voxel delta ledger,
 * and discovered spatial nodes without high-frequency React re-render overhead.
 */
export class MegastructureStore {
  private snapshot: HudSnapshot = INITIAL_SNAPSHOT;
  private listeners = new Set<() => void>();

  /** Sparse per-chunk voxel modification map: chunkKey -> (localIdx -> VoxelType) */
  private chunkEdits = new Map<string, Map<number, VoxelType>>();
  private dirtyChunks = new Set<string>();
  private syncedBeaconKeys = new Set<string>();

  /** Command callbacks wired once by the 3D simulation engine */
  private resetPositionHandler: (() => void) | null = null;
  private restartRunHandler: (() => void) | null = null;

  getSnapshot = (): HudSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private emit(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  updateHud(partial: Partial<HudSnapshot>): void {
    let changed = false;
    for (const key of Object.keys(partial) as Array<keyof HudSnapshot>) {
      if (this.snapshot[key] !== partial[key]) {
        changed = true;
        break;
      }
    }
    if (!changed) return;
    this.snapshot = {...this.snapshot, ...partial};
    this.emit();
  }

  setPhase(phase: GamePhase): void {
    if (typeof document !== 'undefined') {
      document.body.dataset.state = phase;
    }
    this.updateHud({phase});
  }

  recordGameOver(stats: {
    survivalTimeSec: number;
    wave: number;
    ghostsBanished: number;
    survivorLevel: number;
  }): void {
    const roundedTime = Math.floor(stats.survivalTimeSec);
    const best = saveBestSurvivalSec(roundedTime);
    const finalRun: FinalRunSnapshot = {
      survivalTimeSec: roundedTime,
      bestSurvivalSec: best,
      wave: stats.wave,
      ghostsBanished: stats.ghostsBanished,
      survivorLevel: stats.survivorLevel,
      carvedVoxels: this.snapshot.carvedVoxels,
    };
    if (typeof document !== 'undefined') {
      document.body.dataset.state = GamePhase.GAMEOVER;
    }
    this.updateHud({
      phase: GamePhase.GAMEOVER,
      playerHp: 0,
      finalRun,
    });
  }

  cycleCutterMode(direction: 1 | -1 = 1): CutterModeId {
    const count = CUTTER_MODES.length;
    const next = (((this.snapshot.cutterMode + direction) % count) + count) % count;
    this.updateHud({cutterMode: next as CutterModeId});
    return next as CutterModeId;
  }

  setCutterMode(mode: CutterModeId): void {
    this.updateHud({cutterMode: mode});
  }

  cycleCrtPalette(): CrtPaletteId {
    const idx = CRT_ORDER.indexOf(this.snapshot.crtPalette);
    const next = CRT_ORDER[(idx + 1) % CRT_ORDER.length];
    this.updateHud({crtPalette: next});
    return next;
  }

  toggleAudioMuted(): boolean {
    const next = !this.snapshot.audioMuted;
    this.updateHud({audioMuted: next});
    return next;
  }

  toggleHudCollapsed(): boolean {
    const next = !this.snapshot.hudCollapsed;
    this.updateHud({hudCollapsed: next});
    return next;
  }

  setMouseSensitivity(value: number): number {
    const clamped = Math.round(Math.max(0.25, Math.min(2.5, value)) * 100) / 100;
    saveMousePrefs(clamped, this.snapshot.mouseSmoothing);
    this.updateHud({mouseSensitivity: clamped});
    return clamped;
  }

  toggleMouseSmoothing(): boolean {
    const next = !this.snapshot.mouseSmoothing;
    saveMousePrefs(this.snapshot.mouseSensitivity, next);
    this.updateHud({mouseSmoothing: next});
    return next;
  }

  registerResetHandler(fn: () => void): void {
    this.resetPositionHandler = fn;
  }

  registerRestartRunHandler(fn: () => void): void {
    this.restartRunHandler = fn;
  }

  triggerPositionReset(): void {
    this.resetPositionHandler?.();
  }

  triggerRestartRun(): void {
    this.resetWorldEdits();
    this.restartRunHandler?.();
  }

  /** Voxel Delta Ledger Operations */
  getEditedVoxel(vx: number, vy: number, vz: number): VoxelType | undefined {
    const s = WORLD_CONFIG.CHUNK_SIZE;
    const cx = voxelToChunk(vx);
    const cy = voxelToChunk(vy);
    const cz = voxelToChunk(vz);
    const chunkMap = this.chunkEdits.get(makeChunkKey(cx, cy, cz));
    if (!chunkMap) return undefined;
    const lx = positiveMod(vx, s);
    const ly = positiveMod(vy, s);
    const lz = positiveMod(vz, s);
    return chunkMap.get(localVoxelIndex(lx, ly, lz));
  }

  setEditedVoxel(vx: number, vy: number, vz: number, type: VoxelType): void {
    const s = WORLD_CONFIG.CHUNK_SIZE;
    const cx = voxelToChunk(vx);
    const cy = voxelToChunk(vy);
    const cz = voxelToChunk(vz);
    const key = makeChunkKey(cx, cy, cz);
    let chunkMap = this.chunkEdits.get(key);
    if (!chunkMap) {
      chunkMap = new Map<number, VoxelType>();
      this.chunkEdits.set(key, chunkMap);
    }
    const lx = positiveMod(vx, s);
    const ly = positiveMod(vy, s);
    const lz = positiveMod(vz, s);
    chunkMap.set(localVoxelIndex(lx, ly, lz), type);

    // Mark target chunk + adjacent boundary chunks dirty so exposed faces & AO update cleanly
    this.dirtyChunks.add(key);
    if (lx === 0) this.dirtyChunks.add(makeChunkKey(cx - 1, cy, cz));
    if (lx === s - 1) this.dirtyChunks.add(makeChunkKey(cx + 1, cy, cz));
    if (ly === 0) this.dirtyChunks.add(makeChunkKey(cx, cy - 1, cz));
    if (ly === s - 1) this.dirtyChunks.add(makeChunkKey(cx, cy + 1, cz));
    if (lz === 0) this.dirtyChunks.add(makeChunkKey(cx, cy, cz - 1));
    if (lz === s - 1) this.dirtyChunks.add(makeChunkKey(cx, cy, cz + 1));
  }

  incrementCarvedVoxels(delta: number): void {
    if (delta <= 0) return;
    this.updateHud({carvedVoxels: this.snapshot.carvedVoxels + delta});
  }

  consumeDirtyChunks(): string[] {
    if (this.dirtyChunks.size === 0) return [];
    const list = Array.from(this.dirtyChunks);
    this.dirtyChunks.clear();
    return list;
  }

  markBeaconSynced(beaconKey: string): boolean {
    if (this.syncedBeaconKeys.has(beaconKey)) return false;
    this.syncedBeaconKeys.add(beaconKey);
    this.updateHud({syncedBeacons: this.syncedBeaconKeys.size});
    return true;
  }

  isBeaconSynced(beaconKey: string): boolean {
    return this.syncedBeaconKeys.has(beaconKey);
  }

  resetWorldEdits(): void {
    this.chunkEdits.clear();
    this.dirtyChunks.clear();
    this.syncedBeaconKeys.clear();
    this.updateHud({
      carvedVoxels: 0,
      syncedBeacons: 0,
      minAltitudeReached: 0,
      maxAltitudeReached: 0,
    });
  }
}

export const megastructureStore = new MegastructureStore();

export function useMegastructureState(): HudSnapshot {
  return useSyncExternalStore(
    megastructureStore.subscribe,
    megastructureStore.getSnapshot,
    megastructureStore.getSnapshot,
  );
}
