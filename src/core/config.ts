/**
 * Single Source of Truth (SSOT) Configuration for STRATUM Megastructure.
 * All spatial dimensions, voxel IDs, physics constants, cutter apertures,
 * and monochrome CRT presets are defined once here.
 */

export enum VoxelType {
  AIR = 0,
  CONCRETE_WALL = 1,
  FLOOR_SLAB = 2,
  MONOLITH_PILLAR = 3,
  STAIR_STEP = 4,
  CONDUIT_RIB = 5,
  SCORCHED_CUT = 6,
}

export enum GamePhase {
  TITLE = 'title',
  PLAYING = 'playing',
  PAUSED = 'paused',
}

export enum CutterModeId {
  PRECISION = 0,
  BREACH = 1,
  LANCE = 2,
}

export enum CrtPaletteId {
  PHOSPHOR_WHITE = 'phosphor',
  INK_STARK = 'ink',
  TERMINAL_AMBER = 'amber',
}

export interface CutterModeSpec {
  readonly id: CutterModeId;
  readonly label: string;
  readonly shortCode: string;
  readonly radiusVoxels: number;
  readonly maxRangeMeters: number;
  readonly beamDepthVoxels: number;
  readonly cooldownSec: number;
}

export interface CrtPaletteSpec {
  readonly id: CrtPaletteId;
  readonly label: string;
  readonly tintRgb: readonly [number, number, number];
  readonly contrast: number;
  readonly scanlineStrength: number;
}

export const WORLD_CONFIG = {
  SEED: 409081,
  VOXEL_SIZE: 2.0, // meters per voxel
  CHUNK_SIZE: 16, // voxels per chunk axis (32m x 32m x 32m per chunk)
  ACTIVE_RADIUS_XZ: 2, // 5x5 horizontal chunks (160m x 160m)
  ACTIVE_RADIUS_Y: 2, // 5 vertical chunks (160m vertical window, streaming infinitely)
  MAX_CHUNK_BUILDS_PER_FRAME: 6,
  STRATUM_HEIGHT_VOXELS: 12, // 24m per major architectural deck
  BEACON_CELL_VOXELS: 24, // 48m spatial puzzle grid cell
} as const;

export const PLAYER_CONFIG = {
  HALF_WIDTH: 0.42, // meters (0.84m wide AABB fits easily through 2m single-voxel cuts!)
  HEIGHT: 1.72, // meters (fits through 1-voxel 2.0m horizontal cut!)
  EYE_HEIGHT: 1.52, // meters from feet
  WALK_SPEED: 8.6, // m/s
  SPRINT_SPEED: 13.2, // m/s
  AIR_ACCEL: 24.0, // m/s^2
  GROUND_ACCEL: 58.0, // m/s^2
  GROUND_FRICTION: 12.5,
  AIR_DRAG: 0.9,
  GRAVITY: 25.0, // m/s^2
  JUMP_VELOCITY: 10.6, // m/s (~2.25m jump height, clears 1-voxel 2m steps effortlessly)
  STEP_HEIGHT: 0.65, // smooth auto-step on ledges
  COYOTE_TIME_SEC: 0.13,
  JUMP_BUFFER_SEC: 0.13,
  SPAWN_POS: [0.0, 0.05, 6.0] as const, // Grounded on Kilometer Zero viaduct facing -Z vista
  SPAWN_YAW: 0.0,
  SPAWN_PITCH: 0.06,
} as const;

export const GRAPPLE_CONFIG = {
  MAX_RANGE_METERS: 96.0,
  PULL_ACCEL: 54.0, // m/s^2 reel acceleration
  MAX_PULL_SPEED: 29.0, // m/s
  UPWARD_BIAS: 7.5, // m/s^2 anti-gravity lift while reeling
  ARRIVAL_DISTANCE: 2.3, // auto-release / ledge hover distance
  RELEASE_VAULT_BOOST_Y: 6.8, // m/s upward vault kick when releasing with Jump
  COOLDOWN_SEC: 0.14,
} as const;

export const CUTTER_MODES: readonly CutterModeSpec[] = [
  {
    id: CutterModeId.PRECISION,
    label: 'Precision Bore',
    shortCode: '1x1',
    radiusVoxels: 0.9, // Carves clean 1-2 voxel man-sized passage
    maxRangeMeters: 72.0,
    beamDepthVoxels: 2,
    cooldownSec: 0.14,
  },
  {
    id: CutterModeId.BREACH,
    label: 'Slab Breach',
    shortCode: '3x3',
    radiusVoxels: 1.8, // Blasts 3x3 hole right through thick floor/ceiling slabs
    maxRangeMeters: 68.0,
    beamDepthVoxels: 3,
    cooldownSec: 0.22,
  },
  {
    id: CutterModeId.LANCE,
    label: 'Gravitational Lance',
    shortCode: 'BEAM',
    radiusVoxels: 1.35, // Slices a deep linear tunnel straight through multiple walls
    maxRangeMeters: 104.0,
    beamDepthVoxels: 12,
    cooldownSec: 0.34,
  },
] as const;

export const CRT_PALETTES: Record<CrtPaletteId, CrtPaletteSpec> = {
  [CrtPaletteId.PHOSPHOR_WHITE]: {
    id: CrtPaletteId.PHOSPHOR_WHITE,
    label: 'Phosphor Mono',
    tintRgb: [0.91, 0.94, 0.98],
    contrast: 1.16,
    scanlineStrength: 0.22,
  },
  [CrtPaletteId.INK_STARK]: {
    id: CrtPaletteId.INK_STARK,
    label: 'Manga Ink',
    tintRgb: [0.97, 0.97, 0.96],
    contrast: 1.38,
    scanlineStrength: 0.14,
  },
  [CrtPaletteId.TERMINAL_AMBER]: {
    id: CrtPaletteId.TERMINAL_AMBER,
    label: 'Amber CRT',
    tintRgb: [1.0, 0.78, 0.42],
    contrast: 1.22,
    scanlineStrength: 0.28,
  },
} as const;

export const CRT_ORDER: readonly CrtPaletteId[] = [
  CrtPaletteId.PHOSPHOR_WHITE,
  CrtPaletteId.INK_STARK,
  CrtPaletteId.TERMINAL_AMBER,
] as const;

/** Tone brightness multiplier per voxel material for baked vertex shading */
export const VOXEL_MATERIAL_TONE: Record<VoxelType, number> = {
  [VoxelType.AIR]: 0.0,
  [VoxelType.CONCRETE_WALL]: 0.76,
  [VoxelType.FLOOR_SLAB]: 0.64,
  [VoxelType.MONOLITH_PILLAR]: 0.52,
  [VoxelType.STAIR_STEP]: 0.86,
  [VoxelType.CONDUIT_RIB]: 0.42,
  [VoxelType.SCORCHED_CUT]: 0.94,
};
