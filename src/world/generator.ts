import {VoxelType, WORLD_CONFIG} from '../core/config';
import {megastructureStore, positiveMod, MegastructureStore} from '../core/ssot';

/**
 * Deterministic 3D integer hash -> [0, 1) float.
 * Pure, fast, zero allocations.
 */
export function hash3i(x: number, y: number, z: number, seed: number = WORLD_CONFIG.SEED): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647) ^ seed;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function hash2i(x: number, z: number, seed: number = WORLD_CONFIG.SEED): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(z, 668265263) ^ seed;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export interface SpatialBeaconNode {
  readonly key: string;
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
}

/**
 * Deterministically samples a spatial survey beacon node inside a 24x24x24 macro-cell.
 * Used for quiet spatial exploration & grapple/cutting puzzle waypoints (no enemies).
 */
export function getBeaconInMacroCell(
  mcx: number,
  mcy: number,
  mcz: number,
): SpatialBeaconNode | null {
  // Always place an iconic landmark beacon across the Kilometer Zero spawn atrium chasm
  if (mcx === 0 && mcy === 0 && mcz === -1) {
    return {
      key: '0,0,-1',
      vx: 0,
      vy: 6, // Elevated catwalk pedestal across the first chasm (perfect grapple or stair target)
      vz: -17,
    };
  }
  // Place a second nearby beacon inside a sealed concrete vault on the left flank (voxel-cutting puzzle!)
  if (mcx === -1 && mcy === 0 && mcz === 0) {
    return {
      key: '-1,0,0',
      vx: -9,
      vy: 0,
      vz: -4,
    };
  }

  const chance = hash3i(mcx, mcy, mcz, WORLD_CONFIG.SEED + 991);
  if (chance > 0.36) return null;

  const cell = WORLD_CONFIG.BEACON_CELL_VOXELS;
  const vx = mcx * cell + 6 + Math.floor(hash3i(mcx, mcy, mcz, 101) * 12);
  const vz = mcz * cell + 6 + Math.floor(hash3i(mcx, mcy, mcz, 202) * 12);
  // Align vy onto a stratum floor level + 1
  const stratumBase = mcy * cell;
  const deckOffset = hash3i(mcx, mcy, mcz, 303) > 0.5 ? 12 : 0;
  const vy = stratumBase + deckOffset + 1;

  return {
    key: `${mcx},${mcy},${mcz}`,
    vx,
    vy,
    vz,
  };
}

/**
 * Pure procedural BLAME!-inspired megabrutalist voxel field.
 * Infinite horizontally (X, Z) and vertically (Y, both +infinity and -infinity).
 *
 * Architectural Vocabulary:
 * 1. Kilometer Zero Spawn Atrium & Viaduct (guaranteed breathtaking first-person vista)
 * 2. Infinite Vertical Mega-Chasms spanned by monumental concrete viaducts & catwalks
 * 3. Thick reinforced floor/ceiling slabs separating strata (destructible via Voxel Cutter!)
 * 4. Monolithic labyrinth corridors (6m-8m wide) & towering empty halls (20m-44m high ceilings)
 * 5. Endless diagonal brutalist staircases ascending/descending through shafts
 * 6. Colossal ribbed monolith pillars & recessed brutalist wall coffers
 */
export function sampleProceduralVoxel(vx: number, vy: number, vz: number): VoxelType {
  // =========================================================================
  // 1. KILOMETER ZERO SPAWN SANCTUARY & GRAND ATRIUM VISTA
  // Ensures player spawns grounded on a wide viaduct looking across a towering
  // multi-level brutalist abyss with pillars, endless stairs, and a breach vault.
  // =========================================================================
  if (vx >= -14 && vx <= 14 && vy >= -10 && vy <= 20 && vz >= -24 && vz <= 10) {
    // Main Kilometer Zero Viaduct Bridge along X in [-3, 3], Z in [-20, 9] at floor vy = -1
    if (vx >= -3 && vx <= 3 && vz >= -6 && vz <= 9) {
      if (vy === -1 || vy === -2) return VoxelType.FLOOR_SLAB;
      // Low brutalist bridge parapets with gaps for stair/vault access
      if (vy === 0 && (vx === -3 || vx === 3) && vz >= -2 && vz <= 7 && vz !== 2) {
        return VoxelType.CONDUIT_RIB;
      }
    }

    // Back spawn portal arch behind player at Z = 9..10
    if (vz >= 9 && vz <= 10 && vx >= -5 && vx <= 5 && vy >= -2 && vy <= 8) {
      if (Math.abs(vx) >= 3 || vy >= 6) return VoxelType.CONCRETE_WALL;
    }

    // Colossal Twin Ribbed Atrium Pillars flanking the chasm at X = ±10, Z = -14 & Z = -4
    if ((Math.abs(vx) === 10 || Math.abs(vx) === 11) && (Math.abs(vz + 14) <= 1 || Math.abs(vz + 4) <= 1)) {
      return positiveMod(vy, 6) === 0 ? VoxelType.CONDUIT_RIB : VoxelType.MONOLITH_PILLAR;
    }

    // High Suspended Grapple Target Platform across the chasm (Z in [-24, -14], X in [-4, 4], floor vy = 5)
    // Gap from Z = -6 to Z = -14 (16m abyss!) + elevated +10m -> iconic grapple hook showcase!
    if (vx >= -4 && vx <= 4 && vz >= -24 && vz <= -14) {
      if (vy === 5) return VoxelType.FLOOR_SLAB;
      if (vy === 4 && (Math.abs(vx) === 4 || vz === -14)) return VoxelType.CONDUIT_RIB;
      // Overhead monumental lintel arch above the beacon platform
      if (vy === 12 && (vz === -24 || vz === -14 || Math.abs(vx) === 4)) {
        return VoxelType.CONCRETE_WALL;
      }
    }

    // Ascending Endless Brutalist Staircase Spine on Right Flank (X in [4, 7])
    // Climbs northward from vy = -1 at vz = 2 up to vy = 5 at vz = -10 and connects to upper gallery!
    if (vx >= 4 && vx <= 7 && vz >= -15 && vz <= 4) {
      const stairY = Math.floor((2 - vz) * 0.5) - 1;
      if (vz <= 2 && vz >= -10) {
        if (vy === stairY) return VoxelType.STAIR_STEP;
        if (vy === stairY - 1 || vy === stairY - 2) return VoxelType.CONCRETE_WALL;
        if (vx === 7 && vy === stairY + 1) return VoxelType.CONDUIT_RIB; // Outer stair balustrade
      }
      // Upper right gallery landing connecting stair top to suspended grapple bridge
      if (vz < -10 && vz >= -15 && vy === 5) {
        return VoxelType.FLOOR_SLAB;
      }
    }

    // Left Flank Sealed Concrete Vault (X in [-12, -5], Z in [-8, 0], Y in [-2, 5])
    // Separated by a thin 1-voxel concrete bulkhead at X = -5 so player can carve right through it!
    if (vx >= -12 && vx <= -4 && vz >= -8 && vz <= 0 && vy >= -2 && vy <= 5) {
      // Connecting walkway from viaduct (vx = -4)
      if (vx === -4) {
        if (vy === -1 || vy === -2) return VoxelType.FLOOR_SLAB;
        return VoxelType.AIR;
      }
      // Vault floor & ceiling slab
      if (vy === -1 || vy === -2 || vy === 5) return VoxelType.FLOOR_SLAB;
      // Vault perimeter walls (thin breachable wall at vx === -5 with narrow vertical sighting slit!)
      const isPerimeter = vx === -12 || vx === -5 || vz === -8 || vz === 0;
      if (isPerimeter) {
        // Narrow slit window at vx = -5, vz = -4, vy = 1 so player sees the glowing beacon inside!
        if (vx === -5 && vz === -4 && vy === 1) return VoxelType.AIR;
        return VoxelType.CONCRETE_WALL;
      }
      return VoxelType.AIR;
    }

    // Keep the central atrium chasm air open so nothing blocks the dramatic vista!
    return VoxelType.AIR;
  }

  // =========================================================================
  // 2. MACRO-SCALE INFINITE MEGABRYNTH GRAMMAR
  // =========================================================================
  const stratumH = WORLD_CONFIG.STRATUM_HEIGHT_VOXELS; // 12 voxels = 24m vertical period
  const stratumIdx = Math.floor(vy / stratumH);
  const localY = positiveMod(vy, stratumH); // 0..11 within current stratum

  // Macro grid (32x32 voxels = 64m x 64m architectural blocks)
  const macroX = Math.floor(vx / 32);
  const macroZ = Math.floor(vz / 32);
  const mx = positiveMod(vx, 32);
  const mz = positiveMod(vz, 32);
  const macroTypeHash = hash2i(macroX, macroZ, WORLD_CONFIG.SEED + 17);

  // Colossal Infinite Vertical Mega-Pillars at corners of every 32x32 sector
  const isCornerPillar = (mx <= 2 || mx >= 29) && (mz <= 2 || mz >= 29);
  if (isCornerPillar) {
    if (localY === 0 || localY === 6) return VoxelType.CONDUIT_RIB;
    return VoxelType.MONOLITH_PILLAR;
  }

  // =========================================================================
  // 3. ENDLESS DIAGONAL MEGA-STAIRCASES (Spanning infinitely across Y strata!)
  // Every macro-block has either an X-aligned or Z-aligned endless stair shaft
  // cutting diagonally across vertical space.
  // =========================================================================
  const stairAxisZ = hash2i(macroX, macroZ, 555) > 0.5;
  if (stairAxisZ) {
    // Stair runs along Z inside strip mx in [14, 17]
    if (mx >= 14 && mx <= 17) {
      // 1 step rise per 2 voxels of Z -> continuous infinite diagonal!
      const diag = positiveMod(vz + vy * 2, 32);
      if (diag === 0 || diag === 1) {
        return VoxelType.STAIR_STEP;
      }
      if (diag === 30 || diag === 31 || diag === 29) {
        return VoxelType.CONCRETE_WALL; // Under-stair monolithic stringer beam
      }
      // Balustrade rails along stair flanks
      if ((mx === 14 || mx === 17) && (diag === 2 || diag === 3)) {
        return VoxelType.CONDUIT_RIB;
      }
      // Clear headroom above infinite staircase (5 voxels = 10m clear!)
      if (diag >= 2 && diag <= 12) {
        return VoxelType.AIR;
      }
    }
  } else {
    // Stair runs along X inside strip mz in [14, 17]
    if (mz >= 14 && mz <= 17) {
      const diag = positiveMod(vx + vy * 2, 32);
      if (diag === 0 || diag === 1) {
        return VoxelType.STAIR_STEP;
      }
      if (diag === 30 || diag === 31 || diag === 29) {
        return VoxelType.CONCRETE_WALL;
      }
      if ((mz === 14 || mz === 17) && (diag === 2 || diag === 3)) {
        return VoxelType.CONDUIT_RIB;
      }
      if (diag >= 2 && diag <= 12) {
        return VoxelType.AIR;
      }
    }
  }

  // =========================================================================
  // 4. INFINITE VERTICAL VOID CHASMS & SUSPENDED VIADUCT BRIDGES (~32% of sectors)
  // =========================================================================
  const isMegaChasm = macroTypeHash < 0.34;
  if (isMegaChasm) {
    // Monumental viaduct sky-bridges crossing the infinite abyss every 2 strata
    const hasBridgeX = hash3i(macroX, stratumIdx, macroZ, 701) > 0.35;
    const hasBridgeZ = hash3i(macroX, stratumIdx, macroZ, 702) > 0.35;

    const onBridgeX = hasBridgeX && mz >= 13 && mz <= 18;
    const onBridgeZ = hasBridgeZ && mx >= 13 && mx <= 18;

    if (onBridgeX || onBridgeZ) {
      if (localY === 0 || localY === 1) return VoxelType.FLOOR_SLAB;
      // Brutalist bridge parapet curbs
      if (
        localY === 2 &&
        ((onBridgeX && !onBridgeZ && (mz === 13 || mz === 18)) ||
          (onBridgeZ && !onBridgeX && (mx === 13 || mx === 18)))
      ) {
        // Periodic embrasure gaps in parapet for grappling/jumping
        if (positiveMod(vx + vz, 4) !== 0) return VoxelType.CONDUIT_RIB;
      }
    }

    // Horizontal structural cross-girders spanning high across the chasm
    if (localY === 11 && ((mx >= 14 && mx <= 17 && mz % 8 < 2) || (mz >= 14 && mz <= 17 && mx % 8 < 2))) {
      return VoxelType.CONDUIT_RIB;
    }

    return VoxelType.AIR;
  }

  // =========================================================================
  // 5. EMPTY HIGH-CEILING CATHEDRAL HALLS (~28% of sectors, 24m-48m ceilings!)
  // =========================================================================
  const isCathedralHall = macroTypeHash >= 0.34 && macroTypeHash < 0.62;
  if (isCathedralHall) {
    // Double-height hall spans 2 full strata (24 voxels = 48m tall!)
    const doubleY = positiveMod(vy, stratumH * 2);

    // Reinforced floor slab at bottom of cathedral (2 voxels = 4m thick, breachable!)
    if (doubleY === 0 || doubleY === 1) {
      // Occasional sunken central light-well / vertical shaft opening (6x6 voxels)
      if (mx >= 13 && mx <= 18 && mz >= 13 && mz <= 18 && hash3i(macroX, stratumIdx, macroZ, 808) > 0.55) {
        return VoxelType.AIR;
      }
      return VoxelType.FLOOR_SLAB;
    }

    // Coffered monolithic ceiling ribs at top of cathedral hall
    if (doubleY >= 22) {
      if (mx % 8 <= 1 || mz % 8 <= 1) return VoxelType.CONDUIT_RIB;
      if (doubleY === 23) return VoxelType.FLOOR_SLAB;
    }

    // Mezzanine perimeter balcony catwalks halfway up the cathedral hall (doubleY === 12)
    if (doubleY === 12 && (mx <= 6 || mx >= 25 || mz <= 6 || mz >= 25)) {
      return VoxelType.FLOOR_SLAB;
    }
    if (doubleY === 13 && (mx === 6 || mx === 25 || mz === 6 || mz === 25)) {
      if ((mx + mz) % 3 !== 0) return VoxelType.CONDUIT_RIB;
    }

    // Perimeter monumental buttress walls with tall vertical archway portals
    const onHallBorderX = mx === 0 || mx === 31;
    const onHallBorderZ = mz === 0 || mz === 31;
    if (onHallBorderX || onHallBorderZ) {
      // Giant 6-voxel wide, 9-voxel tall brutalist portal openings centered on each wall
      const inPortal =
        (onHallBorderX && mz >= 13 && mz <= 18 && localY >= 2 && localY <= 9) ||
        (onHallBorderZ && mx >= 13 && mx <= 18 && localY >= 2 && localY <= 9);
      if (inPortal) return VoxelType.AIR;
      return VoxelType.CONCRETE_WALL;
    }

    // Interior free-standing brutalist pilasters / colonnade
    if ((mx === 8 || mx === 23) && (mz === 8 || mz === 23)) {
      return doubleY % 6 === 0 ? VoxelType.CONDUIT_RIB : VoxelType.MONOLITH_PILLAR;
    }

    return VoxelType.AIR;
  }

  // =========================================================================
  // 6. MONOLITHIC LABYRINTH CORRIDORS & CHAMBERS (Remaining ~38% of sectors)
  // Grid of 8x8 voxel sub-cells (16m x 16m): 4-voxel (8m) corridors & austere rooms
  // with 2-voxel reinforced breachable floor slabs!
  // =========================================================================
  const subCellX = Math.floor(vx / 8);
  const subCellZ = Math.floor(vz / 8);
  const sx = positiveMod(vx, 8); // 0..7
  const sz = positiveMod(vz, 8); // 0..7

  // Floor/Ceiling Slab between strata (localY 0 & 1 = 4m slab)
  if (localY === 0 || localY === 1) {
    // 15% of sub-cells have an open vertical shaft hatch for multi-level verticality & grappling
    const hasVerticalShaft = hash3i(subCellX, stratumIdx, subCellZ, 919) < 0.16;
    if (hasVerticalShaft && sx >= 2 && sx <= 5 && sz >= 2 && sz <= 5) {
      return VoxelType.AIR;
    }
    return VoxelType.FLOOR_SLAB;
  }

  // Overhead brutalist ceiling beams at localY === 11
  if (localY === 11 && (sx === 0 || sz === 0)) {
    return VoxelType.CONDUIT_RIB;
  }

  // Carve hollow austere room chambers (~35% of 8x8 sub-cells)
  const isRoom = hash3i(subCellX, stratumIdx, subCellZ, 411) < 0.38;
  if (isRoom && sx >= 1 && sx <= 6 && sz >= 1 && sz <= 6 && localY >= 2 && localY <= 10) {
    return VoxelType.AIR;
  }

  // Maze corridor passages connecting sub-cells along +X and +Z
  // Corridors occupy indices [2..5] (4 voxels = 8m wide! Generous brutalist scale)
  const openNorth = hash3i(subCellX, stratumIdx, subCellZ, 613) > 0.28;
  const openEast = hash3i(subCellX, stratumIdx, subCellZ, 617) > 0.28;
  // Guarantee connectivity: if north closed, east is forced open!
  const connectEast = openEast || !openNorth;
  const openSouth =
    hash3i(subCellX, stratumIdx, subCellZ - 1, 613) > 0.28;
  const openWest =
    hash3i(subCellX - 1, stratumIdx, subCellZ, 617) > 0.28 ||
    !(hash3i(subCellX - 1, stratumIdx, subCellZ, 613) > 0.28);

  const inCenterJunction = sx >= 2 && sx <= 5 && sz >= 2 && sz <= 5;
  const inEastArm = connectEast && sx >= 5 && sz >= 2 && sz <= 5;
  const inWestArm = openWest && sx <= 2 && sz >= 2 && sz <= 5;
  const inNorthArm = openNorth && sz >= 5 && sx >= 2 && sx <= 5;
  const inSouthArm = openSouth && sz <= 2 && sx >= 2 && sx <= 5;

  if (
    localY >= 2 &&
    localY <= 9 &&
    (inCenterJunction || inEastArm || inWestArm || inNorthArm || inSouthArm)
  ) {
    return VoxelType.AIR;
  }

  // Architectural wall detail: recessed vertical slits & horizontal conduit ribs on solid walls
  if (localY === 5 && (sx === 1 || sx === 6 || sz === 1 || sz === 6)) {
    return VoxelType.CONDUIT_RIB;
  }

  return VoxelType.CONCRETE_WALL;
}

/**
 * Authoritative SSOT Voxel Query combining procedural megastructure + player edits.
 */
export function getVoxelAt(
  vx: number,
  vy: number,
  vz: number,
  store: MegastructureStore = megastructureStore,
): VoxelType {
  const edited = store.getEditedVoxel(vx, vy, vz);
  if (edited !== undefined) return edited;
  return sampleProceduralVoxel(vx, vy, vz);
}

export function isVoxelSolid(
  vx: number,
  vy: number,
  vz: number,
  store: MegastructureStore = megastructureStore,
): boolean {
  return getVoxelAt(vx, vy, vz, store) !== VoxelType.AIR;
}
