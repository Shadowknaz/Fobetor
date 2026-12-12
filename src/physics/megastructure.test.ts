import assert from 'node:assert/strict';
import test from 'node:test';
import {CutterModeId, PLAYER_CONFIG, VoxelType} from '../core/config';
import {MegastructureStore, positiveMod, voxelToChunk, worldToVoxel} from '../core/ssot';
import {getVoxelAt, isVoxelSolid} from '../world/generator';
import {buildChunkMeshData} from '../world/mesher';
import {
  collidesWithWorldAABB,
  createInitialPlayerState,
  fireGrappleHook,
  getPlayerEyePosition,
  stepPlayerKinematics,
} from './kinematics';
import {MouseLookController} from './mouseLook';
import {executeVoxelCut, raycastVoxels} from './voxelOps';

test('SSOT coordinate helpers handle negative infinite strata accurately', () => {
  assert.equal(worldToVoxel(0.1), 0);
  assert.equal(worldToVoxel(-0.1), -1);
  assert.equal(worldToVoxel(-4.0), -2);
  assert.equal(voxelToChunk(0), 0);
  assert.equal(voxelToChunk(-1), -1);
  assert.equal(voxelToChunk(-16), -1);
  assert.equal(voxelToChunk(-17), -2);
  assert.equal(positiveMod(-1, 16), 15);
});

test('Spawn sanctuary places explorer on open viaduct facing clear megastructure chasm', () => {
  const store = new MegastructureStore();
  const [sx, sy, sz] = PLAYER_CONFIG.SPAWN_POS;

  // Player AABB at spawn must be completely unobstructed
  assert.equal(collidesWithWorldAABB(sx, sy, sz, store), false);

  // Directly beneath feet (vy = -1 and vy = -2) must be reinforced floor slab
  assert.equal(getVoxelAt(0, -1, 3, store), VoxelType.FLOOR_SLAB);
  assert.equal(getVoxelAt(0, -2, 3, store), VoxelType.FLOOR_SLAB);

  // Looking forward (-Z) across the atrium chasm hits the distant megastructure, not an immediate wall
  const forwardHit = raycastVoxels(sx, sy + PLAYER_CONFIG.EYE_HEIGHT, sz, 0, 0, -1, 80, store);
  assert.equal(
    !forwardHit.hit || forwardHit.distance > 18,
    true,
    'Spawn forward line of sight must be open (>18m)',
  );
});

test('Infinite procedural generator produces valid architecture vertically and horizontally', () => {
  const store = new MegastructureStore();
  let highSolid = 0;
  let deepSolid = 0;
  for (let x = 60; x < 92; x++) {
    for (let y = 120; y < 136; y++) {
      if (isVoxelSolid(x, y, -80, store)) highSolid++;
    }
    for (let y = -136; y < -120; y++) {
      if (isVoxelSolid(-x, y, 110, store)) deepSolid++;
    }
  }
  assert.equal(highSolid > 0, true, 'Upper infinite strata should contain solid concrete geometry');
  assert.equal(deepSolid > 0, true, 'Lower infinite abyssal strata should contain solid concrete geometry');
});

test('Voxel Cutter breaches reinforced floor slab and allows dropping to lower level', () => {
  const store = new MegastructureStore();
  const player = createInitialPlayerState();

  // Settle player onto viaduct floor
  stepPlayerKinematics(
    player,
    {moveForward: 0, moveRight: 0, sprint: false, jumpJustPressed: false, jumpHeld: false},
    0.05,
    store,
  );
  assert.equal(player.grounded, true);

  // Aim straight down at the 2-voxel thick viaduct floor slab and execute Slab Breach cut
  const [ex, ey, ez] = getPlayerEyePosition(player);
  const cutRes = executeVoxelCut(ex, ey, ez, 0, -1, 0, CutterModeId.BREACH, store);

  assert.equal(cutRes.hit, true);
  assert.equal(cutRes.carvedCount >= 4, true);
  assert.equal(store.getSnapshot().carvedVoxels, cutRes.carvedCount);
  assert.equal(isVoxelSolid(0, -1, 3, store), false, 'Top floor slab voxel must be carved open');
  assert.equal(isVoxelSolid(0, -2, 3, store), false, 'Lower floor slab voxel must be breached through');

  // Dirty chunks must be queued for immediate mesh rebuild
  const dirty = store.consumeDirtyChunks();
  assert.equal(dirty.length > 0, true);

  // Stepping physics must now drop the player cleanly through the breached floor slab (y < -1.0m)
  for (let i = 0; i < 20; i++) {
    stepPlayerKinematics(
      player,
      {moveForward: 0, moveRight: 0, sprint: false, jumpJustPressed: false, jumpHeld: false},
      0.04,
      store,
    );
  }
  assert.equal(player.y < -1.5, true, `Expected player to drop through breached floor, got y=${player.y}`);
});

test('Kinetic Grappling Hook latches onto elevated chasm platform and pulls player upward', () => {
  const store = new MegastructureStore();
  const player = createInitialPlayerState();

  // Aim up toward the elevated suspended grapple platform at (vx=0, vy=5 -> y~10..12m, vz=-14 -> z~-28m)
  const [ex, ey, ez] = getPlayerEyePosition(player);
  const targetY = 11.0;
  const targetZ = -27.5;
  const dy = targetY - ey;
  const dz = targetZ - ez;
  player.yaw = 0;
  player.pitch = Math.atan2(dy, Math.abs(dz));

  const latched = fireGrappleHook(player, store);
  assert.equal(latched, true, 'Grapple hook should latch onto distant elevated platform');
  assert.equal(player.grappleActive, true);

  const startY = player.y;
  const startZ = player.z;
  for (let i = 0; i < 18; i++) {
    stepPlayerKinematics(
      player,
      {moveForward: 1, moveRight: 0, sprint: false, jumpJustPressed: false, jumpHeld: false},
      0.04,
      store,
    );
  }

  assert.equal(player.y > startY + 2.5, true, 'Grapple should lift player significantly upward');
  assert.equal(player.z < startZ - 4.0, true, 'Grapple should propel player across the chasm');
});

test('Voxel Mesher builds culled-face chunk buffers with baked Ambient Occlusion', () => {
  const store = new MegastructureStore();
  const buffers = buildChunkMeshData(0, -1, 0, store);
  assert.notEqual(buffers, null);
  assert.equal(buffers!.vertexCount > 0, true);
  assert.equal(buffers!.positions.length, buffers!.vertexCount * 3);
  assert.equal(buffers!.colors.length, buffers!.vertexCount * 3);
});

test('MouseLookController rejects post-lock cursor warp and Chromium re-centering spikes', () => {
  const look = new MouseLookController(0, 0);
  look.applySettings({sensitivity: 1.0, smoothing: false});
  look.notifyPointerLockChange(true, 1000);

  // 1. Immediate synthetic OS warp right after lock engagement (e.g. +410px, -230px) must be discarded
  const warpAccepted = look.ingestLockedDelta(410, -230, 1012, 1440, 900);
  assert.equal(warpAccepted, false, 'Initial post-lock OS warp jump must be rejected');
  assert.equal(look.yaw, 0);
  assert.equal(look.pitch, 0);

  // 2. Normal steady horizontal panning to the right (+6px per 8ms packet)
  let t = 1060;
  for (let i = 0; i < 5; i++) {
    t += 8;
    assert.equal(look.ingestLockedDelta(6, 0, t, 1440, 900), true);
  }
  const yawAfterSteadyPan = look.yaw;
  assert.equal(yawAfterSteadyPan < -0.05, true, 'Steady rightward motion should decrease yaw smoothly');

  // 3. Corrupted Chromium opposite-sign cursor-wrap spike (-340px in 1 packet) must be rejected
  assert.equal(look.ingestLockedDelta(-340, 120, t + 4, 1440, 900), false);
  assert.equal(look.yaw, yawAfterSteadyPan, 'Camera yaw must not twitch on corrupted warp spike');

  // 4. Genuine fast human flick (including sudden 145px frame jump in same direction) passes 100% unthrottled
  const yawBeforeFlick = look.yaw;
  t += 16;
  assert.equal(look.ingestLockedDelta(145, 0, t, 1440, 900), true);
  assert.equal(
    Math.abs(look.yaw - (yawBeforeFlick - 145 * 0.002)) < 1e-9,
    true,
    'Fast same-direction human flick must rotate exact 1:1 angle with zero negative acceleration',
  );
});

test('MouseLookController enforces unlocked drag deadzone, cancels drag on lock, and smooths frames', () => {
  const look = new MouseLookController(0, 0);
  look.applySettings({sensitivity: 1.0, smoothing: true});

  // Stationary click micro-tremor (1.5px < 2.5px deadzone) must never twitch aim
  look.beginDrag(500, 400);
  assert.equal(look.ingestDragPoint(501, 401), false);
  look.step(0.016);
  assert.equal(look.yaw, 0);

  // Dragging past deadzone pans smoothly across frame steps
  look.ingestDragPoint(504, 400); // crosses deadzone
  assert.equal(look.ingestDragPoint(544, 400), true);

  const step1 = look.step(0.016);
  const step2 = look.step(0.016);
  const step3 = look.step(0.05);
  assert.equal(step1.yaw < 0, true);
  assert.equal(step2.yaw < step1.yaw, true, 'Exponential smoothing converges monotonically without overshoot');
  assert.equal(Math.abs(step3.yaw - step2.yaw) < Math.abs(step1.yaw), true);

  // Engaging PointerLock immediately terminates unlocked drag state so deltas never double-apply
  const lockedYaw = look.step(0.2).yaw;
  look.notifyPointerLockChange(true, 2000);
  assert.equal(look.ingestDragPoint(700, 400), false);
  assert.equal(look.yaw, lockedYaw);
});

