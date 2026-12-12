import {
  CUTTER_MODES,
  CutterModeId,
  GHOST_ARCHETYPES,
  GhostArchetypeId,
  PLAYER_CONFIG,
  SURVIVOR_CONFIG,
} from '../core/config';
import {MegastructureStore, megastructureStore, worldToVoxel} from '../core/ssot';
import {isVoxelSolid} from '../world/generator';

export enum GhostAttackPhase {
  NONE = 0,
  WINDUP = 1,
  ACTIVE = 2,
  RECOVERY = 3,
}

export interface GhostEntity {
  id: number;
  archetype: GhostArchetypeId;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  hp: number;
  maxHp: number;
  ghostHp: number; // Delayed trailing damage chunk for world-space HP bar
  assignedSector: number; // 0 .. SURROUND_SECTORS - 1 for 360-degree encirclement
  strafeSign: 1 | -1;
  hoverPhase: number;
  attackPhase: GhostAttackPhase;
  attackTimer: number;
  attackCooldown: number;
  chargeDirX: number;
  chargeDirY: number;
  chargeDirZ: number;
  dealtDamageThisAttack: boolean;
  hitFlashTimer: number;
  hitRecoilPunch: number; // 0..1 squash-and-stretch flinch intensity
  staggerRoll: number; // Rotational flinch tilt (radians)
  dying: boolean;
  deathTimer: number;
  stuckTimer: number;
}

export interface GhostProjectile {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  damage: number;
  radius: number;
  life: number;
}

export interface SoulShard {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  xpValue: number;
  healAmount: number;
  age: number;
  magnetized: boolean;
}

export interface SurvivorCombatState {
  playerHp: number;
  playerMaxHp: number;
  playerGhostHp: number; // Delayed rally/damage bar
  hurtInvulnTimer: number;
  hurtFlashAlpha: number;
  hitMarkerTimer: number;
  hitMarkerKind: 'none' | 'hit' | 'crit' | 'kill';
  defeatDelayTimer: number; // Brief 0.45s beat when HP hits 0 before gameover modal
  isDefeated: boolean;
  survivalTimeSec: number;
  wave: number;
  lastAnnouncedWave: number;
  spawnTimer: number;
  sectorRebalanceTimer: number;
  autoWardTimer: number;
  autoWardFlashTimer: number;
  ghostsBanished: number;
  survivorLevel: number;
  xp: number;
  xpToNextLevel: number;
  nextEntityId: number;
  rngState: number;
  ghosts: GhostEntity[];
  projectiles: GhostProjectile[];
  soulShards: SoulShard[];
}

export interface CombatStepEvents {
  playerDamaged: boolean;
  damageAmount: number;
  knockbackX: number;
  knockbackY: number;
  knockbackZ: number;
  telegraphTriggered: boolean;
  telegraphIsBanshee: boolean;
  soulsCollected: number;
  leveledUp: boolean;
  autoWardTriggered: boolean;
  autoWardKills: number;
  triggerGameOver: boolean;
}

export interface CutterCombatResult {
  readonly hitCount: number;
  readonly killCount: number;
  readonly critCount: number;
  readonly vaporizedOrbs: number;
  readonly hitPositions: ReadonlyArray<readonly [number, number, number]>;
  readonly killPositions: ReadonlyArray<readonly [number, number, number]>;
}

/** Fast deterministic LCG PRNG so spawns & tests are 100% reproducible */
export function nextRandom(state: SurvivorCombatState): number {
  state.rngState = (Math.imul(state.rngState, 1664525) + 1013904223) >>> 0;
  return state.rngState / 4294967296;
}

export function createInitialSurvivorState(seed = 733109): SurvivorCombatState {
  return {
    playerHp: PLAYER_CONFIG.INITIAL_MAX_HP,
    playerMaxHp: PLAYER_CONFIG.INITIAL_MAX_HP,
    playerGhostHp: PLAYER_CONFIG.INITIAL_MAX_HP,
    hurtInvulnTimer: 0,
    hurtFlashAlpha: 0,
    hitMarkerTimer: 0,
    hitMarkerKind: 'none',
    defeatDelayTimer: 0,
    isDefeated: false,
    survivalTimeSec: 0,
    wave: 1,
    lastAnnouncedWave: 1,
    spawnTimer: 0.65, // First ghosts appear promptly after entering!
    sectorRebalanceTimer: 0,
    autoWardTimer: SURVIVOR_CONFIG.AUTO_WARD_INTERVAL_SEC,
    autoWardFlashTimer: 0,
    ghostsBanished: 0,
    survivorLevel: 1,
    xp: 0,
    xpToNextLevel: SURVIVOR_CONFIG.BASE_XP_TO_LEVEL,
    nextEntityId: 1,
    rngState: seed >>> 0,
    ghosts: [],
    projectiles: [],
    soulShards: [],
  };
}

/**
 * Computes classic DOOM Y-axis cylindrical billboard yaw angle (radians)
 * so a 2D quad facing +Z in local space rotates cleanly to face the player camera.
 */
export function computeDoomBillboardYaw(
  spriteX: number,
  spriteZ: number,
  cameraX: number,
  cameraZ: number,
): number {
  return Math.atan2(cameraX - spriteX, cameraZ - spriteZ);
}

/**
 * Selects ghost archetype according to Vampire Survivors wave progression.
 */
export function pickArchetypeForWave(
  state: SurvivorCombatState,
  wave: number,
): GhostArchetypeId {
  const r = nextRandom(state);
  if (wave <= 1) {
    // Opening wave: Shroud Wraiths + Flank Phantoms + occasional early Banshee after 10s
    if (state.survivalTimeSec > 10 && r > 0.78) return GhostArchetypeId.BANSHEE;
    return r < 0.54 ? GhostArchetypeId.WRAITH : GhostArchetypeId.PHANTOM;
  }
  if (wave === 2) {
    if (r < 0.36) return GhostArchetypeId.WRAITH;
    if (r < 0.68) return GhostArchetypeId.PHANTOM;
    if (r < 0.9) return GhostArchetypeId.BANSHEE;
    return GhostArchetypeId.ARCHON;
  }
  // Wave 3+: Full spectral menagerie
  if (r < 0.28) return GhostArchetypeId.WRAITH;
  if (r < 0.56) return GhostArchetypeId.PHANTOM;
  if (r < 0.82) return GhostArchetypeId.BANSHEE;
  return GhostArchetypeId.ARCHON;
}

function isAirSphereClear(
  wx: number,
  wy: number,
  wz: number,
  store: MegastructureStore,
): boolean {
  const vx = worldToVoxel(wx);
  const vy = worldToVoxel(wy);
  const vz = worldToVoxel(wz);
  return !isVoxelSolid(vx, vy, vz, store);
}

/**
 * Finds an open 3D perimeter spawn coordinate around the player (Vampire Survivors style ring).
 * Distributes spawns across under-populated compass sectors so enemies naturally encircle!
 */
export function findPerimeterSpawnPosition(
  state: SurvivorCombatState,
  px: number,
  py: number,
  pz: number,
  archetype: GhostArchetypeId,
  store: MegastructureStore,
): {x: number; y: number; z: number; sector: number} {
  const sectors = SURVIVOR_CONFIG.SURROUND_SECTORS;
  const counts = new Int32Array(sectors);
  for (let i = 0; i < state.ghosts.length; i++) {
    const g = state.ghosts[i];
    if (!g.dying) {
      counts[g.assignedSector % sectors]++;
    }
  }

  // Pick least-populated sector (with random tie-breaking)
  let bestSector = Math.floor(nextRandom(state) * sectors);
  let bestCount = counts[bestSector];
  for (let s = 0; s < sectors; s++) {
    const idx = (bestSector + s) % sectors;
    if (counts[idx] < bestCount) {
      bestCount = counts[idx];
      bestSector = idx;
    }
  }

  const spec = GHOST_ARCHETYPES[archetype];
  const sectorWidth = (Math.PI * 2) / sectors;

  for (let attempt = 0; attempt < 10; attempt++) {
    const sec = (bestSector + attempt) % sectors;
    const angle = (sec + 0.2 + nextRandom(state) * 0.6) * sectorWidth;
    const dist =
      SURVIVOR_CONFIG.SPAWN_RADIUS_MIN +
      nextRandom(state) * (SURVIVOR_CONFIG.SPAWN_RADIUS_MAX - SURVIVOR_CONFIG.SPAWN_RADIUS_MIN);
    const heightJitter = (nextRandom(state) - 0.35) * 5.5 + spec.hoverHeightOffset;

    const sx = px + Math.cos(angle) * dist;
    const sy = py + PLAYER_CONFIG.EYE_HEIGHT + heightJitter;
    const sz = pz + Math.sin(angle) * dist;

    if (isAirSphereClear(sx, sy, sz, store)) {
      return {x: sx, y: sy, z: sz, sector: sec};
    }
    // Try slightly higher into open atrium air
    if (isAirSphereClear(sx, sy + 4.5, sz, store)) {
      return {x: sx, y: sy + 4.5, z: sz, sector: sec};
    }
  }

  // Fallback elevated open chasm spawn
  const fallbackAngle = bestSector * sectorWidth;
  return {
    x: px + Math.cos(fallbackAngle) * 22.0,
    y: py + 6.5 + spec.hoverHeightOffset,
    z: pz + Math.sin(fallbackAngle) * 22.0,
    sector: bestSector,
  };
}

export function spawnGhost(
  state: SurvivorCombatState,
  px: number,
  py: number,
  pz: number,
  archetype: GhostArchetypeId,
  store: MegastructureStore = megastructureStore,
  explicitPos?: readonly [number, number, number],
): GhostEntity {
  const spec = GHOST_ARCHETYPES[archetype];
  const waveHpScale = 1 + (state.wave - 1) * 0.14;
  const scaledMaxHp = Math.round(spec.maxHp * waveHpScale);

  const spawnLoc = explicitPos
    ? {
        x: explicitPos[0],
        y: explicitPos[1],
        z: explicitPos[2],
        sector: state.nextEntityId % SURVIVOR_CONFIG.SURROUND_SECTORS,
      }
    : findPerimeterSpawnPosition(state, px, py, pz, archetype, store);

  const ghost: GhostEntity = {
    id: state.nextEntityId++,
    archetype,
    x: spawnLoc.x,
    y: spawnLoc.y,
    z: spawnLoc.z,
    vx: 0,
    vy: 0,
    vz: 0,
    hp: scaledMaxHp,
    maxHp: scaledMaxHp,
    ghostHp: scaledMaxHp,
    assignedSector: spawnLoc.sector,
    strafeSign: nextRandom(state) < 0.5 ? 1 : -1,
    hoverPhase: nextRandom(state) * Math.PI * 2,
    attackPhase: GhostAttackPhase.NONE,
    attackTimer: 0,
    attackCooldown: 0.7 + nextRandom(state) * 0.8,
    chargeDirX: 0,
    chargeDirY: 0,
    chargeDirZ: -1,
    dealtDamageThisAttack: false,
    hitFlashTimer: 0,
    hitRecoilPunch: 0,
    staggerRoll: 0,
    dying: false,
    deathTimer: 0,
    stuckTimer: 0,
  };

  state.ghosts.push(ghost);
  return ghost;
}

/**
 * Seeds an immediate, well-spaced 3-species vanguard across the forward chasm vista
 * when a run starts so players immediately see distinct DOOM 2D flying ghosts encircling them.
 */
export function seedOpeningEncounter(
  state: SurvivorCombatState,
  px: number,
  py: number,
  pz: number,
  store: MegastructureStore = megastructureStore,
): void {
  if (state.ghosts.length > 0) return;
  const placements: ReadonlyArray<{
    arch: GhostArchetypeId;
    dx: number;
    dy: number;
    dz: number;
    sector: number;
  }> = [
    {arch: GhostArchetypeId.WRAITH, dx: -3.4, dy: 2.6, dz: -12.5, sector: 8},
    {arch: GhostArchetypeId.PHANTOM, dx: 3.6, dy: 3.8, dz: -14.5, sector: 10},
    {arch: GhostArchetypeId.BANSHEE, dx: -0.3, dy: 4.9, dz: -17.0, sector: 9},
  ];

  for (const p of placements) {
    let sx = px + p.dx;
    let sy = py + p.dy;
    const sz = pz + p.dz;
    if (!isAirSphereClear(sx, sy, sz, store)) {
      sx = px + p.dx * 0.5;
      sy = py + p.dy + 2.5;
    }
    const g = spawnGhost(state, px, py, pz, p.arch, store, [sx, sy, sz]);
    g.assignedSector = p.sector;
  }
}

/**
 * Rebalances angular encirclement sectors among living ghosts so enemies spread evenly
 * in 360 degrees around the player ("Окружение") rather than queueing on one azimuth.
 */
export function rebalanceEncirclementSectors(
  state: SurvivorCombatState,
  px: number,
  pz: number,
): void {
  const sectors = SURVIVOR_CONFIG.SURROUND_SECTORS;
  const living: Array<{ghost: GhostEntity; currentAngle: number}> = [];

  for (let i = 0; i < state.ghosts.length; i++) {
    const g = state.ghosts[i];
    if (g.dying) continue;
    let ang = Math.atan2(g.z - pz, g.x - px);
    if (ang < 0) ang += Math.PI * 2;
    living.push({ghost: g, currentAngle: ang});
  }

  if (living.length <= 1) return;

  // Sort ghosts by their actual current azimuth around the player and assign staggered sectors!
  // This guarantees minimum crossing paths AND uniform 360-degree encirclement!
  living.sort((a, b) => a.currentAngle - b.currentAngle);
  const n = living.length;
  for (let i = 0; i < n; i++) {
    // Map index i evenly across the 12 compass sectors, anchored near first ghost's azimuth
    const baseSector = Math.floor((living[0].currentAngle / (Math.PI * 2)) * sectors);
    const spreadSector = (baseSector + Math.round((i * sectors) / Math.max(n, 1))) % sectors;
    living[i].ghost.assignedSector = spreadSector;
  }
}

function killGhostAndDropSoul(state: SurvivorCombatState, g: GhostEntity): void {
  if (g.dying) return;
  g.dying = true;
  g.deathTimer = 0.34;
  g.attackPhase = GhostAttackPhase.NONE;
  state.ghostsBanished++;

  const spec = GHOST_ARCHETYPES[g.archetype];
  state.soulShards.push({
    id: state.nextEntityId++,
    x: g.x,
    y: g.y,
    z: g.z,
    vx: (nextRandom(state) - 0.5) * 3.0,
    vy: 2.2 + nextRandom(state) * 2.0,
    vz: (nextRandom(state) - 0.5) * 3.0,
    xpValue: spec.xpValue,
    healAmount: SURVIVOR_CONFIG.SOUL_HEAL_AMOUNT,
    age: 0,
    magnetized: false,
  });
}

function closestPointOnSegment(
  px: number,
  py: number,
  pz: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
): {distSq: number; t: number; cx: number; cy: number; cz: number} {
  const abx = bx - ax;
  const aby = by - ay;
  const abz = bz - az;
  const abLenSq = abx * abx + aby * aby + abz * abz;
  if (abLenSq < 1e-6) {
    const dx = px - ax;
    const dy = py - ay;
    const dz = pz - az;
    return {distSq: dx * dx + dy * dy + dz * dz, t: 0, cx: ax, cy: ay, cz: az};
  }
  const t = Math.max(
    0,
    Math.min(1, ((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / abLenSq),
  );
  const cx = ax + abx * t;
  const cy = ay + aby * t;
  const cz = az + abz * t;
  const dx = px - cx;
  const dy = py - cy;
  const dz = pz - cz;
  return {distSq: dx * dx + dy * dy + dz * dz, t, cx, cy, cz};
}

/**
 * Returns distance to the closest living ghost along the aim ray closer than `maxWallDist`,
 * or `null` if no ghost intercepts the ray before hitting concrete.
 */
export function rayHitsGhostBeforeWall(
  state: SurvivorCombatState,
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxWallDist: number,
  hitRadiusBonus: number,
): number | null {
  if (maxWallDist <= 0.1) return null;
  const len = Math.hypot(dx, dy, dz) || 1;
  const ndx = dx / len;
  const ndy = dy / len;
  const ndz = dz / len;
  const endX = ox + ndx * maxWallDist;
  const endY = oy + ndy * maxWallDist;
  const endZ = oz + ndz * maxWallDist;

  let bestDist: number | null = null;
  for (let i = 0; i < state.ghosts.length; i++) {
    const g = state.ghosts[i];
    if (g.dying) continue;
    const spec = GHOST_ARCHETYPES[g.archetype];
    const hitR = hitRadiusBonus + spec.radius;
    const seg = closestPointOnSegment(g.x, g.y, g.z, ox, oy, oz, endX, endY, endZ);
    if (seg.distSq <= hitR * hitR) {
      const hitDist = seg.t * maxWallDist;
      if (bestDist === null || hitDist < bestDist) {
        bestDist = hitDist;
      }
    }
  }
  return bestDist;
}

/**
 * Evaluates a player Voxel Cutter / Gravitational Beam shot against all flying ghosts.
 * Supports single-target precision bore, 5.2m shockwave breach AoE, and 104m piercing rail lance!
 */
export function applyCutterShotToGhosts(
  state: SurvivorCombatState,
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxBeamDist: number,
  modeId: CutterModeId,
): CutterCombatResult {
  const mode = CUTTER_MODES[modeId];
  const levelDmgMult = 1 + (state.survivorLevel - 1) * 0.14;
  const damage = Math.round(mode.combatDamage * levelDmgMult);

  const len = Math.hypot(dx, dy, dz) || 1;
  const ndx = dx / len;
  const ndy = dy / len;
  const ndz = dz / len;

  const endX = ox + ndx * maxBeamDist;
  const endY = oy + ndy * maxBeamDist;
  const endZ = oz + ndz * maxBeamDist;

  // Gather candidate ray intersections
  const rayHits: Array<{ghost: GhostEntity; t: number}> = [];
  for (let i = 0; i < state.ghosts.length; i++) {
    const g = state.ghosts[i];
    if (g.dying) continue;
    const spec = GHOST_ARCHETYPES[g.archetype];
    const hitR = mode.combatHitRadius + spec.radius;
    const seg = closestPointOnSegment(g.x, g.y, g.z, ox, oy, oz, endX, endY, endZ);
    if (seg.distSq <= hitR * hitR) {
      rayHits.push({ghost: g, t: seg.t});
    }
  }

  rayHits.sort((a, b) => a.t - b.t);

  const damagedIds = new Set<number>();
  const hitPositions: Array<[number, number, number]> = [];
  const killPositions: Array<[number, number, number]> = [];
  let killCount = 0;
  let critCount = 0;

  const applyDamage = (
    g: GhostEntity,
    baseDmg: number,
    kbX: number,
    kbY: number,
    kbZ: number,
  ) => {
    if (damagedIds.has(g.id) || g.dying) return;
    damagedIds.add(g.id);

    // Counter-Interrupt Critical Hit when sniping a ghost during its WINDUP telegraph!
    const isTelegraphCounter = g.attackPhase === GhostAttackPhase.WINDUP;
    const finalDmg = isTelegraphCounter ? Math.round(baseDmg * 1.35) : baseDmg;
    if (isTelegraphCounter) {
      critCount++;
      g.attackPhase = GhostAttackPhase.RECOVERY;
      g.attackTimer = 0.52;
    }

    g.hp -= finalDmg;
    g.hitFlashTimer = isTelegraphCounter ? 0.19 : 0.14;
    const punchWeight = Math.min(1.0, finalDmg / Math.max(35, g.maxHp * 0.55));
    g.hitRecoilPunch = Math.min(1.0, Math.max(g.hitRecoilPunch, 0.55 + punchWeight * 0.45));
    g.staggerRoll = (g.id % 2 === 0 ? 1 : -1) * (0.22 + punchWeight * 0.24) * g.strafeSign;

    const kbMult = isTelegraphCounter ? 1.35 : 1.0;
    g.vx += kbX * kbMult;
    g.vy += kbY * kbMult;
    g.vz += kbZ * kbMult;

    hitPositions.push([g.x, g.y, g.z]);
    if (g.hp <= 0) {
      killCount++;
      killPositions.push([g.x, g.y, g.z]);
      // Launch banished ghost dramatically along impact trajectory during KO shatter!
      g.vx += kbX * 0.45;
      g.vy += 2.4;
      g.vz += kbZ * 0.45;
      killGhostAndDropSoul(state, g);
    }
  };

  if (mode.piercesTargets) {
    // Gravitational Lance pierces EVERY ghost along the beam!
    for (let i = 0; i < rayHits.length; i++) {
      const g = rayHits[i].ghost;
      applyDamage(
        g,
        damage,
        ndx * mode.knockbackImpulse,
        ndy * mode.knockbackImpulse * 0.5 + 2.5,
        ndz * mode.knockbackImpulse,
      );
    }
  } else if (rayHits.length > 0) {
    // Hit primary closest ghost
    const primary = rayHits[0].ghost;
    applyDamage(
      primary,
      damage,
      ndx * mode.knockbackImpulse,
      ndy * mode.knockbackImpulse * 0.5 + 2.0,
      ndz * mode.knockbackImpulse,
    );

    // Slab Breach AoE explosion centered on the hit ghost!
    if (mode.splashRadiusMeters > 0) {
      const rSq = mode.splashRadiusMeters * mode.splashRadiusMeters;
      for (let i = 0; i < state.ghosts.length; i++) {
        const g = state.ghosts[i];
        if (g.dying || g.id === primary.id) continue;
        const rx = g.x - primary.x;
        const ry = g.y - primary.y;
        const rz = g.z - primary.z;
        const dSq = rx * rx + ry * ry + rz * rz;
        if (dSq <= rSq) {
          const d = Math.sqrt(dSq) || 1;
          applyDamage(
            g,
            Math.round(damage * 0.85),
            (rx / d) * mode.knockbackImpulse,
            (ry / d) * mode.knockbackImpulse * 0.6 + 3.0,
            (rz / d) * mode.knockbackImpulse,
          );
        }
      }
    }
  } else if (mode.splashRadiusMeters > 0) {
    // Slab Breach fired into a wall/floor near ghosts -> AoE splash around beam endpoint!
    const rSq = mode.splashRadiusMeters * mode.splashRadiusMeters;
    for (let i = 0; i < state.ghosts.length; i++) {
      const g = state.ghosts[i];
      if (g.dying) continue;
      const rx = g.x - endX;
      const ry = g.y - endY;
      const rz = g.z - endZ;
      const dSq = rx * rx + ry * ry + rz * rz;
      if (dSq <= rSq) {
        const d = Math.sqrt(dSq) || 1;
        applyDamage(
          g,
          Math.round(damage * 0.8),
          (rx / d) * mode.knockbackImpulse,
          (ry / d) * mode.knockbackImpulse * 0.6 + 3.0,
          (rz / d) * mode.knockbackImpulse,
        );
      }
    }
  }

  // Also allow player shots to vaporize incoming Archon spectral orbs!
  let vaporizedOrbs = 0;
  for (let p = state.projectiles.length - 1; p >= 0; p--) {
    const orb = state.projectiles[p];
    const seg = closestPointOnSegment(orb.x, orb.y, orb.z, ox, oy, oz, endX, endY, endZ);
    if (seg.distSq <= (mode.combatHitRadius + orb.radius + 0.35) ** 2) {
      hitPositions.push([orb.x, orb.y, orb.z]);
      state.projectiles.splice(p, 1);
      vaporizedOrbs++;
    }
  }

  if (hitPositions.length > 0) {
    state.hitMarkerTimer = killCount > 0 ? 0.22 : critCount > 0 ? 0.18 : 0.14;
    state.hitMarkerKind = killCount > 0 ? 'kill' : critCount > 0 ? 'crit' : 'hit';
  }

  return {
    hitCount: hitPositions.length,
    killCount,
    critCount,
    vaporizedOrbs,
    hitPositions,
    killPositions,
  };
}

function damagePlayer(
  state: SurvivorCombatState,
  amount: number,
  fromX: number,
  fromY: number,
  fromZ: number,
  px: number,
  py: number,
  pz: number,
  events: CombatStepEvents,
): void {
  if (state.hurtInvulnTimer > 0 || state.isDefeated) return;

  state.playerHp = Math.max(0, state.playerHp - amount);
  state.hurtInvulnTimer = PLAYER_CONFIG.HURT_INVULN_SEC;
  state.hurtFlashAlpha = 1.0;

  const kx = px - fromX;
  const ky = py + 1.0 - fromY;
  const kz = pz - fromZ;
  const kLen = Math.hypot(kx, ky, kz) || 1;

  events.playerDamaged = true;
  events.damageAmount += amount;
  events.knockbackX = (kx / kLen) * 7.5;
  events.knockbackY = Math.max(2.2, (ky / kLen) * 4.5);
  events.knockbackZ = (kz / kLen) * 7.5;

  if (state.playerHp <= 0) {
    state.isDefeated = true;
    state.defeatDelayTimer = 0.45;
  }
}

/**
 * Advances one simulation step of Vampire Survivors wave spawning, smart 3D flying ghost AI,
 * Boids anti-clumping separation, angular encirclement, crowd-token attacks, projectiles, and soul shards.
 */
export function stepSurvivorSimulation(
  state: SurvivorCombatState,
  px: number,
  py: number,
  pz: number,
  playerYaw: number,
  playerPitch: number,
  rawDt: number,
  store: MegastructureStore = megastructureStore,
): CombatStepEvents {
  const dt = Math.min(Math.max(rawDt, 0), 0.05);
  const events: CombatStepEvents = {
    playerDamaged: false,
    damageAmount: 0,
    knockbackX: 0,
    knockbackY: 0,
    knockbackZ: 0,
    telegraphTriggered: false,
    telegraphIsBanshee: false,
    soulsCollected: 0,
    leveledUp: false,
    autoWardTriggered: false,
    autoWardKills: 0,
    triggerGameOver: false,
  };

  if (dt === 0) return events;

  // Handle post-defeat dramatic beat (0.45s) before opening Game Over modal
  if (state.isDefeated) {
    state.defeatDelayTimer -= dt;
    state.hurtFlashAlpha = Math.max(0.35, state.hurtFlashAlpha - dt * 1.2);
    state.playerGhostHp = Math.max(0, state.playerGhostHp - dt * 55);
    if (state.defeatDelayTimer <= 0) {
      events.triggerGameOver = true;
    }
    return events;
  }

  // 1. Timers & Delayed Trailing Ghost Damage Bar
  state.survivalTimeSec += dt;
  state.hurtInvulnTimer = Math.max(0, state.hurtInvulnTimer - dt);
  state.hurtFlashAlpha = Math.max(0, state.hurtFlashAlpha - dt * 2.8);
  state.hitMarkerTimer = Math.max(0, state.hitMarkerTimer - dt);
  if (state.hitMarkerTimer <= 0) {
    state.hitMarkerKind = 'none';
  }
  state.autoWardFlashTimer = Math.max(0, state.autoWardFlashTimer - dt);

  if (state.playerGhostHp > state.playerHp) {
    // Wait briefly during invuln, then smoothly drain trailing damage ghost bar
    if (state.hurtInvulnTimer < PLAYER_CONFIG.HURT_INVULN_SEC * 0.55) {
      state.playerGhostHp = Math.max(state.playerHp, state.playerGhostHp - dt * 36.0);
    }
  } else {
    state.playerGhostHp = state.playerHp;
  }

  // 2. Vampire Survivors Escalating Wave & Continuous Ring Spawner
  const currentWave = Math.floor(state.survivalTimeSec / SURVIVOR_CONFIG.WAVE_DURATION_SEC) + 1;
  if (currentWave > state.wave) {
    state.wave = currentWave;
    // Wave transition surge: spawn a coordinated flanking pack of 3 ghosts immediately!
    const maxCap = Math.min(
      SURVIVOR_CONFIG.MAX_GHOSTS_CAP,
      SURVIVOR_CONFIG.BASE_MAX_GHOSTS + (state.wave - 1) * SURVIVOR_CONFIG.GHOSTS_PER_WAVE,
    );
    for (let s = 0; s < 3 && state.ghosts.length < maxCap; s++) {
      const arch = pickArchetypeForWave(state, state.wave);
      spawnGhost(state, px, py, pz, arch, store);
    }
  }

  const maxActiveGhosts = Math.min(
    SURVIVOR_CONFIG.MAX_GHOSTS_CAP,
    SURVIVOR_CONFIG.BASE_MAX_GHOSTS + (state.wave - 1) * SURVIVOR_CONFIG.GHOSTS_PER_WAVE,
  );
  const spawnInterval = Math.max(
    SURVIVOR_CONFIG.MIN_SPAWN_INTERVAL_SEC,
    SURVIVOR_CONFIG.BASE_SPAWN_INTERVAL_SEC - (state.wave - 1) * 0.14,
  );

  let livingCount = 0;
  for (let i = 0; i < state.ghosts.length; i++) {
    if (!state.ghosts[i].dying) livingCount++;
  }

  state.spawnTimer -= dt;
  if (state.spawnTimer <= 0) {
    state.spawnTimer = spawnInterval;
    if (livingCount < maxActiveGhosts) {
      const batch = state.wave >= 3 && livingCount + 2 <= maxActiveGhosts ? 2 : 1;
      for (let b = 0; b < batch; b++) {
        const arch = pickArchetypeForWave(state, state.wave);
        spawnGhost(state, px, py, pz, arch, store);
      }
    }
  }

  // 3. Periodic 360-Degree Encirclement Sector Rebalancing
  state.sectorRebalanceTimer -= dt;
  if (state.sectorRebalanceTimer <= 0) {
    state.sectorRebalanceTimer = 0.35;
    rebalanceEncirclementSectors(state, px, pz);
  }

  // 4. Vampire Survivors Automatic Resonance Ward Pulse (scales with Survivor Level!)
  const wardInterval = Math.max(
    1.6,
    SURVIVOR_CONFIG.AUTO_WARD_INTERVAL_SEC - (state.survivorLevel - 1) * 0.22,
  );
  state.autoWardTimer -= dt;
  if (state.autoWardTimer <= 0) {
    // Only trigger pulse if at least one ghost is within ward range!
    const wardR = SURVIVOR_CONFIG.AUTO_WARD_RADIUS + (state.survivorLevel - 1) * 0.5;
    const wardRSq = wardR * wardR;
    const eyeY = py + PLAYER_CONFIG.EYE_HEIGHT * 0.7;
    let hitAny = false;
    const wardDmg = Math.round(
      SURVIVOR_CONFIG.AUTO_WARD_BASE_DAMAGE * (1 + (state.survivorLevel - 1) * 0.2),
    );

    for (let i = 0; i < state.ghosts.length; i++) {
      const g = state.ghosts[i];
      if (g.dying) continue;
      const dx = g.x - px;
      const dy = g.y - eyeY;
      const dz = g.z - pz;
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq <= wardRSq) {
        hitAny = true;
        const d = Math.sqrt(dSq) || 1;
        g.hp -= wardDmg;
        g.hitFlashTimer = 0.12;
        g.vx += (dx / d) * 9.5;
        g.vy += (dy / d) * 4.5 + 1.5;
        g.vz += (dz / d) * 9.5;
        if (g.hp <= 0) {
          events.autoWardKills++;
          killGhostAndDropSoul(state, g);
        }
      }
    }

    if (hitAny) {
      state.autoWardTimer = wardInterval;
      state.autoWardFlashTimer = 0.25;
      events.autoWardTriggered = true;
    } else {
      // Keep ready on hair-trigger check when a flanker enters proximity
      state.autoWardTimer = 0.15;
    }
  }

  // 5. Count Active Crowd Attack Tokens
  let activeAttackTokens = 0;
  for (let i = 0; i < state.ghosts.length; i++) {
    const g = state.ghosts[i];
    if (
      !g.dying &&
      (g.attackPhase === GhostAttackPhase.WINDUP || g.attackPhase === GhostAttackPhase.ACTIVE)
    ) {
      activeAttackTokens++;
    }
  }

  // Player basis vectors for blind-spot flanking & crosshair-evasion checks
  const pEyeX = px;
  const pEyeY = py + PLAYER_CONFIG.EYE_HEIGHT;
  const pEyeZ = pz;
  const cosPitch = Math.cos(playerPitch);
  const aimX = -Math.sin(playerYaw) * cosPitch;
  const aimY = Math.sin(playerPitch);
  const aimZ = -Math.cos(playerYaw) * cosPitch;
  const sectorWidth = (Math.PI * 2) / SURVIVOR_CONFIG.SURROUND_SECTORS;

  // 6. Step Each Flying Ghost (Archetype Steering + 3D Boids Separation + Voxel Avoidance + Attack)
  for (let i = state.ghosts.length - 1; i >= 0; i--) {
    const g = state.ghosts[i];

    // KO Dissolve transition
    if (g.dying) {
      g.deathTimer -= dt;
      g.x += g.vx * dt;
      g.y += (g.vy + 1.4) * dt;
      g.z += g.vz * dt;
      g.vx *= Math.exp(-5 * dt);
      g.vy *= Math.exp(-5 * dt);
      g.vz *= Math.exp(-5 * dt);
      if (g.deathTimer <= 0) {
        state.ghosts.splice(i, 1);
      }
      continue;
    }

    g.hitFlashTimer = Math.max(0, g.hitFlashTimer - dt);
    g.hitRecoilPunch = Math.max(0, g.hitRecoilPunch - dt * 6.5);
    g.staggerRoll *= Math.exp(-14 * dt);
    if (g.ghostHp > g.hp) {
      if (g.hitFlashTimer <= 0.04) {
        g.ghostHp = Math.max(g.hp, g.ghostHp - g.maxHp * 1.45 * dt);
      }
    } else {
      g.ghostHp = g.hp;
    }
    g.attackCooldown = Math.max(0, g.attackCooldown - dt);
    g.hoverPhase += dt * 2.4;

    const toPx = pEyeX - g.x;
    const toPy = pEyeY - g.y;
    const toPz = pEyeZ - g.z;
    const distToPlayer = Math.hypot(toPx, toPy, toPz) || 0.001;

    // Vampire Survivors Distance Relocation when player grapples far across megastructure
    if (distToPlayer > SURVIVOR_CONFIG.RELOCATE_DISTANCE) {
      const reloc = findPerimeterSpawnPosition(state, px, py, pz, g.archetype, store);
      g.x = reloc.x;
      g.y = reloc.y;
      g.z = reloc.z;
      g.vx = 0;
      g.vy = 0;
      g.vz = 0;
      g.assignedSector = reloc.sector;
      g.attackPhase = GhostAttackPhase.NONE;
      continue;
    }

    const spec = GHOST_ARCHETYPES[g.archetype];
    const dirToPx = toPx / distToPlayer;
    const dirToPy = toPy / distToPlayer;
    const dirToPz = toPz / distToPlayer;

    // Desired tactical goal point based on distinct Archetype Behavior Policy
    let wishVx = 0;
    let wishVy = 0;
    let wishVz = 0;

    if (g.attackPhase === GhostAttackPhase.WINDUP) {
      // Hold hover & lock sightline during visible telegraph!
      g.attackTimer -= dt;
      wishVx = -dirToPx * 0.8;
      wishVy = Math.sin(g.hoverPhase * 3.0) * 0.6;
      wishVz = -dirToPz * 0.8;

      if (g.attackTimer <= 0) {
        g.attackPhase = GhostAttackPhase.ACTIVE;
        g.attackTimer = spec.attackActiveSec;
        g.dealtDamageThisAttack = false;
        g.chargeDirX = dirToPx;
        g.chargeDirY = dirToPy;
        g.chargeDirZ = dirToPz;

        if (g.archetype === GhostArchetypeId.BANSHEE) {
          const launchSpeed = 19.5;
          g.vx = dirToPx * launchSpeed;
          g.vy = dirToPy * launchSpeed;
          g.vz = dirToPz * launchSpeed;
        }

        // Archon fires a 2D Billboarding Spectral Skull/Plasma Orb!
        if (g.archetype === GhostArchetypeId.ARCHON) {
          const orbSpeed = 14.5;
          state.projectiles.push({
            id: state.nextEntityId++,
            x: g.x + dirToPx * 1.1,
            y: g.y + dirToPy * 1.1,
            z: g.z + dirToPz * 1.1,
            vx: dirToPx * orbSpeed,
            vy: dirToPy * orbSpeed,
            vz: dirToPz * orbSpeed,
            damage: spec.attackDamage,
            radius: 0.55,
            life: 4.2,
          });
        }
      }
    } else if (g.attackPhase === GhostAttackPhase.ACTIVE) {
      g.attackTimer -= dt;
      if (g.archetype === GhostArchetypeId.BANSHEE) {
        // High-speed ballistic screaming lunge!
        const lungeSpeed = 21.5;
        wishVx = g.chargeDirX * lungeSpeed;
        wishVy = g.chargeDirY * lungeSpeed;
        wishVz = g.chargeDirZ * lungeSpeed;
      } else if (g.archetype === GhostArchetypeId.ARCHON) {
        // Recoil hover after casting orb
        wishVx = -g.chargeDirX * 2.5;
        wishVy = 0.8;
        wishVz = -g.chargeDirZ * 2.5;
      } else {
        // Wraith / Phantom melee slash swoop
        const swoopSpeed = spec.flySpeed * 1.65;
        wishVx = dirToPx * swoopSpeed;
        wishVy = dirToPy * swoopSpeed;
        wishVz = dirToPz * swoopSpeed;
      }

      // Check melee strike contact during ACTIVE window
      if (
        g.archetype !== GhostArchetypeId.ARCHON &&
        !g.dealtDamageThisAttack &&
        distToPlayer <= spec.radius + 1.35
      ) {
        g.dealtDamageThisAttack = true;
        damagePlayer(state, spec.attackDamage, g.x, g.y, g.z, px, py, pz, events);
      }

      if (g.attackTimer <= 0) {
        g.attackPhase = GhostAttackPhase.RECOVERY;
        g.attackTimer = spec.recoverySec;
      }
    } else if (g.attackPhase === GhostAttackPhase.RECOVERY) {
      g.attackTimer -= dt;
      // Peel off laterally after striking so ghosts don't sit glued to player's face!
      const tangentX = -dirToPz * g.strafeSign;
      const tangentZ = dirToPx * g.strafeSign;
      wishVx = (-dirToPx * 0.55 + tangentX * 0.85) * spec.flySpeed * 0.75;
      wishVy = 1.2;
      wishVz = (-dirToPz * 0.55 + tangentZ * 0.85) * spec.flySpeed * 0.75;
      if (g.attackTimer <= 0) {
        g.attackPhase = GhostAttackPhase.NONE;
        g.attackCooldown = 0.55 + nextRandom(state) * 0.5;
      }
    } else {
      // =====================================================================
      // DISTINCT ARCHETYPE MOVEMENT & TACTICAL ENCIRCLEMENT POLICIES
      // =====================================================================
      const slotAngle = (g.assignedSector + 0.5) * sectorWidth;
      const bobOffset = Math.sin(g.hoverPhase) * 0.75;

      if (g.archetype === GhostArchetypeId.WRAITH) {
        // POLICY 1: 360-Degree Angular Slot Surrounder
        // First maneuvers onto its assigned compass sector ring (5.5m) to encircle player,
        // then closes straight in when aligned with its flank sector!
        const curAngle = Math.atan2(g.z - pz, g.x - px);
        const angleDiff = Math.atan2(
          Math.sin(slotAngle - curAngle),
          Math.cos(slotAngle - curAngle),
        );
        const ringRadius = Math.abs(angleDiff) > 0.55 && distToPlayer < 12 ? 5.2 : 1.75;
        const tx = px + Math.cos(slotAngle) * ringRadius;
        const ty = pEyeY + spec.hoverHeightOffset + bobOffset;
        const tz = pz + Math.sin(slotAngle) * ringRadius;

        const dx = tx - g.x;
        const dy = ty - g.y;
        const dz = tz - g.z;
        const d = Math.hypot(dx, dy, dz) || 1;
        wishVx = (dx / d) * spec.flySpeed;
        wishVy = (dy / d) * spec.flySpeed;
        wishVz = (dz / d) * spec.flySpeed;

        if (
          distToPlayer <= 3.1 &&
          g.attackCooldown <= 0 &&
          activeAttackTokens < SURVIVOR_CONFIG.MAX_CONCURRENT_ATTACK_TOKENS
        ) {
          g.attackPhase = GhostAttackPhase.WINDUP;
          g.attackTimer = spec.windupSec;
          activeAttackTokens++;
          events.telegraphTriggered = true;
        }
      } else if (g.archetype === GhostArchetypeId.PHANTOM) {
        // POLICY 2: Blind-Spot Spiral Flanker & Orbiter
        // Actively avoids player's front gaze cone and spirals toward player's rear/flank blind spot!
        const rearYaw = playerYaw + Math.PI + g.strafeSign * 1.15;
        const flankX = -Math.sin(rearYaw);
        const flankZ = -Math.cos(rearYaw);
        const orbitRadius = g.attackCooldown <= 0 ? 2.4 : 7.8;

        const tx = px + flankX * orbitRadius;
        const ty =
          pEyeY + spec.hoverHeightOffset + Math.sin(g.hoverPhase * 1.5) * 1.35;
        const tz = pz + flankZ * orbitRadius;

        const dx = tx - g.x;
        const dy = ty - g.y;
        const dz = tz - g.z;
        const d = Math.hypot(dx, dy, dz) || 1;

        // Blend radial flanking target with coherent tangential spiral velocity
        const tangX = dirToPz * g.strafeSign;
        const tangZ = -dirToPx * g.strafeSign;
        wishVx = ((dx / d) * 0.76 + tangX * 0.42) * spec.flySpeed;
        wishVy = (dy / d) * spec.flySpeed;
        wishVz = ((dz / d) * 0.76 + tangZ * 0.42) * spec.flySpeed;

        if (
          distToPlayer <= 3.5 &&
          g.attackCooldown <= 0 &&
          activeAttackTokens < SURVIVOR_CONFIG.MAX_CONCURRENT_ATTACK_TOKENS
        ) {
          g.attackPhase = GhostAttackPhase.WINDUP;
          g.attackTimer = spec.windupSec;
          activeAttackTokens++;
          events.telegraphTriggered = true;
        }
      } else if (g.archetype === GhostArchetypeId.BANSHEE) {
        // POLICY 3: Mid-Range Standoff Positioning -> Screaming Telegraph Lunge Charger
        const desiredDist = 9.5;
        const tx = px + Math.cos(slotAngle) * desiredDist;
        const ty = pEyeY + spec.hoverHeightOffset + bobOffset;
        const tz = pz + Math.sin(slotAngle) * desiredDist;

        const dx = tx - g.x;
        const dy = ty - g.y;
        const dz = tz - g.z;
        const d = Math.hypot(dx, dy, dz) || 1;
        wishVx = (dx / d) * spec.flySpeed;
        wishVy = (dy / d) * spec.flySpeed;
        wishVz = (dz / d) * spec.flySpeed;

        if (
          distToPlayer >= 5.0 &&
          distToPlayer <= 15.5 &&
          g.attackCooldown <= 0 &&
          activeAttackTokens < SURVIVOR_CONFIG.MAX_CONCURRENT_ATTACK_TOKENS
        ) {
          g.attackPhase = GhostAttackPhase.WINDUP;
          g.attackTimer = spec.windupSec;
          activeAttackTokens++;
          events.telegraphTriggered = true;
          events.telegraphIsBanshee = true;
        }
      } else {
        // POLICY 4 (ARCHON): Elevated Standoff Kiter & Ranged Orb Summoner
        // Retreats upward & backward if player rushes < 11m; orbits high above atrium chasms!
        const desiredDist = 15.5;
        const tx = px + Math.cos(slotAngle) * desiredDist;
        const ty = pEyeY + spec.hoverHeightOffset + bobOffset;
        const tz = pz + Math.sin(slotAngle) * desiredDist;

        if (distToPlayer < 10.5) {
          // Active kiting retreat!
          wishVx = (-dirToPx * 0.85 - dirToPz * g.strafeSign * 0.4) * spec.flySpeed * 1.15;
          wishVy = 2.4;
          wishVz = (-dirToPz * 0.85 + dirToPx * g.strafeSign * 0.4) * spec.flySpeed * 1.15;
        } else {
          const dx = tx - g.x;
          const dy = ty - g.y;
          const dz = tz - g.z;
          const d = Math.hypot(dx, dy, dz) || 1;
          wishVx = (dx / d) * spec.flySpeed;
          wishVy = (dy / d) * spec.flySpeed;
          wishVz = (dz / d) * spec.flySpeed;
        }

        if (
          distToPlayer <= 24.0 &&
          g.attackCooldown <= 0 &&
          activeAttackTokens < SURVIVOR_CONFIG.MAX_CONCURRENT_ATTACK_TOKENS
        ) {
          g.attackPhase = GhostAttackPhase.WINDUP;
          g.attackTimer = spec.windupSec;
          activeAttackTokens++;
          events.telegraphTriggered = true;
        }
      }

      // Smart Crosshair Evasion: if player is aiming right at this ghost, juke laterally!
      const ghostFromEyeX = -dirToPx;
      const ghostFromEyeY = -dirToPy;
      const ghostFromEyeZ = -dirToPz;
      const aimAlignment =
        ghostFromEyeX * aimX + ghostFromEyeY * aimY + ghostFromEyeZ * aimZ;
      if (aimAlignment > 0.94 && distToPlayer > 3.5 && distToPlayer < 28.0) {
        const jukeX = dirToPz * g.strafeSign;
        const jukeZ = -dirToPx * g.strafeSign;
        wishVx += jukeX * 5.2;
        wishVy += g.strafeSign * 2.1;
        wishVz += jukeZ * 5.2;
      }
    }

    // =========================================================================
    // 3D BOIDS SEPARATION FORCE (Strict Anti-Clumping in X, Y, Z)
    // =========================================================================
    let sepX = 0;
    let sepY = 0;
    let sepZ = 0;
    const sepR = SURVIVOR_CONFIG.SEPARATION_RADIUS;
    const sepRSq = sepR * sepR;

    for (let j = 0; j < state.ghosts.length; j++) {
      if (i === j) continue;
      const other = state.ghosts[j];
      if (other.dying) continue;
      let dx = g.x - other.x;
      let dy = g.y - other.y;
      let dz = g.z - other.z;
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq < sepRSq) {
        if (dSq < 1e-4) {
          // Deterministic tie-breaker push if ever initialized near each other
          const tieAngle = (g.id * 2.39996) % (Math.PI * 2);
          dx = Math.cos(tieAngle) * 0.2;
          dy = ((g.id % 3) - 1) * 0.15;
          dz = Math.sin(tieAngle) * 0.2;
        }
        const d = Math.hypot(dx, dy, dz) || 0.1;
        const weight = ((sepR - d) / sepR) * 14.5;
        sepX += (dx / d) * weight;
        // Slightly stronger vertical stratification so swarms fill 3D air nicely
        sepY += (dy / d) * weight * 0.85;
        sepZ += (dz / d) * weight;
      }
    }

    const targetVx = wishVx + sepX;
    const targetVy = wishVy + sepY;
    const targetVz = wishVz + sepZ;

    // Smooth exponential velocity damping (responsive yet weighty spectral glide)
    const accelRate = g.attackPhase === GhostAttackPhase.ACTIVE ? 16.0 : 6.8;
    const blend = 1 - Math.exp(-accelRate * dt);
    g.vx += (targetVx - g.vx) * blend;
    g.vy += (targetVy - g.vy) * blend;
    g.vz += (targetVz - g.vz) * blend;

    // =========================================================================
    // 3D VOXEL OBSTACLE FEELERS & SPECTRAL GLIDE NAVIGATION
    // =========================================================================
    const speed = Math.hypot(g.vx, g.vy, g.vz);
    if (speed > 0.25 && g.stuckTimer < 2.2) {
      const lookAhead = Math.min(2.2, spec.radius + speed * 0.22);
      const probeX = g.x + (g.vx / speed) * lookAhead;
      const probeY = g.y + (g.vy / speed) * lookAhead;
      const probeZ = g.z + (g.vz / speed) * lookAhead;

      if (!isAirSphereClear(probeX, probeY, probeZ, store)) {
        // Probe upward first (fly over bridge parapets / floor ledges!)
        if (isAirSphereClear(probeX, probeY + 2.4, probeZ, store)) {
          g.vy += 14.0 * dt;
        } else {
          // Probe left/right around monolith pillars!
          const sideX = -(g.vz / speed) * g.strafeSign;
          const sideZ = (g.vx / speed) * g.strafeSign;
          if (
            isAirSphereClear(
              g.x + sideX * 2.4,
              g.y + 0.5,
              g.z + sideZ * 2.4,
              store,
            )
          ) {
            g.vx += sideX * 16.0 * dt;
            g.vz += sideZ * 16.0 * dt;
          } else {
            g.vx -= sideX * 16.0 * dt;
            g.vz -= sideZ * 16.0 * dt;
          }
        }
      }
    }

    // Integrate axis-by-axis against solid concrete (unless temporarily spectral-phasing out of a sealed vault)
    const nextX = g.x + g.vx * dt;
    const nextY = g.y + g.vy * dt;
    const nextZ = g.z + g.vz * dt;

    const allowPhase = g.stuckTimer >= 2.2;
    let blockedAxes = 0;

    if (allowPhase || isAirSphereClear(nextX, g.y, g.z, store)) {
      g.x = nextX;
    } else {
      g.vx *= -0.25;
      blockedAxes++;
    }

    if (allowPhase || isAirSphereClear(g.x, nextY, g.z, store)) {
      g.y = nextY;
    } else {
      g.vy *= -0.25;
      blockedAxes++;
    }

    if (allowPhase || isAirSphereClear(g.x, g.y, nextZ, store)) {
      g.z = nextZ;
    } else {
      g.vz *= -0.25;
      blockedAxes++;
    }

    if (blockedAxes >= 2) {
      g.stuckTimer += dt;
    } else if (isAirSphereClear(g.x, g.y, g.z, store)) {
      g.stuckTimer = Math.max(0, g.stuckTimer - dt * 2.0);
    }

    // Contact aura graze check if player runs straight through a ghost body
    if (distToPlayer <= spec.radius + PLAYER_CONFIG.HALF_WIDTH + 0.25) {
      damagePlayer(
        state,
        Math.max(6, Math.round(spec.attackDamage * 0.65)),
        g.x,
        g.y,
        g.z,
        px,
        py,
        pz,
        events,
      );
      // Push ghost back after body contact so it doesn't sit inside the camera!
      g.vx -= dirToPx * 8.0;
      g.vy += 2.0;
      g.vz -= dirToPz * 8.0;
    }
  }

  // 7. Hard Minimum Pairwise Position Projection (Guarantees 0% Point Clumping!)
  const minCenterDist = SURVIVOR_CONFIG.HARD_SEPARATION_RADIUS;
  const minCenterDistSq = minCenterDist * minCenterDist;
  for (let i = 0; i < state.ghosts.length; i++) {
    const a = state.ghosts[i];
    if (a.dying) continue;
    for (let j = i + 1; j < state.ghosts.length; j++) {
      const b = state.ghosts[j];
      if (b.dying) continue;
      let dx = a.x - b.x;
      let dy = a.y - b.y;
      let dz = a.z - b.z;
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq < minCenterDistSq) {
        if (dSq < 1e-6) {
          dx = 0.15;
          dy = 0.08;
          dz = -0.12;
        }
        const d = Math.hypot(dx, dy, dz) || 0.1;
        const overlap = (minCenterDist - d) * 0.5;
        const nx = dx / d;
        const ny = dy / d;
        const nz = dz / d;
        if (isAirSphereClear(a.x + nx * overlap, a.y + ny * overlap, a.z + nz * overlap, store)) {
          a.x += nx * overlap;
          a.y += ny * overlap;
          a.z += nz * overlap;
        }
        if (isAirSphereClear(b.x - nx * overlap, b.y - ny * overlap, b.z - nz * overlap, store)) {
          b.x -= nx * overlap;
          b.y -= ny * overlap;
          b.z -= nz * overlap;
        }
      }
    }
  }

  // 8. Step Archon Spectral Projectiles
  for (let p = state.projectiles.length - 1; p >= 0; p--) {
    const orb = state.projectiles[p];
    orb.life -= dt;
    if (orb.life <= 0) {
      state.projectiles.splice(p, 1);
      continue;
    }

    // Subtle spectral homing curve toward player chest
    const toOx = pEyeX - orb.x;
    const toOy = py + 1.15 - orb.y;
    const toOz = pEyeZ - orb.z;
    const oDist = Math.hypot(toOx, toOy, toOz) || 1;
    const speed = Math.hypot(orb.vx, orb.vy, orb.vz) || 14.0;
    orb.vx += ((toOx / oDist) * speed - orb.vx) * 1.4 * dt;
    orb.vy += ((toOy / oDist) * speed - orb.vy) * 1.4 * dt;
    orb.vz += ((toOz / oDist) * speed - orb.vz) * 1.4 * dt;

    orb.x += orb.vx * dt;
    orb.y += orb.vy * dt;
    orb.z += orb.vz * dt;

    if (!isAirSphereClear(orb.x, orb.y, orb.z, store)) {
      state.projectiles.splice(p, 1);
      continue;
    }

    if (oDist <= orb.radius + PLAYER_CONFIG.HALF_WIDTH + 0.4) {
      damagePlayer(state, orb.damage, orb.x, orb.y, orb.z, px, py, pz, events);
      state.projectiles.splice(p, 1);
    }
  }

  // 9. Step Magnetized Soul Shards (Vampire Survivors XP & HP Recovery Gems)
  const pChestY = py + 1.1;
  for (let s = state.soulShards.length - 1; s >= 0; s--) {
    const shard = state.soulShards[s];
    shard.age += dt;
    if (shard.age > 35.0) {
      state.soulShards.splice(s, 1);
      continue;
    }

    const dx = px - shard.x;
    const dy = pChestY - shard.y;
    const dz = pz - shard.z;
    const dist = Math.hypot(dx, dy, dz) || 0.001;

    if (dist <= SURVIVOR_CONFIG.SOUL_MAGNET_RADIUS) {
      shard.magnetized = true;
    }

    if (shard.magnetized) {
      const pullSpeed = 22.5;
      shard.vx = (dx / dist) * pullSpeed;
      shard.vy = (dy / dist) * pullSpeed;
      shard.vz = (dz / dist) * pullSpeed;
      shard.x += shard.vx * dt;
      shard.y += shard.vy * dt;
      shard.z += shard.vz * dt;
    } else {
      // Settle smoothly in air with gentle hover bob
      shard.vx *= Math.exp(-4 * dt);
      shard.vy *= Math.exp(-4 * dt);
      shard.vz *= Math.exp(-4 * dt);
      shard.x += shard.vx * dt;
      shard.y += (shard.vy + Math.sin(shard.age * 3.5) * 0.45) * dt;
      shard.z += shard.vz * dt;
    }

    if (dist <= SURVIVOR_CONFIG.SOUL_PICKUP_RADIUS) {
      events.soulsCollected++;
      state.playerHp = Math.min(state.playerMaxHp, state.playerHp + shard.healAmount);
      if (state.playerGhostHp < state.playerHp) {
        state.playerGhostHp = state.playerHp;
      }
      state.xp += shard.xpValue;

      while (state.xp >= state.xpToNextLevel) {
        state.xp -= state.xpToNextLevel;
        state.survivorLevel++;
        state.xpToNextLevel = Math.round(state.xpToNextLevel * 1.32);
        state.playerMaxHp += 10;
        state.playerHp = Math.min(state.playerMaxHp, state.playerHp + 25);
        state.playerGhostHp = state.playerHp;
        // Level-up triggers instant 360 Resonance Ward Reset!
        state.autoWardTimer = 0.01;
        events.leveledUp = true;
      }

      state.soulShards.splice(s, 1);
    }
  }

  return events;
}
