import type {
  GameActionType,
  GameStats,
  PassengerCountOption,
  PhysicsEngineType,
} from '../types';

export const ACTION_COOLDOWNS: Record<GameActionType, number> = {
  accelerate: 1.2,
  decelerate: 1.2,
  emergency: 3.0,
};

export const INITIAL_SPEED_KMH = 45;
export const MAX_SPEED_KMH = 95;

export interface ActionTriggerResult {
  accepted: boolean;
  directionX: number; // -1 backward, +1 forward
  forceRatio: number;
  impulsePerKg: number;
  cameraShake: number;
  accelGs: number;
  hint?: string;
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

  /** Decaying visual acceleration (in G units) for camera lunge & hand strap swing */
  visualAccelGs = 0;
  cameraShake = 0;

  constructor(engine: PhysicsEngineType = 'rapier', passengerCount: PassengerCountOption = 18) {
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
    this.visualAccelGs = 0;
    this.cameraShake = 0;
  }

  canTrigger(action: GameActionType): boolean {
    return !this.isGameOver && this.cooldowns[action] <= 0.001;
  }

  triggerAction(action: GameActionType): ActionTriggerResult {
    if (!this.canTrigger(action)) {
      return {
        accepted: false,
        directionX: 0,
        forceRatio: 0,
        impulsePerKg: 0,
        cameraShake: 0,
        accelGs: 0,
      };
    }

    this.cooldowns[action] = ACTION_COOLDOWNS[action];

    if (action === 'accelerate') {
      const prevSpeed = this.speedKmh;
      const targetSpeed = Math.min(MAX_SPEED_KMH, prevSpeed + 28);
      const delta = Math.max(8, targetSpeed - prevSpeed);
      this.speedKmh = targetSpeed;

      const speedFactor = 0.56 + (this.speedKmh / MAX_SPEED_KMH) * 0.34;
      const forceRatio = (delta / 28) * speedFactor;
      this.visualAccelGs = 0.65;
      this.cameraShake = Math.max(this.cameraShake, 0.22);

      return {
        accepted: true,
        directionX: -1, // Train accelerates +X -> passengers thrown backward -X
        forceRatio,
        impulsePerKg: 5.8,
        cameraShake: 0.22,
        accelGs: 0.65,
      };
    }

    if (action === 'decelerate') {
      const prevSpeed = this.speedKmh;
      if (prevSpeed < 3) {
        this.cameraShake = Math.max(this.cameraShake, 0.08);
        return {
          accepted: true,
          directionX: 1,
          forceRatio: 0.05,
          impulsePerKg: 0.6,
          cameraShake: 0.08,
          accelGs: -0.1,
          hint: '列車已停止，請先按「加速」！',
        };
      }

      const nextSpeed = Math.max(0, prevSpeed - 32);
      const actualDrop = prevSpeed - nextSpeed;
      this.speedKmh = nextSpeed;

      const forceRatio = (actualDrop / 32) * (0.58 + (prevSpeed / MAX_SPEED_KMH) * 0.38);
      this.visualAccelGs = -0.82;
      this.cameraShake = Math.max(this.cameraShake, 0.34);

      return {
        accepted: true,
        directionX: 1, // Decelerate -> passengers thrown forward +X
        forceRatio,
        impulsePerKg: 6.5,
        cameraShake: 0.34,
        accelGs: -0.82,
      };
    }

    // Emergency Stop
    const prevSpeed = this.speedKmh;
    if (prevSpeed < 3) {
      this.cameraShake = Math.max(this.cameraShake, 0.15);
      return {
        accepted: true,
        directionX: 1,
        forceRatio: 0.08,
        impulsePerKg: 0.8,
        cameraShake: 0.15,
        accelGs: -0.15,
        hint: '列車已停止，請先按「加速」再緊急煞車！',
      };
    }

    const nextSpeed = Math.max(0, prevSpeed - 72);
    const actualDrop = prevSpeed - nextSpeed;
    this.speedKmh = nextSpeed;

    // Emergency braking exerts maximum inertial force proportional to speed lost
    const forceRatio = Math.min(1.45, (actualDrop / 42) * (0.85 + (prevSpeed / MAX_SPEED_KMH) * 0.55));
    this.visualAccelGs = -1.45;
    this.cameraShake = 1.0;

    return {
      accepted: true,
      directionX: 1,
      forceRatio,
      impulsePerKg: 10.6,
      cameraShake: 1.0,
      accelGs: -1.45,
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
