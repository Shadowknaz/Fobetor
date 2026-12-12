/**
 * Stabilized First-Person Mouse-Look Controller.
 *
 * Solves browser/iframe PointerLock cursor-warp spikes ("дергающаяся мышь"),
 * initial lock-acquisition jump glitches, unlocked drag-vs-lock race conditions,
 * and high-polling-rate HID-to-VSync micro-judder.
 */

export interface MouseLookSettings {
  /** User sensitivity multiplier (0.25 .. 2.5, default 1.0) */
  readonly sensitivity: number;
  /** Frame-rate independent micro-smoothing to eliminate polling/VSync jitter */
  readonly smoothing: boolean;
}

export interface MouseLookConfig {
  readonly baseSensitivityRadPerPx?: number;
  readonly dragMultiplier?: number;
  readonly pitchLimitRad?: number;
  readonly smoothingLambda?: number;
  readonly postLockSettleMs?: number;
  readonly dragDeadzonePx?: number;
}

const DEFAULT_BASE_SENSITIVITY = 0.002;
const DEFAULT_DRAG_MULTIPLIER = 1.25;
const DEFAULT_PITCH_LIMIT = 1.48;
const DEFAULT_SMOOTHING_LAMBDA = 58.0;
const DEFAULT_POST_LOCK_SETTLE_MS = 45.0;
const DEFAULT_DRAG_DEADZONE_PX = 2.5;

export class MouseLookController {
  private readonly baseSensitivity: number;
  private readonly dragMultiplier: number;
  private readonly pitchLimit: number;
  private readonly smoothingLambda: number;
  private readonly postLockSettleMs: number;
  private readonly dragDeadzonePx: number;

  private sensitivityMultiplier = 1.0;
  private smoothingEnabled = true;

  private currentYaw: number;
  private currentPitch: number;
  private targetYaw: number;
  private targetPitch: number;

  // PointerLock state & warp-spike filter history
  private pointerLocked = false;
  private lockAcquiredAtMs = -Infinity;
  private lockedEventCount = 0;
  private lastLockedEventAtMs = -Infinity;
  private emaDeltaMag = 0;
  private lastValidDx = 0;
  private lastValidDy = 0;

  // Unlocked drag-look fallback state
  private dragOrigin: [number, number] | null = null;
  private dragLastPos: [number, number] | null = null;
  private dragExceededDeadzone = false;

  constructor(initialYaw = 0, initialPitch = 0, config: MouseLookConfig = {}) {
    this.baseSensitivity = config.baseSensitivityRadPerPx ?? DEFAULT_BASE_SENSITIVITY;
    this.dragMultiplier = config.dragMultiplier ?? DEFAULT_DRAG_MULTIPLIER;
    this.pitchLimit = config.pitchLimitRad ?? DEFAULT_PITCH_LIMIT;
    this.smoothingLambda = config.smoothingLambda ?? DEFAULT_SMOOTHING_LAMBDA;
    this.postLockSettleMs = config.postLockSettleMs ?? DEFAULT_POST_LOCK_SETTLE_MS;
    this.dragDeadzonePx = config.dragDeadzonePx ?? DEFAULT_DRAG_DEADZONE_PX;

    const clampedPitch = this.clampPitch(initialPitch);
    this.currentYaw = initialYaw;
    this.targetYaw = initialYaw;
    this.currentPitch = clampedPitch;
    this.targetPitch = clampedPitch;
  }

  private clampPitch(pitch: number): number {
    return Math.max(-this.pitchLimit, Math.min(this.pitchLimit, pitch));
  }

  get yaw(): number {
    return this.currentYaw;
  }

  get pitch(): number {
    return this.currentPitch;
  }

  get isPointerLocked(): boolean {
    return this.pointerLocked;
  }

  get hasDraggedSinceMouseDown(): boolean {
    return this.dragExceededDeadzone;
  }

  applySettings(settings: MouseLookSettings): void {
    this.sensitivityMultiplier = Math.max(0.25, Math.min(2.5, settings.sensitivity));
    this.smoothingEnabled = settings.smoothing;
    if (!this.smoothingEnabled) {
      this.currentYaw = this.targetYaw;
      this.currentPitch = this.targetPitch;
    }
  }

  resetAngles(yaw: number, pitch: number): void {
    const clamped = this.clampPitch(pitch);
    this.currentYaw = yaw;
    this.targetYaw = yaw;
    this.currentPitch = clamped;
    this.targetPitch = clamped;
    this.resetFilterHistory();
    this.endDrag();
  }

  private resetFilterHistory(): void {
    this.lockedEventCount = 0;
    this.lastLockedEventAtMs = -Infinity;
    this.emaDeltaMag = 0;
    this.lastValidDx = 0;
    this.lastValidDy = 0;
  }

  /**
   * Notifies controller when PointerLock engages or disengages.
   * Immediately cancels unlocked drag state and arms post-lock warp guard.
   */
  notifyPointerLockChange(locked: boolean, nowMs: number): void {
    if (this.pointerLocked === locked) return;
    this.pointerLocked = locked;
    this.endDrag();
    this.resetFilterHistory();
    if (locked) {
      this.lockAcquiredAtMs = nowMs;
    }
  }

  /**
   * Processes a locked PointerLock movementX/movementY delta.
   * Filters out Chromium/OS cursor re-centering warp spikes while preserving
   * genuine slow micro-aiming and rapid sustained flicks.
   *
   * @returns true if delta was accepted (or soft-clamped), false if rejected as a warp glitch.
   */
  ingestLockedDelta(
    rawDx: number,
    rawDy: number,
    nowMs: number,
    viewportWidth = 1440,
    viewportHeight = 900,
  ): boolean {
    if (!Number.isFinite(rawDx) || !Number.isFinite(rawDy)) return false;
    if (rawDx === 0 && rawDy === 0) return false;

    const mag = Math.hypot(rawDx, rawDy);
    const sinceLockMs = nowMs - this.lockAcquiredAtMs;

    // 1. Post-lock cursor-warp guard: right after requestPointerLock engages,
    // browsers often warp the OS pointer to viewport center and emit a synthetic
    // jump equal to (centerX - clickX, centerY - clickY).
    if (sinceLockMs >= 0 && sinceLockMs <= this.postLockSettleMs && mag > 20) {
      return false;
    }
    if (this.lockedEventCount === 0 && mag > 80) {
      this.lockedEventCount++;
      return false;
    }

    // 2. Hard viewport warp ceiling: single-packet jumps spanning >42% of viewport
    // or >340px within a live event stream are synthetic OS re-centering glitches.
    const viewportWarpThreshold = Math.max(
      240,
      Math.min(340, Math.min(viewportWidth, viewportHeight) * 0.42),
    );
    const dtMs = nowMs - this.lastLockedEventAtMs;
    const inContinuousStream = dtMs >= 0 && dtMs < 45;

    if (mag > viewportWarpThreshold) {
      if (inContinuousStream || sinceLockMs < 200 || mag > 380) {
        return false;
      }
    }

    let dx = rawDx;
    let dy = rawDy;

    // 3. Adaptive stream anomaly filter (catches Chromium/iframe hidden-cursor wrap spikes)
    if (inContinuousStream && this.lockedEventCount >= 2 && this.emaDeltaMag > 0.25) {
      const dot = dx * this.lastValidDx + dy * this.lastValidDy;

      // Opposite-direction instantaneous teleport (classic hidden-cursor edge wrap bug):
      // Human hands decelerate through intermediate samples; they cannot flip sign into a large jump in 1 packet.
      if (dot < 0 && mag > Math.max(64, this.emaDeltaMag * 6.5)) {
        return false;
      }

      // Extreme same-direction single-packet glitch (>190px and >12x rolling EMA),
      // leaving genuine fast human flicks (up to 190px/frame) 100% unthrottled.
      const spikeLimit = Math.max(190, this.emaDeltaMag * 12.0);
      if (mag > spikeLimit) {
        const clampedMag = Math.max(120, this.emaDeltaMag * 5.0);
        const scale = clampedMag / mag;
        dx *= scale;
        dy *= scale;
      }
    } else if (!inContinuousStream && mag > 220) {
      // First sample after an idle pause >45ms: cap sudden unprimed warp jump
      const scale = 140 / mag;
      dx *= scale;
      dy *= scale;
    }

    const acceptedMag = Math.hypot(dx, dy);
    this.emaDeltaMag =
      this.lockedEventCount === 0 || !inContinuousStream
        ? Math.min(acceptedMag, 32)
        : this.emaDeltaMag * 0.72 + acceptedMag * 0.28;

    this.lastValidDx = dx;
    this.lastValidDy = dy;
    this.lastLockedEventAtMs = nowMs;
    this.lockedEventCount++;

    const sens = this.baseSensitivity * this.sensitivityMultiplier;
    this.targetYaw -= dx * sens;
    this.targetPitch = this.clampPitch(this.targetPitch - dy * sens);

    if (!this.smoothingEnabled) {
      this.currentYaw = this.targetYaw;
      this.currentPitch = this.targetPitch;
    }
    return true;
  }

  /**
   * Starts an unlocked mouse-drag look gesture (fallback when PointerLock is unavailable).
   */
  beginDrag(clientX: number, clientY: number): void {
    if (this.pointerLocked) return;
    this.dragOrigin = [clientX, clientY];
    this.dragLastPos = [clientX, clientY];
    this.dragExceededDeadzone = false;
  }

  /**
   * Processes clientX/clientY updates during unlocked mouse drag.
   * Enforces a small deadzone so stationary clicks never twitch the reticle.
   */
  ingestDragPoint(clientX: number, clientY: number): boolean {
    if (this.pointerLocked || !this.dragOrigin || !this.dragLastPos) {
      return false;
    }
    if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) {
      return false;
    }

    if (!this.dragExceededDeadzone) {
      const distFromStart = Math.hypot(
        clientX - this.dragOrigin[0],
        clientY - this.dragOrigin[1],
      );
      if (distFromStart < this.dragDeadzonePx) {
        return false;
      }
      this.dragExceededDeadzone = true;
      this.dragLastPos = [clientX, clientY];
      return false;
    }

    let dx = clientX - this.dragLastPos[0];
    let dy = clientY - this.dragLastPos[1];
    this.dragLastPos = [clientX, clientY];

    const mag = Math.hypot(dx, dy);
    if (mag === 0) return false;
    if (mag > 140) {
      const s = 140 / mag;
      dx *= s;
      dy *= s;
    }

    const sens = this.baseSensitivity * this.sensitivityMultiplier * this.dragMultiplier;
    this.targetYaw -= dx * sens;
    this.targetPitch = this.clampPitch(this.targetPitch - dy * sens);

    if (!this.smoothingEnabled) {
      this.currentYaw = this.targetYaw;
      this.currentPitch = this.targetPitch;
    }
    return true;
  }

  endDrag(): void {
    this.dragOrigin = null;
    this.dragLastPos = null;
    this.dragExceededDeadzone = false;
  }

  /**
   * Applies continuous keyboard look input (Arrow keys).
   */
  addKeyboardTurn(yawDeltaRad: number, pitchDeltaRad: number): void {
    if (yawDeltaRad === 0 && pitchDeltaRad === 0) return;
    this.targetYaw += yawDeltaRad;
    this.targetPitch = this.clampPitch(this.targetPitch + pitchDeltaRad);
    if (!this.smoothingEnabled) {
      this.currentYaw = this.targetYaw;
      this.currentPitch = this.targetPitch;
    }
  }

  /**
   * Advances smoothed camera orientation for the current render frame.
   * Eliminates beat-frequency jitter between 125-1000Hz HID polling and 60-144Hz VSync.
   */
  step(dtSec: number): {yaw: number; pitch: number} {
    if (!this.smoothingEnabled || dtSec <= 0) {
      this.currentYaw = this.targetYaw;
      this.currentPitch = this.targetPitch;
      return {yaw: this.currentYaw, pitch: this.currentPitch};
    }

    const alpha = 1 - Math.exp(-this.smoothingLambda * Math.min(dtSec, 0.1));
    const dYaw = this.targetYaw - this.currentYaw;
    const dPitch = this.targetPitch - this.currentPitch;

    this.currentYaw = Math.abs(dYaw) < 1e-6 ? this.targetYaw : this.currentYaw + dYaw * alpha;
    this.currentPitch =
      Math.abs(dPitch) < 1e-6 ? this.targetPitch : this.currentPitch + dPitch * alpha;

    return {yaw: this.currentYaw, pitch: this.currentPitch};
  }
}

/**
 * Requests raw unaccelerated hardware PointerLock (`unadjustedMovement: true`)
 * with automatic fallback to standard `requestPointerLock()` if the browser,
 * OS, or sandboxed iframe rejects `unadjustedMovement` or is in Escape cooldown.
 */
export async function requestRawPointerLock(element: HTMLElement | null): Promise<void> {
  if (!element || typeof document === 'undefined') return;
  if (document.pointerLockElement === element) return;
  if (typeof element.requestPointerLock !== 'function') return;

  try {
    const maybePromise = (
      element.requestPointerLock as unknown as (options?: {
        unadjustedMovement?: boolean;
      }) => Promise<void> | void
    )({unadjustedMovement: true});

    if (maybePromise && typeof (maybePromise as Promise<void>).catch === 'function') {
      await maybePromise;
    }
  } catch (err) {
    // Fallback to standard pointer lock if unadjustedMovement is unsupported on this platform
    const errName = (err as {name?: string} | null)?.name;
    if (errName === 'NotSupportedError' || errName === 'TypeError') {
      try {
        const fallback = element.requestPointerLock() as unknown as Promise<void> | void;
        if (fallback && typeof (fallback as Promise<void>).catch === 'function') {
          await fallback.catch(() => {});
        }
      } catch {
        // Ignore security/sandbox rejection
      }
    }
  }
}
