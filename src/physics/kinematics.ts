import {GRAPPLE_CONFIG, PLAYER_CONFIG, WORLD_CONFIG} from '../core/config';
import {MegastructureStore, megastructureStore, worldToVoxel} from '../core/ssot';
import {isVoxelSolid} from '../world/generator';
import {raycastVoxels} from './voxelOps';

export interface PlayerKinematicsState {
  x: number;
  y: number; // Feet Y position in world meters
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number; // Radians around Y (0 = facing -Z)
  pitch: number; // Radians around X
  grounded: boolean;
  coyoteTimer: number;
  jumpBufferTimer: number;
  walkDistance: number;
  grappleActive: boolean;
  grappleAnchor: [number, number, number];
  grappleNormal: [number, number, number];
  grappleCooldown: number;
  cutterCooldown: number;
}

export interface PlayerInputFrame {
  readonly moveForward: number; // -1..1 (+1 = W / forward)
  readonly moveRight: number; // -1..1 (+1 = D / right)
  readonly sprint: boolean;
  readonly jumpJustPressed: boolean;
  readonly jumpHeld: boolean;
}

export function createInitialPlayerState(): PlayerKinematicsState {
  return {
    x: PLAYER_CONFIG.SPAWN_POS[0],
    y: PLAYER_CONFIG.SPAWN_POS[1],
    z: PLAYER_CONFIG.SPAWN_POS[2],
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: PLAYER_CONFIG.SPAWN_YAW,
    pitch: PLAYER_CONFIG.SPAWN_PITCH,
    grounded: false,
    coyoteTimer: 0,
    jumpBufferTimer: 0,
    walkDistance: 0,
    grappleActive: false,
    grappleAnchor: [0, 0, 0],
    grappleNormal: [0, 1, 0],
    grappleCooldown: 0,
    cutterCooldown: 0,
  };
}

/**
 * Computes unit 3D aim direction vector from player yaw & pitch.
 * yaw = 0 looks along -Z; yaw = -PI/2 looks along +X (matches Three.js YXZ camera Euler).
 */
export function getAimDirection(yaw: number, pitch: number): [number, number, number] {
  const cosPitch = Math.cos(pitch);
  const dx = -Math.sin(yaw) * cosPitch;
  const dy = Math.sin(pitch);
  const dz = -Math.cos(yaw) * cosPitch;
  return [dx, dy, dz];
}

export function getPlayerEyePosition(state: PlayerKinematicsState): [number, number, number] {
  return [state.x, state.y + PLAYER_CONFIG.EYE_HEIGHT, state.z];
}

/**
 * Tests whether player's AABB at feet position (px, py, pz) intersects any solid voxel.
 */
export function collidesWithWorldAABB(
  px: number,
  py: number,
  pz: number,
  store: MegastructureStore = megastructureStore,
): boolean {
  const hw = PLAYER_CONFIG.HALF_WIDTH;
  const h = PLAYER_CONFIG.HEIGHT;
  const eps = 1e-4;

  const minVx = worldToVoxel(px - hw + eps);
  const maxVx = worldToVoxel(px + hw - eps);
  const minVy = worldToVoxel(py + eps);
  const maxVy = worldToVoxel(py + h - eps);
  const minVz = worldToVoxel(pz - hw + eps);
  const maxVz = worldToVoxel(pz + hw - eps);

  for (let vz = minVz; vz <= maxVz; vz++) {
    for (let vy = minVy; vy <= maxVy; vy++) {
      for (let vx = minVx; vx <= maxVx; vx++) {
        if (isVoxelSolid(vx, vy, vz, store)) {
          return true;
        }
      }
    }
  }
  return false;
}

/**
 * Fires Grappling Hook along player's gaze ray up to GRAPPLE_CONFIG.MAX_RANGE_METERS.
 */
export function fireGrappleHook(
  state: PlayerKinematicsState,
  store: MegastructureStore = megastructureStore,
): boolean {
  if (state.grappleCooldown > 0) return false;

  const [ex, ey, ez] = getPlayerEyePosition(state);
  const [dx, dy, dz] = getAimDirection(state.yaw, state.pitch);
  const hit = raycastVoxels(ex, ey, ez, dx, dy, dz, GRAPPLE_CONFIG.MAX_RANGE_METERS, store);

  if (!hit.hit || hit.distance < 1.6) {
    return false;
  }

  state.grappleActive = true;
  state.grappleAnchor = [hit.point[0], hit.point[1], hit.point[2]];
  state.grappleNormal = [hit.normal[0], hit.normal[1], hit.normal[2]];
  state.grappleCooldown = GRAPPLE_CONFIG.COOLDOWN_SEC;
  state.grounded = false;

  // Immediate takeoff lift impulse when grappling off ground
  if (state.vy < 3.5) {
    state.vy = Math.max(state.vy, 3.8);
  }
  return true;
}

export function releaseGrappleHook(state: PlayerKinematicsState, withVaultBoost = false): void {
  if (!state.grappleActive) return;
  state.grappleActive = false;
  if (withVaultBoost) {
    state.vy = Math.max(state.vy + 3.2, GRAPPLE_CONFIG.RELEASE_VAULT_BOOST_Y);
  }
}

/**
 * Axis-separated AABB swept collision resolver with step-up assist.
 */
function moveAxisWithCollision(
  state: PlayerKinematicsState,
  dx: number,
  dy: number,
  dz: number,
  store: MegastructureStore,
): void {
  const vSize = WORLD_CONFIG.VOXEL_SIZE;

  // 1. Vertical Y sweep
  if (dy !== 0) {
    const targetY = state.y + dy;
    if (!collidesWithWorldAABB(state.x, targetY, state.z, store)) {
      state.y = targetY;
      if (dy > 0.001) state.grounded = false;
    } else {
      if (dy < 0) {
        // Snap cleanly onto top surface of supporting voxel
        const footVoxelY = worldToVoxel(targetY + 1e-4);
        const snappedY = (footVoxelY + 1) * vSize;
        if (!collidesWithWorldAABB(state.x, snappedY, state.z, store)) {
          state.y = snappedY;
        }
        state.grounded = true;
      }
      state.vy = 0;
    }
  } else {
    // Verify ground contact directly beneath feet
    state.grounded = collidesWithWorldAABB(state.x, state.y - 0.04, state.z, store);
  }

  // 2. Horizontal X sweep (with step-up assist for ledges & stairs)
  if (dx !== 0) {
    const targetX = state.x + dx;
    if (!collidesWithWorldAABB(targetX, state.y, state.z, store)) {
      state.x = targetX;
    } else if (
      state.grounded &&
      !collidesWithWorldAABB(targetX, state.y + PLAYER_CONFIG.STEP_HEIGHT, state.z, store)
    ) {
      state.x = targetX;
      state.y += PLAYER_CONFIG.STEP_HEIGHT;
    } else {
      state.vx = 0;
    }
  }

  // 3. Horizontal Z sweep (with step-up assist)
  if (dz !== 0) {
    const targetZ = state.z + dz;
    if (!collidesWithWorldAABB(state.x, state.y, targetZ, store)) {
      state.z = targetZ;
    } else if (
      state.grounded &&
      !collidesWithWorldAABB(state.x, state.y + PLAYER_CONFIG.STEP_HEIGHT, targetZ, store)
    ) {
      state.z = targetZ;
      state.y += PLAYER_CONFIG.STEP_HEIGHT;
    } else {
      state.vz = 0;
    }
  }
}

/**
 * Advances first-person kinematics, coyote/buffered jumping, and kinetic grapple physics.
 * Clamps dt <= 0.05s and substeps high-velocity flight so player never tunnels through concrete.
 */
export function stepPlayerKinematics(
  state: PlayerKinematicsState,
  input: PlayerInputFrame,
  rawDt: number,
  store: MegastructureStore = megastructureStore,
): void {
  const dt = Math.min(Math.max(rawDt, 0), 0.05);
  if (dt === 0) return;

  state.grappleCooldown = Math.max(0, state.grappleCooldown - dt);
  state.cutterCooldown = Math.max(0, state.cutterCooldown - dt);

  if (state.grounded) {
    state.coyoteTimer = PLAYER_CONFIG.COYOTE_TIME_SEC;
  } else {
    state.coyoteTimer = Math.max(0, state.coyoteTimer - dt);
  }

  if (input.jumpJustPressed) {
    state.jumpBufferTimer = PLAYER_CONFIG.JUMP_BUFFER_SEC;
  } else {
    state.jumpBufferTimer = Math.max(0, state.jumpBufferTimer - dt);
  }

  // Horizontal movement basis from yaw
  const forwardX = -Math.sin(state.yaw);
  const forwardZ = -Math.cos(state.yaw);
  const rightX = Math.cos(state.yaw);
  const rightZ = -Math.sin(state.yaw);

  let wishX = forwardX * input.moveForward + rightX * input.moveRight;
  let wishZ = forwardZ * input.moveForward + rightZ * input.moveRight;
  const wishLen = Math.hypot(wishX, wishZ);
  if (wishLen > 1e-5) {
    wishX /= wishLen;
    wishZ /= wishLen;
  }

  const targetSpeed = input.sprint ? PLAYER_CONFIG.SPRINT_SPEED : PLAYER_CONFIG.WALK_SPEED;

  if (state.grappleActive) {
    // Pressing Jump while grappling detaches with an upward vault boost!
    if (input.jumpJustPressed) {
      releaseGrappleHook(state, true);
      state.jumpBufferTimer = 0;
    } else {
      // Verify anchor voxel wasn't carved away; still pull smoothly toward anchor point
      const chestY = state.y + PLAYER_CONFIG.HEIGHT * 0.6;
      const toAx = state.grappleAnchor[0] - state.x;
      const toAy = state.grappleAnchor[1] - chestY;
      const toAz = state.grappleAnchor[2] - state.z;
      const dist = Math.hypot(toAx, toAy, toAz);

      if (dist <= GRAPPLE_CONFIG.ARRIVAL_DISTANCE) {
        // Arrived at anchor: gentle ledge mantle hover so player can step onto platform
        state.vx *= Math.exp(-10 * dt);
        state.vz *= Math.exp(-10 * dt);
        // Ledge clearance assist: if anchor was on side face near top of a ledge, lift slightly
        const aboveClear = !collidesWithWorldAABB(
          state.x + (toAx / (dist || 1)) * 0.9,
          state.y + 1.2,
          state.z + (toAz / (dist || 1)) * 0.9,
          store,
        );
        if (aboveClear && state.grappleNormal[1] === 0 && state.vy < 4.5) {
          state.vy = 5.2;
          state.vx += (toAx / (dist || 1)) * 3.5;
          state.vz += (toAz / (dist || 1)) * 3.5;
          releaseGrappleHook(state, false);
        } else {
          state.vy = Math.max(-1.0, state.vy * Math.exp(-10 * dt));
        }
      } else {
        const dirX = toAx / dist;
        const dirY = toAy / dist;
        const dirZ = toAz / dist;

        // Strong kinetic reel acceleration + WASD air steering + anti-gravity lift
        state.vx += (dirX * GRAPPLE_CONFIG.PULL_ACCEL + wishX * PLAYER_CONFIG.AIR_ACCEL * 0.7) * dt;
        state.vy += (dirY * GRAPPLE_CONFIG.PULL_ACCEL + GRAPPLE_CONFIG.UPWARD_BIAS) * dt;
        state.vz += (dirZ * GRAPPLE_CONFIG.PULL_ACCEL + wishZ * PLAYER_CONFIG.AIR_ACCEL * 0.7) * dt;

        // Clamp max reel speed
        const speed = Math.hypot(state.vx, state.vy, state.vz);
        if (speed > GRAPPLE_CONFIG.MAX_PULL_SPEED) {
          const scale = GRAPPLE_CONFIG.MAX_PULL_SPEED / speed;
          state.vx *= scale;
          state.vy *= scale;
          state.vz *= scale;
        }
      }
    }
  } else {
    // Standard grounded / air movement
    if (state.grounded) {
      const frictionFactor = Math.exp(-PLAYER_CONFIG.GROUND_FRICTION * dt);
      state.vx *= frictionFactor;
      state.vz *= frictionFactor;

      state.vx += wishX * PLAYER_CONFIG.GROUND_ACCEL * dt;
      state.vz += wishZ * PLAYER_CONFIG.GROUND_ACCEL * dt;

      const horizSpeed = Math.hypot(state.vx, state.vz);
      if (horizSpeed > targetSpeed) {
        const s = targetSpeed / horizSpeed;
        state.vx *= s;
        state.vz *= s;
      }
    } else {
      // Responsive air control
      const dragFactor = Math.exp(-PLAYER_CONFIG.AIR_DRAG * dt);
      state.vx *= dragFactor;
      state.vz *= dragFactor;
      state.vx += wishX * PLAYER_CONFIG.AIR_ACCEL * dt;
      state.vz += wishZ * PLAYER_CONFIG.AIR_ACCEL * dt;

      const maxAirHoriz = Math.max(targetSpeed, GRAPPLE_CONFIG.MAX_PULL_SPEED * 0.75);
      const horizSpeed = Math.hypot(state.vx, state.vz);
      if (horizSpeed > maxAirHoriz) {
        const s = maxAirHoriz / horizSpeed;
        state.vx *= s;
        state.vz *= s;
      }
    }

    // Gravity
    state.vy -= PLAYER_CONFIG.GRAVITY * dt;
    if (state.vy < -44.0) state.vy = -44.0;

    // Buffered + Coyote Jump
    if (state.jumpBufferTimer > 0 && state.coyoteTimer > 0) {
      state.vy = PLAYER_CONFIG.JUMP_VELOCITY;
      state.grounded = false;
      state.coyoteTimer = 0;
      state.jumpBufferTimer = 0;
    }

    // Variable jump height cut when releasing Jump early while ascending
    if (!input.jumpHeld && state.vy > 4.0) {
      state.vy *= Math.pow(0.45, dt * 10);
    }
  }

  // Sub-step integration so high speeds never skip across thin voxel walls
  const totalDisp = Math.hypot(state.vx * dt, state.vy * dt, state.vz * dt);
  const subSteps = Math.max(1, Math.ceil(totalDisp / 0.35));
  const subDt = dt / subSteps;

  const prevX = state.x;
  const prevZ = state.z;

  for (let s = 0; s < subSteps; s++) {
    moveAxisWithCollision(state, state.vx * subDt, state.vy * subDt, state.vz * subDt, store);
  }

  if (state.grounded) {
    state.walkDistance += Math.hypot(state.x - prevX, state.z - prevZ);
  }
}
