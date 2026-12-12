import {CutterModeId} from '../core/config';

/**
 * Pure 2nd-Order Spring-Mass First-Person Weapon Kinematics & Mechanical Articulation State.
 * Decoupled from Three.js for deterministic unit testing and frame-rate-independent simulation.
 */
export interface WeaponKinematicsState {
  // 3-DOF Translational Recoil & Sway (meters in local camera space)
  offsetX: number;
  offsetY: number;
  offsetZ: number;
  velX: number;
  velY: number;
  velZ: number;

  // 3-DOF Rotational Recoil & Cant (radians)
  rotPitch: number;
  rotYaw: number;
  rotRoll: number;
  angVelPitch: number;
  angVelYaw: number;
  angVelRoll: number;

  // Smoothed Inertial Look & Movement Sway Targets
  swayYawLag: number;
  swayPitchLag: number;
  strafeRollTarget: number;
  verticalInertiaY: number;

  // Articulated Mechanical Sub-Assemblies
  breechSlideZ: number; // Rearward bolt carrier blowback (0 .. +0.068m)
  breechVelZ: number;
  railDynamicSpread: number; // Lorentz magnetic rail repulsion on shot (meters)
  railSpreadVel: number;
  modeRailSpread: number; // Actuated baseline rail width per mode
  modeRailExtend: number; // Actuated forward rail extension per mode
  drumAngle: number; // Rotary 3-chamber turret angle (radians)
  drumAngVel: number;

  // Thermal & Capacitor Telemetry (0 .. 1)
  thermalHeat: number;
  muzzleFlashTimer: number;
  muzzleFlashDuration: number;
  muzzleRollAngle: number;
  chargeRatio: number;

  // Camera Punch (recoverable micro-kick & FOV impulse)
  cameraKickPitch: number;
  cameraKickVelPitch: number;
  cameraFovPunch: number;
  wasGrounded: boolean;
}

export interface WeaponStepInput {
  readonly dt: number;
  readonly mode: CutterModeId;
  readonly cooldownRemaining: number;
  readonly cooldownTotal: number;
  readonly lookYawDelta: number;
  readonly lookPitchDelta: number;
  readonly moveRight: number;
  readonly moveForward: number;
  readonly playerVy: number;
  readonly grounded: boolean;
  readonly grappleActive: boolean;
}

export interface ModeMechanicalProfile {
  readonly targetSpread: number;
  readonly targetExtend: number;
  readonly kickBackVelZ: number;
  readonly kickUpVelY: number;
  readonly pitchUpAngVel: number;
  readonly rollSnapAngVel: number;
  readonly breechSnapZ: number;
  readonly lorentzSpreadVel: number;
  readonly heatAdded: number;
  readonly flashDuration: number;
  readonly cameraPitchImpulse: number;
  readonly cameraFovKick: number;
}

export const WEAPON_MODE_PROFILES: Record<CutterModeId, ModeMechanicalProfile> = {
  [CutterModeId.PRECISION]: {
    targetSpread: 0.0,
    targetExtend: 0.0,
    kickBackVelZ: 1.45,
    kickUpVelY: 0.28,
    pitchUpAngVel: 2.8,
    rollSnapAngVel: -1.6,
    breechSnapZ: 0.048,
    lorentzSpreadVel: 0.16,
    heatAdded: 0.16,
    flashDuration: 0.055,
    cameraPitchImpulse: 0.18,
    cameraFovKick: 1.35,
  },
  [CutterModeId.BREACH]: {
    targetSpread: 0.015,
    targetExtend: -0.008,
    kickBackVelZ: 2.65,
    kickUpVelY: 0.58,
    pitchUpAngVel: 5.4,
    rollSnapAngVel: -3.2,
    breechSnapZ: 0.072,
    lorentzSpreadVel: 0.34,
    heatAdded: 0.36,
    flashDuration: 0.085,
    cameraPitchImpulse: 0.42,
    cameraFovKick: 2.95,
  },
  [CutterModeId.LANCE]: {
    targetSpread: 0.005,
    targetExtend: -0.046,
    kickBackVelZ: 3.15,
    kickUpVelY: 0.44,
    pitchUpAngVel: 6.2,
    rollSnapAngVel: 2.8,
    breechSnapZ: 0.082,
    lorentzSpreadVel: 0.42,
    heatAdded: 0.48,
    flashDuration: 0.105,
    cameraPitchImpulse: 0.52,
    cameraFovKick: 3.8,
  },
};

export function createInitialWeaponKinematics(): WeaponKinematicsState {
  return {
    offsetX: 0,
    offsetY: 0,
    offsetZ: 0,
    velX: 0,
    velY: 0,
    velZ: 0,
    rotPitch: 0,
    rotYaw: 0,
    rotRoll: 0,
    angVelPitch: 0,
    angVelYaw: 0,
    angVelRoll: 0,
    swayYawLag: 0,
    swayPitchLag: 0,
    strafeRollTarget: 0,
    verticalInertiaY: 0,
    breechSlideZ: 0,
    breechVelZ: 0,
    railDynamicSpread: 0,
    railSpreadVel: 0,
    modeRailSpread: 0,
    modeRailExtend: 0,
    drumAngle: 0,
    drumAngVel: 0,
    thermalHeat: 0,
    muzzleFlashTimer: 0,
    muzzleFlashDuration: 0.06,
    muzzleRollAngle: 0,
    chargeRatio: 1,
    cameraKickPitch: 0,
    cameraKickVelPitch: 0,
    cameraFovPunch: 0,
    wasGrounded: true,
  };
}

/**
 * Triggers deterministic physical discharge impulses across receiver springs,
 * reciprocating breech carrier, magnetic accelerator rails, thermal core, and camera punch.
 */
export function triggerWeaponFireImpulse(
  state: WeaponKinematicsState,
  mode: CutterModeId,
  shotIndex = 0,
): void {
  const prof = WEAPON_MODE_PROFILES[mode];
  const altSign = shotIndex % 2 === 0 ? 1 : -1;

  // Immediate rearward displacement snap + high-velocity spring impulse for heavy tactile punch
  state.offsetZ = Math.min(0.16, state.offsetZ + prof.breechSnapZ * 0.55);
  state.velZ += prof.kickBackVelZ;
  state.velY += prof.kickUpVelY;
  state.velX += altSign * 0.14;

  state.rotPitch = Math.min(0.28, state.rotPitch + prof.pitchUpAngVel * 0.018);
  state.angVelPitch += prof.pitchUpAngVel;
  state.angVelRoll += prof.rollSnapAngVel * (mode === CutterModeId.PRECISION ? altSign : 1);
  state.angVelYaw += altSign * 0.45;

  // Slam reciprocating breech bolt rearward
  state.breechSlideZ = prof.breechSnapZ;
  state.breechVelZ = 0.32;

  // Lorentz electromagnetic repulsion spreads the twin accelerator rails outward
  state.railDynamicSpread = Math.min(0.024, state.railDynamicSpread + prof.lorentzSpreadVel * 0.025);
  state.railSpreadVel += prof.lorentzSpreadVel;

  // Accumulate barrel thermal load & trigger star muzzle flash
  state.thermalHeat = Math.min(1.0, state.thermalHeat + prof.heatAdded);
  state.muzzleFlashDuration = prof.flashDuration;
  state.muzzleFlashTimer = prof.flashDuration;
  state.muzzleRollAngle = (state.muzzleRollAngle + 1.15 + (shotIndex % 3) * 0.52) % (Math.PI * 2);
  state.chargeRatio = 0;

  // Recoverable camera pitch micro-kick & FOV expansion punch
  state.cameraKickVelPitch += prof.cameraPitchImpulse;
  state.cameraFovPunch = Math.min(5.5, state.cameraFovPunch + prof.cameraFovKick);
}

function stepSpring1D(
  pos: number,
  vel: number,
  stiffness: number,
  damping: number,
  dt: number,
): [number, number] {
  const force = -stiffness * pos - damping * vel;
  const nextVel = vel + force * dt;
  const nextPos = pos + nextVel * dt;
  return [nextPos, nextVel];
}

/**
 * Advances 2nd-order spring-mass recoil, inertial mouse-look sway, landing mass thud,
 * mode-specific rail geometry actuation, and rotary bore drum indexing.
 */
export function stepWeaponKinematics(
  state: WeaponKinematicsState,
  input: WeaponStepInput,
): void {
  const rawDt = Math.min(Math.max(input.dt, 0), 0.05);
  if (rawDt <= 0) return;

  // Sub-step stiff springs at <= 8ms so high-stiffness recoil never diverges on 50ms steps
  const subSteps = rawDt > 0.012 ? Math.ceil(rawDt / 0.01) : 1;
  const h = rawDt / subSteps;

  for (let s = 0; s < subSteps; s++) {
    [state.offsetX, state.velX] = stepSpring1D(state.offsetX, state.velX, 260, 26, h);
    [state.offsetY, state.velY] = stepSpring1D(state.offsetY, state.velY, 280, 28, h);
    [state.offsetZ, state.velZ] = stepSpring1D(state.offsetZ, state.velZ, 320, 29, h);

    [state.rotPitch, state.angVelPitch] = stepSpring1D(state.rotPitch, state.angVelPitch, 310, 27, h);
    [state.rotYaw, state.angVelYaw] = stepSpring1D(state.rotYaw, state.angVelYaw, 250, 25, h);
    [state.rotRoll, state.angVelRoll] = stepSpring1D(state.rotRoll, state.angVelRoll, 270, 24, h);

    // Breech bolt spring return (clamped >= 0 so bolt seats crisply against receiver stop!)
    [state.breechSlideZ, state.breechVelZ] = stepSpring1D(
      state.breechSlideZ,
      state.breechVelZ,
      540,
      36,
      h,
    );
    if (state.breechSlideZ < 0) {
      state.breechSlideZ = 0;
      state.breechVelZ = 0;
    }

    // Magnetic rail Lorentz snap-back
    [state.railDynamicSpread, state.railSpreadVel] = stepSpring1D(
      state.railDynamicSpread,
      state.railSpreadVel,
      460,
      32,
      h,
    );
    if (state.railDynamicSpread < 0) {
      state.railDynamicSpread = 0;
      state.railSpreadVel = 0;
    }

    // Rotary drum mechanical indexing with slight detent springiness
    const targetDrum = (input.mode * Math.PI * 2) / 3;
    const drumErr = state.drumAngle - targetDrum;
    const drumForce = -420 * drumErr - 31 * state.drumAngVel;
    state.drumAngVel += drumForce * h;
    state.drumAngle += state.drumAngVel * h;

    // Camera recoverable pitch punch spring
    [state.cameraKickPitch, state.cameraKickVelPitch] = stepSpring1D(
      state.cameraKickPitch,
      state.cameraKickVelPitch,
      340,
      34,
      h,
    );
  }

  // Landing mass thud impulse when player touches down on concrete
  if (input.grounded && !state.wasGrounded) {
    state.velY -= 0.42;
    state.angVelPitch -= 1.35;
  }
  state.wasGrounded = input.grounded;

  // Inertial mouse-look lag & strafe tilt (exponentially damped, zero stickiness)
  const swayRate = 1 - Math.exp(-16 * rawDt);
  const targetYawLag = Math.max(-0.045, Math.min(0.045, -input.lookYawDelta * 0.55));
  const targetPitchLag = Math.max(-0.04, Math.min(0.04, -input.lookPitchDelta * 0.55));
  state.swayYawLag += (targetYawLag - state.swayYawLag) * swayRate;
  state.swayPitchLag += (targetPitchLag - state.swayPitchLag) * swayRate;

  const targetStrafeRoll =
    -input.moveRight * 0.042 + (input.grappleActive ? -0.035 : 0);
  state.strafeRollTarget += (targetStrafeRoll - state.strafeRollTarget) * (1 - Math.exp(-12 * rawDt));

  const targetVertY = Math.max(-0.022, Math.min(0.022, -input.playerVy * 0.0018));
  state.verticalInertiaY += (targetVertY - state.verticalInertiaY) * (1 - Math.exp(-14 * rawDt));

  // Mode-reactive rail actuation (1x1 clamped, 3x3 spread jaws, BEAM extended lance)
  const prof = WEAPON_MODE_PROFILES[input.mode];
  const actBlend = 1 - Math.exp(-18 * rawDt);
  state.modeRailSpread += (prof.targetSpread - state.modeRailSpread) * actBlend;
  state.modeRailExtend += (prof.targetExtend - state.modeRailExtend) * actBlend;

  // Thermal dissipation & muzzle flash decay
  state.thermalHeat = Math.max(0, state.thermalHeat - rawDt * 0.42);
  state.muzzleFlashTimer = Math.max(0, state.muzzleFlashTimer - rawDt);
  state.cameraFovPunch *= Math.exp(-15 * rawDt);

  // Live capacitor recharge ratio (0 right after firing -> 1.0 when chambered & ready)
  if (input.cooldownTotal > 1e-4 && input.cooldownRemaining > 0) {
    state.chargeRatio = Math.max(
      0,
      Math.min(1, 1 - input.cooldownRemaining / input.cooldownTotal),
    );
  } else {
    state.chargeRatio = 1;
  }
}
