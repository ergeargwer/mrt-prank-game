import * as THREE from 'three';
import { GameLogic, chargeFromHoldSeconds } from './game/GameLogic';
import { PassengerManager } from './passengers/PassengerManager';
import { createPhysicsWorld, parseEngineFromUrl, type PhysicsWorld } from './physics';
import { createMrtScene } from './scene/MrtScene';
import './style.css';
import type {
  GameActionType,
  PassengerCountOption,
  PhysicsEngineType,
  Vec3,
} from './types';
import { HudOverlay, type ChargeHudState } from './ui/HudOverlay';

async function bootstrap() {
  const appEl = document.getElementById('app');
  if (!appEl) throw new Error('Missing #app element');

  const initialEngine = parseEngineFromUrl();
  const initialCount: PassengerCountOption = 18;

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  appEl.appendChild(renderer.domElement);

  const mrtScene = createMrtScene();

  const onResize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    mrtScene.camera.aspect = w / Math.max(1, h);
    mrtScene.camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  };
  window.addEventListener('resize', onResize);
  onResize();

  const game = new GameLogic(initialEngine, initialCount);

  const buildWorld = async (engine: PhysicsEngineType): Promise<PhysicsWorld> => {
    const world = await createPhysicsWorld(engine);
    try {
      for (const col of mrtScene.staticColliders) {
        world.createStaticBox(col);
      }
    } catch (err) {
      world.dispose();
      throw err;
    }
    return world;
  };

  let physicsWorld: PhysicsWorld;
  let startupWarning: string | null = null;
  try {
    physicsWorld = await buildWorld(initialEngine);
  } catch (err) {
    // 指定引擎啟動失敗時退回另一引擎，不黑屏。
    const fallbackEngine: PhysicsEngineType = initialEngine === 'jolt' ? 'rapier' : 'jolt';
    console.error(`Failed to start ${initialEngine}, falling back to ${fallbackEngine}:`, err);
    physicsWorld = await buildWorld(fallbackEngine);
    game.engine = fallbackEngine;
    startupWarning = `${initialEngine.toUpperCase()} 啟動失敗，已改用 ${fallbackEngine.toUpperCase()}`;
    const url = new URL(window.location.href);
    url.searchParams.set('engine', fallbackEngine);
    window.history.replaceState({}, '', url.toString());
  }

  const passengerManager = new PassengerManager(physicsWorld);
  mrtScene.scene.add(passengerManager.rootGroup);
  passengerManager.spawnPassengers(initialCount);

  let switchingEngine = false;

  const projectToScreen = (pos: Vec3): { x: number; y: number } => {
    const v = new THREE.Vector3(pos.x, pos.y, pos.z);
    v.project(mrtScene.camera);
    return {
      x: (v.x * 0.5 + 0.5) * window.innerWidth,
      y: (-v.y * 0.5 + 0.5) * window.innerHeight,
    };
  };

  const triggerAction = (action: GameActionType, charge: number) => {
    if (switchingEngine) return;
    const res = game.triggerAction(action, charge);
    if (!res.accepted) return;

    if (res.hint) {
      hud.showToast(res.hint, 1.8);
      return;
    }

    const { newlyKnocked } = passengerManager.applyTrainInertialEvent(
      res.forceRatio,
      res.directionX,
      res.impulsePerKg,
    );
    game.recordKnockdowns(newlyKnocked, 0, 0);
  };

  // One charge at a time across keyboard + touch. Emergency is immediate and
  // may interrupt (cancel) an in-progress accel/decel charge.
  let activeCharge: {
    action: Exclude<GameActionType, 'emergency'>;
    sourceId: string;
    startedAtMs: number;
  } | null = null;

  const currentChargeState = (nowMs = performance.now()): ChargeHudState | null => {
    if (!activeCharge) return null;
    const holdSeconds = Math.max(0, (nowMs - activeCharge.startedAtMs) / 1000);
    return {
      action: activeCharge.action,
      holdSeconds,
      charge: chargeFromHoldSeconds(holdSeconds),
    };
  };

  const cancelCharge = (action?: GameActionType, sourceId?: string) => {
    if (!activeCharge) return;
    if (action && activeCharge.action !== action) return;
    if (sourceId && activeCharge.sourceId !== sourceId) return;
    activeCharge = null;
  };

  const handleActionPress = (action: GameActionType, sourceId: string) => {
    if (switchingEngine || game.isGameOver) return;

    if (action === 'emergency') {
      cancelCharge();
      triggerAction(action, 1);
      return;
    }

    if (activeCharge || !game.canTrigger(action)) return;
    activeCharge = { action, sourceId, startedAtMs: performance.now() };
  };

  const handleActionRelease = (action: GameActionType, sourceId: string) => {
    if (action === 'emergency' || !activeCharge) return;
    if (activeCharge.action !== action || activeCharge.sourceId !== sourceId) return;

    const state = currentChargeState();
    activeCharge = null;
    if (state && !switchingEngine && !game.isGameOver) {
      triggerAction(action, state.charge);
    }
  };

  const hud = new HudOverlay(appEl, {
    onActionPress: handleActionPress,
    onActionRelease: handleActionRelease,
    onActionCancel: (action, sourceId) => cancelCharge(action, sourceId),
    onSwitchEngine: async (nextEngine: PhysicsEngineType) => {
      if (switchingEngine || nextEngine === game.engine) return;
      cancelCharge();
      switchingEngine = true;
      hud.showToast(`正在切換物理引擎至 ${nextEngine.toUpperCase()}...`, 2.0);

      try {
        // 先完整建置新引擎，成功後才銷毀舊引擎；
        // 失敗時舊引擎與乘客保持原狀，遊戲可繼續，不黑屏。
        const nextWorld = await buildWorld(nextEngine);

        passengerManager.clear();
        physicsWorld.dispose();
        physicsWorld = nextWorld;

        game.engine = nextEngine;
        game.reset();
        passengerManager.setPhysicsWorld(physicsWorld);
        passengerManager.spawnPassengers(game.passengerCount);

        const nextUrl = new URL(window.location.href);
        nextUrl.searchParams.set('engine', nextEngine);
        window.history.replaceState({}, '', nextUrl.toString());
        hud.showToast(`已切換為 ${physicsWorld.displayName}`, 1.8);
      } catch (err) {
        console.error('Failed to switch physics engine:', err);
        const detail = err instanceof Error ? err.message : String(err);
        hud.showToast(
          `物理引擎切換失敗，維持 ${game.engine.toUpperCase()}：${detail}`,
          4.0,
        );
      } finally {
        switchingEngine = false;
      }
    },
    onChangePassengerCount: (count: PassengerCountOption) => {
      if (switchingEngine || count === game.passengerCount) return;
      cancelCharge();
      game.passengerCount = count;
      game.reset();
      passengerManager.spawnPassengers(count);
      hud.showToast(`已調整乘客人數為 ${count} 人`, 1.5);
    },
    onRestart: () => {
      cancelCharge();
      game.reset();
      passengerManager.spawnPassengers(game.passengerCount);
    },
  });

  if (startupWarning) {
    hud.showToast(startupWarning, 4.0);
  }

  // Keyboard: hold A/D or arrows to charge, release to trigger.
  // Space remains an immediate emergency stop.
  const keyboardAction = (code: string): GameActionType | null => {
    if (code === 'Space') return 'emergency';
    if (code === 'ArrowRight' || code === 'KeyD') return 'accelerate';
    if (code === 'ArrowLeft' || code === 'KeyA') return 'decelerate';
    return null;
  };

  window.addEventListener('keydown', (e) => {
    const action = keyboardAction(e.code);
    if (!action) return;
    e.preventDefault();
    if (e.repeat) return;
    handleActionPress(action, `key:${e.code}`);
  });

  window.addEventListener('keyup', (e) => {
    const action = keyboardAction(e.code);
    if (!action) return;
    e.preventDefault();
    handleActionRelease(action, `key:${e.code}`);
  });

  window.addEventListener('blur', () => cancelCharge());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) cancelCharge();
  });

  // Main Loop with smoothed FPS & physics step ms telemetry
  let lastTime = performance.now();
  let fpsSmoothed = 60;
  let stepMsSmoothed = 0;

  const tick = (now: number) => {
    requestAnimationFrame(tick);

    const rawDt = (now - lastTime) / 1000;
    lastTime = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

    const instFps = 1 / Math.max(rawDt, 0.001);
    fpsSmoothed = fpsSmoothed * 0.9 + instFps * 0.1;

    if (!switchingEngine) {
      const swayZ = game.visualAccelGs;
      passengerManager.updatePreStep(dt, swayZ, mrtScene.strapAngle);

      const stepMs = physicsWorld.step(dt);
      stepMsSmoothed = stepMsSmoothed * 0.85 + stepMs * 0.15;

      const { scoreEvents, chainKnockdowns } = passengerManager.updatePostStep(dt);

      let maxChainSeen = 0;
      for (const ev of scoreEvents) {
        game.addScore(ev.points);
        const screen = projectToScreen(ev.worldPos);
        const bonus =
          ev.scoreMultiplier > 1 ? ` 難度x${ev.scoreMultiplier}` : '';
        const label =
          ev.chainMultiplier > 1
            ? `連鎖 x${ev.chainMultiplier}!${bonus} +${ev.points}`
            : `+${ev.points}${bonus}`;
        hud.spawnFloatingText(screen.x, screen.y, label, ev.chainMultiplier > 1);
        if (ev.chainMultiplier > 1) {
          maxChainSeen = Math.max(maxChainSeen, Math.round(Math.log2(ev.chainMultiplier)));
        }
      }

      if (chainKnockdowns > 0) {
        game.recordKnockdowns(0, chainKnockdowns, Math.max(1, maxChainSeen));
      }

      const activeDowned =
        passengerManager.getActiveRagdollCount() + passengerManager.getQueuedCount();
      game.stepTimers(dt, activeDowned);
    }

    mrtScene.update(dt, game.speedKmh, game.visualAccelGs, game.cameraShake);
    renderer.render(mrtScene.scene, mrtScene.camera);

    const snapshot = game.getSnapshot(
      fpsSmoothed,
      stepMsSmoothed,
      passengerManager.getActiveRagdollCount(),
      passengerManager.getQueuedCount(),
    );
    if (switchingEngine || game.isGameOver) cancelCharge();
    hud.update(snapshot, game.cooldowns, game.cooldownTotals, dt, currentChargeState(now));
  };

  requestAnimationFrame(tick);
}

bootstrap().catch((err) => {
  console.error('Bootstrap error:', err);
  const appEl = document.getElementById('app');
  if (appEl) {
    appEl.innerHTML = `<pre style="color:#f87171;padding:24px;">啟動失敗: ${String(err)}</pre>`;
  }
});
