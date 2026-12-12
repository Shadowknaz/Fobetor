import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CutterModeId,
  GhostArchetypeId,
  PLAYER_CONFIG,
  SURVIVOR_CONFIG,
} from '../core/config';
import {MegastructureStore} from '../core/ssot';
import {
  applyCutterShotToGhosts,
  computeDoomBillboardYaw,
  createInitialSurvivorState,
  GhostAttackPhase,
  pickArchetypeForWave,
  rayHitsGhostBeforeWall,
  rebalanceEncirclementSectors,
  seedOpeningEncounter,
  spawnGhost,
  stepSurvivorSimulation,
} from './ghosts';
import {worldToVoxel} from '../core/ssot';
import {isVoxelSolid} from '../world/generator';

test('Opening vanguard seeds 3 distinct flying ghost species in open chasm air without clumping', () => {
  const store = new MegastructureStore();
  const state = createInitialSurvivorState(101);
  const [px, py, pz] = PLAYER_CONFIG.SPAWN_POS;
  seedOpeningEncounter(state, px, py, pz, store);

  assert.equal(state.ghosts.length, 3);
  const species = new Set(state.ghosts.map((g) => g.archetype));
  assert.equal(species.size, 3);
  for (const g of state.ghosts) {
    assert.equal(
      isVoxelSolid(worldToVoxel(g.x), worldToVoxel(g.y), worldToVoxel(g.z), store),
      false,
      `Vanguard ghost ${g.archetype} must spawn in open air`,
    );
  }
});

test('DOOM 2D sprite billboard yaw rotates cleanly toward player across all quadrants', () => {
  const camX = 10;
  const camZ = -20;

  // Sprite directly north (-Z) of camera -> faces +Z (0 rad)
  assert.ok(Math.abs(computeDoomBillboardYaw(10, -30, camX, camZ) - 0) < 1e-6);

  // Sprite directly south (+Z) of camera -> faces -Z (PI rad)
  assert.ok(Math.abs(Math.abs(computeDoomBillboardYaw(10, -10, camX, camZ)) - Math.PI) < 1e-6);

  // Sprite west (-X) of camera -> faces +X (+PI/2 rad)
  assert.ok(Math.abs(computeDoomBillboardYaw(0, -20, camX, camZ) - Math.PI / 2) < 1e-6);

  // Sprite east (+X) of camera -> faces -X (-PI/2 rad)
  assert.ok(Math.abs(computeDoomBillboardYaw(20, -20, camX, camZ) + Math.PI / 2) < 1e-6);
});

test('Vampire Survivors wave spawner escalates waves, unlocks all 4 flying ghost types, and relocates distant ghosts', () => {
  const store = new MegastructureStore();
  const state = createInitialSurvivorState(12345);
  const [px, py, pz] = PLAYER_CONFIG.SPAWN_POS;

  // Step 3 seconds -> initial perimeter ghosts spawn in open air around player
  for (let i = 0; i < 75; i++) {
    stepSurvivorSimulation(state, px, py, pz, 0, 0, 0.04, store);
  }
  assert.ok(state.ghosts.length >= 2, 'Expected flying ghosts to spawn around player perimeter');

  // Verify all spawned ghosts are within perimeter ring range
  for (const g of state.ghosts) {
    const horizDist = Math.hypot(g.x - px, g.z - pz);
    assert.ok(horizDist > 4 && horizDist < 40, `Ghost horizontal distance ${horizDist} should be in arena ring`);
  }

  // Advance survival clock past Wave 3 threshold -> wave escalates and spawns pack surge
  state.survivalTimeSec = SURVIVOR_CONFIG.WAVE_DURATION_SEC * 2 + 0.1;
  stepSurvivorSimulation(state, px, py, pz, 0, 0, 0.04, store);
  assert.equal(state.wave, 3);

  // Verify Wave 3 archetype picker produces all 4 distinct flying ghost species
  const seenArchetypes = new Set<GhostArchetypeId>();
  for (let i = 0; i < 120; i++) {
    seenArchetypes.add(pickArchetypeForWave(state, 3));
  }
  assert.equal(seenArchetypes.size, 4, 'All 4 flying ghost archetypes should appear by Wave 3');

  // Verify far-distance Vampire Survivors relocation when player grapples far away
  const farGhost = state.ghosts[0];
  farGhost.x = px + 140;
  farGhost.z = pz + 140;
  stepSurvivorSimulation(state, px, py, pz, 0, 0, 0.04, store);
  const relocatedDist = Math.hypot(farGhost.x - px, farGhost.z - pz);
  assert.ok(
    relocatedDist <= SURVIVOR_CONFIG.SPAWN_RADIUS_MAX + 1.0,
    `Expected distant ghost to relocate onto perimeter ring, got ${relocatedDist}`,
  );
});

test('Smart encirclement & 3D anti-clumping prevent ghosts from stacking into a single point', () => {
  const store = new MegastructureStore();
  const state = createInitialSurvivorState(998877);
  state.spawnTimer = 999; // freeze natural spawns to test exact swarm
  const [px, py, pz] = PLAYER_CONFIG.SPAWN_POS;

  // Spawn 10 Wraiths stacked at almost the exact same airborne point in front of player!
  for (let i = 0; i < 10; i++) {
    spawnGhost(state, px, py, pz, GhostArchetypeId.WRAITH, store, [
      px + 0.05 * (i % 2),
      py + 5.5,
      pz - 9.0,
    ]);
  }

  rebalanceEncirclementSectors(state, px, pz);
  const assignedSectors = new Set(state.ghosts.map((g) => g.assignedSector));
  assert.ok(
    assignedSectors.size >= 8,
    `Expected encirclement rebalance to distribute 10 ghosts across >= 8 compass sectors, got ${assignedSectors.size}`,
  );

  // Step simulation for 2.2 seconds in open air above viaduct so Boids + hard separation + sector encirclement act
  for (let step = 0; step < 55; step++) {
    stepSurvivorSimulation(state, px, py, pz, 0, 0, 0.04, store);
  }

  // Verify strict anti-clumping: NO pair of living ghosts collapses into the same point
  let minPairDist = Infinity;
  const occupiedQuadrants = new Set<number>();
  for (let i = 0; i < state.ghosts.length; i++) {
    const a = state.ghosts[i];
    const ang = Math.atan2(a.z - pz, a.x - px);
    const quad = Math.floor(((ang + Math.PI) / (Math.PI * 2)) * 4) % 4;
    occupiedQuadrants.add(quad);

    for (let j = i + 1; j < state.ghosts.length; j++) {
      const b = state.ghosts[j];
      const d = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
      if (d < minPairDist) minPairDist = d;
    }
  }

  assert.ok(
    minPairDist >= SURVIVOR_CONFIG.HARD_SEPARATION_RADIUS - 0.15,
    `Ghosts clumped too tightly! Minimum pairwise 3D distance was ${minPairDist.toFixed(3)}m`,
  );
  assert.ok(
    occupiedQuadrants.size >= 2,
    `Expected ghosts to fan out across multiple compass quadrants around player, got ${occupiedQuadrants.size}`,
  );
});

test('Distinct flying ghost AI behaviors: Archon kites & casts orbs, Banshee telegraphs & lunges, Phantom flanks blind spot', () => {
  const store = new MegastructureStore();
  const state = createInitialSurvivorState(424242);
  state.spawnTimer = 999;
  state.autoWardTimer = 999;
  const [px, py, pz] = PLAYER_CONFIG.SPAWN_POS;

  // 1. ARCHON placed close (6m) in open air should kite AWAY from player and fire a spectral orb after windup
  const archon = spawnGhost(state, px, py, pz, GhostArchetypeId.ARCHON, store, [
    px,
    py + 5.5,
    pz - 6.0,
  ]);
  archon.attackCooldown = 99; // test pure kiting movement first
  const initialArchonDist = Math.hypot(archon.x - px, archon.z - pz);
  for (let s = 0; s < 15; s++) {
    stepSurvivorSimulation(state, px, py, pz, 0, 0, 0.04, store);
  }
  const kitedArchonDist = Math.hypot(archon.x - px, archon.z - pz);
  assert.ok(
    kitedArchonDist > initialArchonDist + 0.8,
    `Expected Void Archon to kite away when player is close (${initialArchonDist} -> ${kitedArchonDist})`,
  );

  // Enable Archon attack -> enters WINDUP then spawns a spectral orb projectile
  archon.attackCooldown = 0;
  for (let s = 0; s < 25; s++) {
    stepSurvivorSimulation(state, px, py, pz, 0, 0, 0.04, store);
  }
  assert.ok(state.projectiles.length >= 1, 'Expected Void Archon to fire a 2D spectral orb projectile');

  // 2. BANSHEE at mid-range enters WINDUP telegraph and then executes high-speed ballistic lunge
  state.ghosts = [];
  state.projectiles = [];
  const banshee = spawnGhost(state, px, py, pz, GhostArchetypeId.BANSHEE, store, [
    px,
    py + 4.5,
    pz - 10.0,
  ]);
  banshee.attackCooldown = 0;
  const ev1 = stepSurvivorSimulation(state, px, py, pz, 0, 0, 0.04, store);
  assert.equal(banshee.attackPhase, GhostAttackPhase.WINDUP);
  assert.equal(ev1.telegraphIsBanshee, true);

  // Step past Banshee windup (0.58s) into ACTIVE lunge
  for (let s = 0; s < 16; s++) {
    stepSurvivorSimulation(state, px, py, pz, 0, 0, 0.04, store);
  }
  assert.equal(banshee.attackPhase, GhostAttackPhase.ACTIVE);
  const bansheeSpeed = Math.hypot(banshee.vx, banshee.vy, banshee.vz);
  assert.ok(bansheeSpeed > 12.0, `Expected Banshee lunge speed > 12 m/s, got ${bansheeSpeed}`);

  // 3. PHANTOM placed directly in player's front gaze cone steers laterally/rearward toward blind spot
  state.ghosts = [];
  const phantom = spawnGhost(state, px, py, pz, GhostArchetypeId.PHANTOM, store, [
    px,
    py + 4.5,
    pz - 9.0, // directly in front when playerYaw = 0 (looking -Z)
  ]);
  phantom.attackCooldown = 5.0;
  for (let s = 0; s < 20; s++) {
    stepSurvivorSimulation(state, px, py, pz, 0, 0, 0.04, store);
  }
  assert.ok(
    Math.abs(phantom.x - px) > 1.8,
    `Expected Flank Phantom to peel off player's front sightline laterally, dx=${Math.abs(phantom.x - px)}`,
  );
});

test('Cutter weapon modes, ray intercept, Soul Shard healing/level-up, player HP invulnerability & Game Over flow', () => {
  const store = new MegastructureStore();
  const state = createInitialSurvivorState(777);
  state.spawnTimer = 999;
  state.autoWardTimer = 999;
  const [px, py, pz] = PLAYER_CONFIG.SPAWN_POS;
  const eyeY = py + PLAYER_CONFIG.EYE_HEIGHT;

  // Spawn two Wraiths aligned along -Z beam axis
  const g1 = spawnGhost(state, px, py, pz, GhostArchetypeId.WRAITH, store, [px, eyeY, pz - 8]);
  const g2 = spawnGhost(state, px, py, pz, GhostArchetypeId.WRAITH, store, [px, eyeY, pz - 15]);

  // Precision ray intercept detects g1 at ~8m before a wall at 30m
  const intercept = rayHitsGhostBeforeWall(state, px, eyeY, pz, 0, 0, -1, 30, 1.15);
  assert.ok(intercept !== null && Math.abs(intercept - 8) < 0.5);

  // Gravitational Lance pierces BOTH aligned ghosts in one shot and kills 60 HP Wraiths (95 dmg)
  const lanceRes = applyCutterShotToGhosts(
    state,
    px,
    eyeY,
    pz,
    0,
    0,
    -1,
    60,
    CutterModeId.LANCE,
  );
  assert.equal(lanceRes.hitCount, 2);
  assert.equal(lanceRes.killCount, 2);
  assert.equal(g1.dying, true);
  assert.equal(g2.dying, true);
  assert.equal(state.ghostsBanished, 2);
  assert.equal(state.soulShards.length, 2, 'Killed ghosts must drop magnetized Soul Shards');

  // Slab Breach AoE hits nearby cluster even when fired between two ghosts
  const clusterA = spawnGhost(state, px, py, pz, GhostArchetypeId.PHANTOM, store, [
    px - 2.2,
    eyeY + 2,
    pz - 10,
  ]);
  const clusterB = spawnGhost(state, px, py, pz, GhostArchetypeId.PHANTOM, store, [
    px + 2.2,
    eyeY + 2,
    pz - 10,
  ]);
  const breachRes = applyCutterShotToGhosts(
    state,
    px,
    eyeY + 2,
    pz,
    0,
    0,
    -1,
    10, // beam impacts at (px, eyeY+2, pz-10), splashing 5.2m radius!
    CutterModeId.BREACH,
  );
  assert.equal(breachRes.hitCount, 2);
  assert.ok(clusterA.hp < clusterA.maxHp && clusterB.hp < clusterB.maxHp);

  // Damage player via contact/orb, verify HP drop, invulnerability window, Soul Shard heal, and Game Over
  state.ghosts = [];
  state.soulShards = [];
  const meleeGhost = spawnGhost(state, px, py, pz, GhostArchetypeId.BANSHEE, store, [
    px,
    eyeY,
    pz - 0.5, // overlapping player contact aura
  ]);
  const hurtEv = stepSurvivorSimulation(state, px, py, pz, 0, 0, 0.04, store);
  assert.equal(hurtEv.playerDamaged, true);
  assert.ok(state.playerHp < 100);
  const hpAfterFirstHit = state.playerHp;

  // Immediate next frame while hurtInvulnTimer > 0 must NOT deal duplicate damage
  const invulnEv = stepSurvivorSimulation(state, px, py, pz, 0, 0, 0.04, store);
  assert.equal(invulnEv.playerDamaged, false);
  assert.equal(state.playerHp, hpAfterFirstHit);

  // Move ghost away, drop a high-XP Soul Shard right next to player -> heals HP and levels up Survivor!
  meleeGhost.z = pz - 25;
  state.soulShards.push({
    id: 999,
    x: px + 0.3,
    y: py + 1.0,
    z: pz,
    vx: 0,
    vy: 0,
    vz: 0,
    xpValue: SURVIVOR_CONFIG.BASE_XP_TO_LEVEL + 5,
    healAmount: 7,
    age: 0,
    magnetized: true,
  });
  const pickupEv = stepSurvivorSimulation(state, px, py, pz, 0, 0, 0.04, store);
  assert.equal(pickupEv.soulsCollected, 1);
  assert.equal(pickupEv.leveledUp, true);
  assert.equal(state.survivorLevel, 2);
  assert.ok(state.playerHp > hpAfterFirstHit);

  // Lethal hit reduces playerHp to 0 -> sets isDefeated -> triggers Game Over after brief 0.45s dramatic beat
  state.hurtInvulnTimer = 0;
  state.playerHp = 5;
  meleeGhost.x = px;
  meleeGhost.y = eyeY;
  meleeGhost.z = pz - 0.4;
  stepSurvivorSimulation(state, px, py, pz, 0, 0, 0.04, store);
  assert.equal(state.playerHp, 0);
  assert.equal(state.isDefeated, true);

  let gameOverTriggered = false;
  for (let s = 0; s < 15; s++) {
    const ev = stepSurvivorSimulation(state, px, py, pz, 0, 0, 0.04, store);
    if (ev.triggerGameOver) gameOverTriggered = true;
  }
  assert.equal(gameOverTriggered, true);
});

test('Counter-interrupt critical hits reward sniping telegraphing ghosts with 1.35x damage, flinch & trailing HP bar', async () => {
  const {
    createInitialWeaponKinematics,
    stepWeaponKinematics,
    triggerWeaponFireImpulse,
  } = await import('../physics/weaponKinematics');

  const store = new MegastructureStore();
  const state = createInitialSurvivorState(8080);
  state.spawnTimer = 999;
  state.autoWardTimer = 999;
  const [px, py, pz] = PLAYER_CONFIG.SPAWN_POS;
  const eyeY = py + PLAYER_CONFIG.EYE_HEIGHT;

  // Spawn Void Archon (155 HP) in WINDUP telegraph phase directly ahead
  const archon = spawnGhost(state, px, py, pz, GhostArchetypeId.ARCHON, store, [
    px,
    eyeY,
    pz - 12,
  ]);
  archon.attackPhase = GhostAttackPhase.WINDUP;
  archon.attackTimer = 0.5;

  // Fire Precision shot (36 base dmg -> 49 counter-crit dmg!)
  const critRes = applyCutterShotToGhosts(
    state,
    px,
    eyeY,
    pz,
    0,
    0,
    -1,
    40,
    CutterModeId.PRECISION,
  );
  assert.equal(critRes.hitCount, 1);
  assert.equal(critRes.critCount, 1, 'Sniping WINDUP ghost must register counter-interrupt crit');
  assert.equal(archon.attackPhase, GhostAttackPhase.RECOVERY, 'Counter-crit must interrupt WINDUP');
  assert.equal(archon.hp, archon.maxHp - Math.round(36 * 1.35));
  assert.equal(state.hitMarkerKind, 'crit');
  assert.ok(archon.hitRecoilPunch > 0.5, 'Hit ghost must receive squash-and-stretch flinch punch');
  assert.ok(archon.ghostHp > archon.hp, 'Trailing enemy HP bar must hold pre-hit HP briefly');

  // Step simulation -> trailing ghostHp drains toward actual hp and flinch settles
  for (let i = 0; i < 25; i++) {
    stepSurvivorSimulation(state, px, py, pz, 0, 0, 0.04, store);
  }
  assert.equal(archon.ghostHp, archon.hp, 'Trailing enemy damage chunk must converge cleanly to live HP');
  assert.equal(archon.hitRecoilPunch, 0);

  // Verify 2nd-order spring weapon kinematics & mode-reactive mechanical articulation
  const kin = createInitialWeaponKinematics();
  triggerWeaponFireImpulse(kin, CutterModeId.BREACH, 1);
  assert.ok(kin.breechSlideZ > 0.05, 'Breach discharge must slam breech bolt carrier rearward');
  assert.ok(kin.railDynamicSpread > 0, 'Lorentz discharge must push twin accelerator rails apart');
  assert.ok(kin.muzzleFlashTimer > 0, 'Muzzle blast crown timer must activate');
  assert.ok(kin.cameraFovPunch > 2.0, 'Breach shot must impart recoverable FOV punch');

  // Step 0.6s in BREACH (wide rail jaws) then LANCE (extended rail configuration)
  for (let i = 0; i < 20; i++) {
    stepWeaponKinematics(kin, {
      dt: 0.03,
      mode: CutterModeId.BREACH,
      cooldownRemaining: Math.max(0, 0.24 - i * 0.03),
      cooldownTotal: 0.24,
      lookYawDelta: 0,
      lookPitchDelta: 0,
      moveRight: 0,
      moveForward: 0,
      playerVy: 0,
      grounded: true,
      grappleActive: false,
    });
  }
  assert.ok(kin.modeRailSpread > 0.012, 'Breach mode must spread twin accelerator rails into wide jaw stance');
  assert.ok(Math.abs(kin.offsetZ) < 0.01, '2nd-order spring recoil must settle cleanly back to neutral');
  assert.equal(kin.chargeRatio, 1, 'Capacitor charge ratio must return to 1.0 after cooldown');

  for (let i = 0; i < 15; i++) {
    stepWeaponKinematics(kin, {
      dt: 0.03,
      mode: CutterModeId.LANCE,
      cooldownRemaining: 0,
      cooldownTotal: 0.36,
      lookYawDelta: 0,
      lookPitchDelta: 0,
      moveRight: 0,
      moveForward: 0,
      playerVy: 0,
      grounded: true,
      grappleActive: false,
    });
  }
  assert.ok(kin.modeRailExtend < -0.035, 'Lance mode must extend twin accelerator rails forward');
});

