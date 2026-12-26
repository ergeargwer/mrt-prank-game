import type {
  GameActionType,
  GameStats,
  PassengerCountOption,
  PhysicsEngineType,
} from '../types';

/**
 * Maximum cooldown per action. Accelerate/decelerate cooldowns scale down
 * with a shorter charge, so these values are also the HUD overlay scale.
 */
export const ACTION_COOLDOWNS: Record<GameActionType, number> = {
  accelerate: 1.7,
  decelerate: 1.7,
  emergency: 3.0,
};

export const INITIAL_SPEED_KMH = 45;
export const MAX_SPEED_KMH = 95;

/** Holding accelerate/decelerate for this long reaches full charge. */
export const CHARGE_MAX_HOLD_SECONDS = 1.2;
/** Even a quick tap produces a small, visible nudge instead of zero force. */
export const MIN_ACTION_CHARGE = 0.15;
/** Charge used by legacy/programmatic calls that do not specify a hold. */
export const DEFAULT_ACTION_CHARGE = 0.68;

export interface ActionTriggerResult {
  accepted: boolean;
  directionX: number; // -1 backward, +1 forward
  forceRatio: number;
  impulsePerKg: number;
  cameraShake: number;
  accelGs: number;
  /** Normalized charge actually applied (0.15..1; emergency is always 1). */
  charge: number;
  /** Signed train-speed change in km/h after speed limits are applied. */
  speedDeltaKmh: number;
  cooldownSeconds: number;
  rageCost: number;
  hint?: string;
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/**
 * Convert a physical hold duration to normalized charge.
 * The curve rises quickly enough for a tap to matter, then gives the player
 * finer control in the middle before capping at CHARGE_MAX_HOLD_SECONDS.
 */
export function chargeFromHoldSeconds(holdSeconds: number): number {
  if (!Number.isFinite(holdSeconds) || holdSeconds <= 0) return MIN_ACTION_CHARGE;
  const t = clamp(holdSeconds / CHARGE_MAX_HOLD_SECONDS, 0, 1);
  return MIN_ACTION_CHARGE + (1 - MIN_ACTION_CHARGE) * Math.pow(t, 0.72);
}

export function normalizeActionCharge(action: GameActionType, charge: number): number {
  if (action === 'emergency') return 1;
  if (!Number.isFinite(charge)) return DEFAULT_ACTION_CHARGE;
  return clamp(charge, MIN_ACTION_CHARGE, 1);
}

/** Requested speed-change magnitude before the train's speed limits. */
export function actionSpeedDeltaKmh(action: GameActionType, charge: number): number {
  const normalized = normalizeActionCharge(action, charge);
  if (action === 'accelerate') return 4 + 30 * Math.pow(normalized, 1.25);
  if (action === 'decelerate') return 5 + 35 * Math.pow(normalized, 1.25);
  return 72;
}

/**
 * Short taps recover quickly; full-charge launches lock the same control for
 * longer. This makes repeated maximum-force farming materially slower than
 * mixing in small nudges.
 */
export function cooldownForAction(action: GameActionType, charge: number): number {
  if (action === 'emergency') return ACTION_COOLDOWNS.emergency;
  const normalized = normalizeActionCharge(action, charge);
  return 0.45 + 1.25 * Math.pow(normalized, 1.35);
}

/**
 * Deliberate harsh driving raises rage even before knockdowns are counted.
 * The quadratic curve keeps taps cheap and makes full charges/emergency
 * braking a real resource decision.
 */
export function rageCostForAction(action: GameActionType, charge: number): number {
  if (action === 'emergency') return 7.5;
  const normalized = normalizeActionCharge(action, charge);
  return 0.6 + 5.4 * normalized * normalized;
}

export class GameLogic {
  score = 0;
  rage = 0;
  speedKmh = INITIAL_SPEED_KMH;
  totalKnockdowns = 0;
  maxChain = 0;
  isGameOver = false;

  engine: PhysicsEngineType;
  passengerCount: PassengerCountOption;

  cooldowns: Record<GameActionType, number> = {
    accelerate: 0,
    decelerate: 0,
    emergency: 0,
  };

  /** Total cooldown assigned by the latest trigger, for accurate HUD scaling. */
  cooldownTotals: Record<GameActionType, number> = {
    accelerate: ACTION_COOLDOWNS.accelerate,
    decelerate: ACTION_COOLDOWNS.decelerate,
    emergency: ACTION_COOLDOWNS.emergency,
  };

  /** Decaying visual acceleration (in G units) for camera lunge & hand strap swing */
  visualAccelGs = 0;
  cameraShake = 0;

  constructor(engine: PhysicsEngineType = 'rapier', passengerCount: PassengerCountOption = 20) {
    this.engine = engine;
    this.passengerCount = passengerCount;
  }

  reset(): void {
    this.score = 0;
    this.rage = 0;
    this.speedKmh = INITIAL_SPEED_KMH;
    this.totalKnockdowns = 0;
    this.maxChain = 0;
    this.isGameOver = false;
    this.cooldowns.accelerate = 0;
    this.cooldowns.decelerate = 0;
    this.cooldowns.emergency = 0;
    this.cooldownTotals.accelerate = ACTION_COOLDOWNS.accelerate;
    this.cooldownTotals.decelerate = ACTION_COOLDOWNS.decelerate;
    this.cooldownTotals.emergency = ACTION_COOLDOWNS.emergency;
    this.visualAccelGs = 0;
    this.cameraShake = 0;
  }

  canTrigger(action: GameActionType): boolean {
    return !this.isGameOver && this.cooldowns[action] <= 0.001;
  }

  private rejectedResult(action: GameActionType, charge: number): ActionTriggerResult {
    return {
      accepted: false,
      directionX: 0,
      forceRatio: 0,
      impulsePerKg: 0,
      cameraShake: 0,
      accelGs: 0,
      charge: normalizeActionCharge(action, charge),
      speedDeltaKmh: 0,
      cooldownSeconds: this.cooldowns[action],
      rageCost: 0,
    };
  }

  private beginCooldown(action: GameActionType, charge: number): number {
    const cooldown = cooldownForAction(action, charge);
    this.cooldowns[action] = cooldown;
    this.cooldownTotals[action] = cooldown;
    return cooldown;
  }

  private applyRageCost(action: GameActionType, charge: number): number {
    const rageCost = rageCostForAction(action, charge);
    this.rage = Math.min(100, this.rage + rageCost);
    if (this.rage >= 100) this.isGameOver = true;
    return rageCost;
  }

  triggerAction(
    action: GameActionType,
    charge: number = DEFAULT_ACTION_CHARGE,
  ): ActionTriggerResult {
    const normalizedCharge = normalizeActionCharge(action, charge);
    if (!this.canTrigger(action)) return this.rejectedResult(action, normalizedCharge);

    if (action === 'accelerate') {
      const cooldownSeconds = this.beginCooldown(action, normalizedCharge);
      const rageCost = this.applyRageCost(action, normalizedCharge);
      const prevSpeed = this.speedKmh;
      const requestedDelta = actionSpeedDeltaKmh(action, normalizedCharge);
      const targetSpeed = Math.min(MAX_SPEED_KMH, prevSpeed + requestedDelta);
      const actualDelta = targetSpeed - prevSpeed;
      this.speedKmh = targetSpeed;

      // Near the speed cap the train can still lurch, but with less force
      // than the same charge at cruising speed.
      const capFactor = clamp(actualDelta / requestedDelta, 0.35, 1);
      const speedFactor = 0.62 + (this.speedKmh / MAX_SPEED_KMH) * 0.28;
      const forceRatio =
        (0.18 + 0.88 * Math.pow(normalizedCharge, 1.15)) * speedFactor * capFactor;
      const accelGs = (0.16 + 0.62 * Math.pow(normalizedCharge, 1.1)) * capFactor;
      const cameraShake = 0.06 + 0.3 * Math.pow(normalizedCharge, 1.2);
      this.visualAccelGs = accelGs;
      this.cameraShake = Math.max(this.cameraShake, cameraShake);

      return {
        accepted: true,
        directionX: -1, // Train accelerates +X -> passengers thrown backward -X
        forceRatio,
        impulsePerKg: (2.2 + 5.2 * Math.pow(normalizedCharge, 1.15)) * capFactor,
        cameraShake,
        accelGs,
        charge: normalizedCharge,
        speedDeltaKmh: actualDelta,
        cooldownSeconds,
        rageCost,
      };
    }

    if (action === 'decelerate') {
      const prevSpeed = this.speedKmh;
      if (prevSpeed < 3) {
        // A stopped train cannot throw anyone forward. Use only a short
        // anti-spam lockout and do not charge rage for the mistaken input.
        this.cooldowns[action] = 0.35;
        this.cooldownTotals[action] = 0.35;
        this.cameraShake = Math.max(this.cameraShake, 0.08);
        return {
          accepted: true,
          directionX: 1,
          forceRatio: 0.05,
          impulsePerKg: 0.6,
          cameraShake: 0.08,
          accelGs: -0.1,
          charge: normalizedCharge,
          speedDeltaKmh: 0,
          cooldownSeconds: 0.35,
          rageCost: 0,
          hint: '列車已停止，請先按住「加速」蓄力！',
        };
      }

      const cooldownSeconds = this.beginCooldown(action, normalizedCharge);
      const rageCost = this.applyRageCost(action, normalizedCharge);
      const requestedDrop = actionSpeedDeltaKmh(action, normalizedCharge);
      const nextSpeed = Math.max(0, prevSpeed - requestedDrop);
      const actualDrop = prevSpeed - nextSpeed;
      this.speedKmh = nextSpeed;

      const speedFactor = 0.72 + (prevSpeed / MAX_SPEED_KMH) * 0.28;
      const forceRatio =
        (0.2 + 0.92 * Math.pow(normalizedCharge, 1.15)) * speedFactor;
      const accelGs = -(0.18 + 0.78 * Math.pow(normalizedCharge, 1.1));
      const cameraShake = 0.08 + 0.38 * Math.pow(normalizedCharge, 1.2);
      this.visualAccelGs = accelGs;
      this.cameraShake = Math.max(this.cameraShake, cameraShake);

      return {
        accepted: true,
        directionX: 1, // Decelerate -> passengers thrown forward +X
        forceRatio,
        impulsePerKg: 2.5 + 5.8 * Math.pow(normalizedCharge, 1.15),
        cameraShake,
        accelGs,
        charge: normalizedCharge,
        speedDeltaKmh: -actualDrop,
        cooldownSeconds,
        rageCost,
      };
    }

    // Emergency stop remains an immediate panic button: no charging delay,
    // always the strongest forward throw, and the longest cooldown.
    const prevSpeed = this.speedKmh;
    if (prevSpeed < 3) {
      this.cooldowns[action] = 0.35;
      this.cooldownTotals[action] = 0.35;
      this.cameraShake = Math.max(this.cameraShake, 0.15);
      return {
        accepted: true,
        directionX: 1,
        forceRatio: 0.08,
        impulsePerKg: 0.8,
        cameraShake: 0.15,
        accelGs: -0.15,
        charge: 1,
        speedDeltaKmh: 0,
        cooldownSeconds: 0.35,
        rageCost: 0,
        hint: '列車已停止，請先按住「加速」蓄力再緊急煞車！',
      };
    }

    const cooldownSeconds = this.beginCooldown(action, 1);
    const rageCost = this.applyRageCost(action, 1);
    const nextSpeed = Math.max(0, prevSpeed - actionSpeedDeltaKmh(action, 1));
    const actualDrop = prevSpeed - nextSpeed;
    this.speedKmh = nextSpeed;

    // Emergency braking exerts maximum inertial force proportional to speed lost.
    const forceRatio = Math.min(
      1.45,
      (actualDrop / 42) * (0.85 + (prevSpeed / MAX_SPEED_KMH) * 0.55),
    );
    this.visualAccelGs = -1.45;
    this.cameraShake = 1.0;

    return {
      accepted: true,
      directionX: 1,
      forceRatio,
      impulsePerKg: 10.6,
      cameraShake: 1.0,
      accelGs: -1.45,
      charge: 1,
      speedDeltaKmh: -actualDrop,
      cooldownSeconds,
      rageCost,
    };
  }

  recordKnockdowns(directCount: number, chainCount: number, maxChainSeen: number): void {
    if (this.isGameOver) return;
    this.totalKnockdowns += directCount + chainCount;
    if (maxChainSeen > this.maxChain) {
      this.maxChain = maxChainSeen;
    }
    const burstRage = directCount * 1.6 + chainCount * 1.2;
    this.rage = Math.min(100, this.rage + burstRage);
    if (this.rage >= 100) {
      this.isGameOver = true;
    }
  }

  addScore(points: number): void {
    if (this.isGameOver) return;
    this.score += Math.max(0, Math.round(points));
  }

  stepTimers(dt: number, activeDownedCount: number): void {
    for (const key of Object.keys(this.cooldowns) as GameActionType[]) {
      if (this.cooldowns[key] > 0) {
        this.cooldowns[key] = Math.max(0, this.cooldowns[key] - dt);
      }
    }

    this.visualAccelGs *= Math.exp(-3.8 * dt);
    this.cameraShake = Math.max(0, this.cameraShake - dt * 2.4);

    if (this.isGameOver) return;

    // Rage builds faster with more passengers currently down, decays slowly over time
    const rageGain = activeDownedCount * 1.55 * dt;
    const rageDecay = 2.4 * dt;
    this.rage = Math.min(100, Math.max(0, this.rage + rageGain - rageDecay));

    if (this.rage >= 100) {
      this.isGameOver = true;
    }
  }

  getSnapshot(
    fps: number,
    physicsStepMs: number,
    activeRagdolls: number,
    queuedRagdolls: number,
  ): GameStats {
    return {
      score: this.score,
      rage: this.rage,
      speedKmh: this.speedKmh,
      fps,
      physicsStepMs,
      engine: this.engine,
      passengerCount: this.passengerCount,
      totalKnockdowns: this.totalKnockdowns,
      activeRagdolls,
      queuedRagdolls,
      maxChain: this.maxChain,
      isGameOver: this.isGameOver,
    };
  }
}
