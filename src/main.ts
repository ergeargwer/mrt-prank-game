import * as THREE from 'three';
import { GameLogic } from './game/GameLogic';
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
import { HudOverlay, leverAction, type LeverNotch, type StationHudState } from './ui/HudOverlay';
import {
  DEDICATED_VOICE_CLIPS,
  SoundEngine,
  shouldScream,
} from './audio/SoundEngine';
import {
  planExchange,
  StationJourney,
  type ExchangePlan,
} from './game/Stations';
import { doorSideForStation, routeDisplayState, type DoorSide } from './game/RouteDisplay';
import {
  araPassengerForIndex,
  PASSENGER_POOL_SIZE,
  preloadAraModel,
  WIFE_POOL_ID,
} from './passengers/AraPassenger';

async function bootstrap() {
  const appEl = document.getElementById('app');
  if (!appEl) throw new Error('Missing #app element');

  const initialEngine = parseEngineFromUrl();
  const initialCount: PassengerCountOption = 28; // 板橋尖峰起步

  const urlParams = new URLSearchParams(window.location.search);
  const lowFx = urlParams.has('lowfx');
  // Density cap for weaker devices: ?max=24..40 (default 40 rush hour).
  const maxParam = Number(urlParams.get('max'));
  const MAX_ONBOARD_CAP =
    Number.isFinite(maxParam) && maxParam >= 18 ? Math.min(40, Math.round(maxParam)) : 40;
  const TIME_SCALE = Math.min(60, Math.max(1, Number(urlParams.get('ts')) || 1));
  const renderer = new THREE.WebGLRenderer({ antialias: !lowFx, powerPreference: 'high-performance' });
  renderer.setPixelRatio(lowFx ? 1 : Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = !lowFx;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  appEl.appendChild(renderer.domElement);

  const mrtScene = createMrtScene();

  const onResize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const aspect = w / Math.max(1, h);
    mrtScene.camera.aspect = aspect;
    // Keep the 16:9 design horizontal field of view on narrower screens
    // (e.g. iPad 4:3) so the door-top route maps at x = ±3.9 stay in frame.
    const DESIGN_ASPECT = 16 / 9;
    mrtScene.camera.fov = aspect >= DESIGN_ASPECT
      ? 42
      : Math.min(62, (2 * Math.atan(Math.tan((42 / 2) * Math.PI / 180) * DESIGN_ASPECT / aspect)) * 180 / Math.PI);
    mrtScene.camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  };
  window.addEventListener('resize', onResize);
  onResize();

  const game = new GameLogic(initialEngine, initialCount);

  // Procedural sound effects; AudioContext unlocks on first interaction.
  const sound = new SoundEngine();
  const unlockSound = () => sound.unlockFromGesture();
  window.addEventListener('pointerdown', unlockSound);
  window.addEventListener('keydown', unlockSound);
  window.addEventListener('touchstart', unlockSound, { passive: true });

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

  // ---- 板南線逐站過關 journey ----
  const journey = new StationJourney();
  let arrivalDirection: 1 | -1 | undefined;
  let arrivalDoorSide: DoorSide | undefined;
  const segParam = Number(new URLSearchParams(window.location.search).get('seg'));
  const SEGMENT_SECONDS = Number.isFinite(segParam) && segParam >= 4 ? segParam : 26;
  const PHASE_SECONDS = {
    arriving: 3.2,
    doorsOpening: 1.0,
    doorsClosing: 1.0,
    departing: 2.6,
  } as const;
  let phaseTimer = 0;
  let dwellTimer = 0;
  let chatTimer = 0;
  let nextChatAt = 14 + Math.random() * 14;
  let pendingPlan: ExchangePlan | null = null;
  let recentAlighted: number[][] = [];
  const exchangeLog: Array<Record<string, unknown>> = [];

  const planNextExchange = () => {
    pendingPlan = planExchange({
      stationIndex: journey.nextStationIndex,
      onboardIds: passengerManager.getOnboardPoolIds(),
      poolSize: PASSENGER_POOL_SIZE,
      recentAlightedIds: recentAlighted.flat(),
      rideStations: passengerManager.getRideStations(),
      protectedId: WIFE_POOL_ID,
      maxOnboard: MAX_ONBOARD_CAP,
    });
    // Prefetch next station's announcement recording during the run.
    sound.prefetchAnnouncement(journey.nextStationIndex);
    // Prefetch boarding models during the run (never load all 170).
    for (const id of pendingPlan.boardIds) {
      const spec = araPassengerForIndex(id);
      if (spec) preloadAraModel(spec.modelFile);
    }
  };

  const refreshStationSigns = () => {
    mrtScene.setRouteDisplay(routeDisplayState({
      stationIndex: journey.stationIndex,
      direction: journey.direction,
      phase: journey.phase,
      arrivalDirection,
      arrivalDoorSide,
    }));
  };

  const resetJourney = () => {
    journey.reset();
    arrivalDirection = undefined;
    arrivalDoorSide = undefined;
    phaseTimer = 0;
    dwellTimer = 0;
    recentAlighted = [];
    mrtScene.setDoorOpen01(0);
    mrtScene.setPlatformVisible(false);
    planNextExchange();
    refreshStationSigns();
  };
  resetJourney();

  const beginArriving = () => {
    if (journey.phase !== 'running') return;
    const target = journey.nextStationIndex;
    arrivalDirection = journey.direction;
    arrivalDoorSide = doorSideForStation(target, arrivalDirection);
    journey.phase = 'arriving';
    phaseTimer = 0;
    sound.arriving(journey.nextStationIndex);
    sound.brakeSqueal(0.45);
    journey.arriveNext();
    mrtScene.setPlatformVisible(true);
    refreshStationSigns();
  };

  const stepJourney = (dt: number) => {
    phaseTimer += dt;
    switch (journey.phase) {
      case 'running': {
        // Ambient passenger mutters while running.
        chatTimer += dt;
        if (chatTimer >= nextChatAt) {
          chatTimer = 0;
          nextChatAt = 16 + Math.random() * 16;
          if (Math.random() < 0.65) {
            const chat = sound.categoryVoice('chat', undefined, 14000);
            if (chat) {
              hud.spawnSpeechBubble(
                window.innerWidth * (0.3 + Math.random() * 0.4),
                window.innerHeight * 0.48, chat.text, 'apology', chat.translation);
            }
          }
        }
        if (phaseTimer >= SEGMENT_SECONDS) beginArriving();
        break;
      }
      case 'arriving': {
        const t = Math.min(1, phaseTimer / PHASE_SECONDS.arriving);
        game.speedKmh *= Math.max(0, 1 - dt * 1.4);
        if (t >= 1) {
          game.speedKmh = 0;
          journey.phase = 'doorsOpening';
          phaseTimer = 0;
          sound.doorOpen();
          refreshStationSigns();
        }
        break;
      }
      case 'doorsOpening': {
        const t = Math.min(1, phaseTimer / PHASE_SECONDS.doorsOpening);
        mrtScene.setDoorOpen01(t);
        if (t >= 1) {
          journey.phase = 'dwelling';
          phaseTimer = 0;
          dwellTimer = 0;
          refreshStationSigns();
          if (pendingPlan) {
            passengerManager.beginExchange(pendingPlan);
            // Boarding/alighting squeeze: excuse-me voices.
            if (pendingPlan.boardIds.length + pendingPlan.alightIds.length >= 3
              && Math.random() < 0.75) {
              const excuse = sound.categoryVoice('excuse', undefined, 8000, 0.9);
              if (excuse) {
                window.setTimeout(() => hud.spawnSpeechBubble(
                  window.innerWidth * (0.25 + Math.random() * 0.5),
                  window.innerHeight * 0.5, excuse.text, 'apology', excuse.translation), 900);
              }
            }
            recentAlighted.push(pendingPlan.alightIds);
            if (recentAlighted.length > 3) recentAlighted.shift();
            exchangeLog.push({
              level: journey.level,
              station: journey.station.name,
              alight: pendingPlan.alightIds.length,
              board: pendingPlan.boardIds.length,
              onboardBefore: pendingPlan.onboardBefore,
              onboardAfter: pendingPlan.onboardAfter,
              alightIds: pendingPlan.alightIds,
              boardIds: pendingPlan.boardIds,
            });
            hud.showToast(
              `第 ${journey.level} 關・${journey.station.name}：下車 ${pendingPlan.alightIds.length} 人、上車 ${pendingPlan.boardIds.length} 人`,
              3.2,
            );
            pendingPlan = null;
          }
        }
        break;
      }
      case 'dwelling':
        dwellTimer += dt;
        if (dwellTimer >= 4 && !passengerManager.isExchanging()) {
          journey.phase = 'doorsClosing';
          phaseTimer = 0;
          sound.doorCloseWarning();
          refreshStationSigns();
        }
        break;
      case 'doorsClosing': {
        const t = Math.min(1, phaseTimer / PHASE_SECONDS.doorsClosing);
        mrtScene.setDoorOpen01(1 - t);
        if (t >= 1) {
          journey.phase = 'departing';
          phaseTimer = 0;
          sound.departing();
          mrtScene.setPlatformVisible(false);
          planNextExchange();
          refreshStationSigns();
        }
        break;
      }
      case 'departing': {
        const t = Math.min(1, phaseTimer / PHASE_SECONDS.departing);
        game.speedKmh = 45 * t * t;
        if (t >= 1) {
          game.speedKmh = 45;
          journey.phase = 'running';
          phaseTimer = 0;
          refreshStationSigns();
        }
        break;
      }
    }
  };

  const stationHudState = (): StationHudState => {
    const phaseLabel =
      journey.phase === 'running'
        ? `行駛中・${Math.max(0, Math.ceil(SEGMENT_SECONDS - phaseTimer))} 秒後進站`
        : journey.phase === 'arriving'
          ? `${journey.station.name} 進站中`
          : journey.phase === 'doorsOpening'
            ? '車門開啟'
            : journey.phase === 'dwelling'
              ? `${journey.station.name} 停站上下車`
              : journey.phase === 'doorsClosing'
                ? '車門關閉'
                : '發車中';
    const progress01 =
      journey.phase === 'running'
        ? phaseTimer / SEGMENT_SECONDS
        : journey.phase === 'dwelling'
          ? Math.min(1, dwellTimer / 8)
          : Math.min(
              1,
              phaseTimer /
                (PHASE_SECONDS[journey.phase as keyof typeof PHASE_SECONDS] ?? 1),
            );
    return {
      level: journey.level,
      stationName: journey.station.name,
      nextStationName: journey.nextStation.name,
      phaseLabel,
      onboard: passengerManager.getOnboardCount(),
      progress01,
      actionsEnabled: journey.phase === 'running',
    };
  };

  let switchingEngine = false;

  const projectToScreen = (pos: Vec3): { x: number; y: number } => {
    const v = new THREE.Vector3(pos.x, pos.y, pos.z);
    v.project(mrtScene.camera);
    return {
      x: (v.x * 0.5 + 0.5) * window.innerWidth,
      y: (-v.y * 0.5 + 0.5) * window.innerHeight,
    };
  };

  // Driver-blame complaint after hard braking: a pool4 idea
  // character aboard complains in their own dedicated line with
  // priority (65% when one is aboard), else a generic driver line.
  // The returned text is shown as the subtitle bubble.
  const blameVoice = (throttleMs: number, delaySec: number) => {
    const dedicatedLabels = passengerManager
      .getOnboardPoolIds()
      .map((id) => araPassengerForIndex(id)?.label ?? '')
      .filter((label) => label in DEDICATED_VOICE_CLIPS);
    if (dedicatedLabels.length > 0 && Math.random() < 0.65) {
      const label =
        dedicatedLabels[Math.floor(Math.random() * dedicatedLabels.length)];
      const dedicated = sound.dedicatedVoice(label, delaySec, throttleMs);
      if (dedicated) return dedicated;
    }
    return sound.categoryVoice('driver', undefined, throttleMs, delaySec);
  };

  const triggerAction = (action: GameActionType, charge: number) => {
    if (switchingEngine || journey.phase !== 'running') return;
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

    if (action === 'emergency') {
      sound.brakeSqueal(1);
      sound.scream(1);
      // Passengers blame the driver; a bad pile-up calls for help.
      const blame = blameVoice(9000, 1.3);
      if (blame) {
        window.setTimeout(() => hud.spawnSpeechBubble(
          window.innerWidth * (0.35 + Math.random() * 0.3),
          window.innerHeight * 0.42, blame.text, 'victim', blame.translation), 1300);
      }
      if (newlyKnocked >= 4) {
        const help = sound.categoryVoice('help', undefined, 15000, 2.6);
        if (help) {
          window.setTimeout(() => hud.spawnSpeechBubble(
            window.innerWidth * (0.3 + Math.random() * 0.4),
            window.innerHeight * 0.55, help.text, 'victim', help.translation), 2600);
        }
      }
    } else if (action === 'decelerate') {
      sound.brakeSqueal(res.charge);
      if (res.charge >= 0.75 && newlyKnocked >= 2) {
        const blame = blameVoice(12000, 1.1);
        if (blame) {
          window.setTimeout(() => hud.spawnSpeechBubble(
            window.innerWidth * (0.35 + Math.random() * 0.3),
            window.innerHeight * 0.42, blame.text, 'victim', blame.translation), 1100);
        }
      }
    } else {
      sound.accelSurge(res.charge);
    }
    if (shouldScream({ emergency: false, knocked: newlyKnocked })) {
      sound.scream(0.8);
    }
  };

  const hud = new HudOverlay(appEl, {
    onSwitchEngine: async (nextEngine: PhysicsEngineType) => {
      if (switchingEngine || nextEngine === game.engine) return;
      hud.resetLever();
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
        resetJourney();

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
      hud.resetLever();
      game.passengerCount = count;
      game.reset();
      passengerManager.spawnPassengers(count);
      resetJourney();
      hud.showToast(`已調整乘客人數為 ${count} 人`, 1.5);
    },
    onSkipToStation: () => beginArriving(),
    sound: {
      initialMuted: sound.muted,
      initialVolume: sound.volume,
      onMutedChange: (muted) => {
        sound.unlockFromGesture();
        sound.setMuted(muted);
        if (!muted) sound.leverClick('N');
      },
      onVolumeChange: (volume) => {
        sound.unlockFromGesture();
        sound.setVolume(volume);
      },
      onTestVoice: () => {
        sound.unlockFromGesture();
        sound.testVoice();
      },
    },
  });

  if (startupWarning) {
    hud.showToast(startupWarning, 4.0);
  }

  // Keyboard: D/→ push lever toward P4, A/← pull toward EB, Space = EB,
  // N = back to neutral. The lever notch then pulses impulses (see tick).
  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    if (e.code === 'ArrowRight' || e.code === 'KeyD' || e.code === 'ArrowUp' || e.code === 'KeyW') {
      e.preventDefault();
      hud.stepLever(-1);
    } else if (e.code === 'ArrowLeft' || e.code === 'KeyA' || e.code === 'ArrowDown' || e.code === 'KeyS') {
      e.preventDefault();
      hud.stepLever(1);
    } else if (e.code === 'Space') {
      e.preventDefault();
      hud.setLeverNotch('EB');
    } else if (e.code === 'KeyN') {
      hud.setLeverNotch('N');
    }
  });

  // Lever pulses: while the lever sits in a P/B notch, fire impulses
  // gated by the existing per-action cooldowns; EB fires once per entry.
  let lastLeverNotch: LeverNotch = 'N';
  const stepLeverPulses = () => {
    const notch = hud.leverNotch;
    if (notch !== lastLeverNotch) sound.leverClick(notch);
    if (journey.phase !== 'running' || switchingEngine) {
      lastLeverNotch = notch;
      return;
    }
    const action = leverAction(notch);
    if (action === 'emergency') {
      if (lastLeverNotch !== 'EB') triggerAction('emergency', 1);
    } else if (action && game.canTrigger(action)) {
      triggerAction(action, hud.leverCharge());
    }
    lastLeverNotch = notch;
  };

  // Main Loop with smoothed FPS & physics step ms telemetry
  let lastTime = performance.now();
  let fpsSmoothed = 60;
  let stepMsSmoothed = 0;
  // Perf guard for rush-hour density (39 people ~485k tris): if FPS
  // stays low, step the pixel ratio down (2 -> 1.5 -> 1).
  let pixelRatioStep = 0;
  let lowFpsFrames = 0;

  const tick = (now: number) => {
    requestAnimationFrame(tick);

    const rawDt = (now - lastTime) / 1000;
    lastTime = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

    const instFps = 1 / Math.max(rawDt, 0.001);
    fpsSmoothed = fpsSmoothed * 0.9 + instFps * 0.1;
    if (!lowFx && TIME_SCALE === 1 && fpsSmoothed < 28) {
      lowFpsFrames += 1;
      if (lowFpsFrames > 180 && pixelRatioStep < 2) {
        pixelRatioStep += 1;
        lowFpsFrames = 0;
        renderer.setPixelRatio([Math.min(window.devicePixelRatio, 2), 1.5, 1][pixelRatioStep]);
        onResize();
      }
    } else {
      lowFpsFrames = 0;
    }

    // ?ts=N time acceleration (headless verification on slow GPUs):
    // run N fixed substeps per rendered frame.
    const substeps = TIME_SCALE;
    for (let sub = 0; sub < substeps; sub++) {
      if (!switchingEngine) {
        const swayZ = game.visualAccelGs;
        passengerManager.updatePreStep(dt, swayZ, mrtScene.strapAngle);

        const stepMs = physicsWorld.step(dt);
        stepMsSmoothed = stepMsSmoothed * 0.85 + stepMs * 0.15;

        const { scoreEvents, chainKnockdowns, collisionEvents } =
          passengerManager.updatePostStep(dt);

        // Falling passenger bumped someone: apology + scolding voices
        // with subtitle bubbles (throttled inside SoundEngine).
        if (collisionEvents.length > 0) {
          const ev0 = collisionEvents[0];
          const lines = sound.collisionVoices({
            victim: { label: ev0.victimLabel, ageYears: ev0.victimAgeYears },
            striker: { label: ev0.strikerLabel, ageYears: ev0.strikerAgeYears },
          });
          if (lines) {
            const ev = ev0;
            const screen = projectToScreen(ev.worldPos);
            hud.spawnSpeechBubble(screen.x, screen.y, lines.victim, 'victim', lines.victimTranslation);
            window.setTimeout(
              () => hud.spawnSpeechBubble(screen.x - 46, screen.y + 34, lines.apology, 'apology', lines.apologyTranslation),
              650,
            );
          }
        }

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
          if (shouldScream({ emergency: false, knocked: chainKnockdowns })) {
            sound.scream(0.8);
          }
        }

        const activeDowned =
          passengerManager.getActiveRagdollCount() + passengerManager.getQueuedCount();
        void activeDowned;
        game.stepTimers(dt);
        stepJourney(dt);
        stepLeverPulses();
      }

    }

    sound.updateAmbient(game.speedKmh);
    mrtScene.update(dt * TIME_SCALE, game.speedKmh, game.visualAccelGs, game.cameraShake);
    renderer.render(mrtScene.scene, mrtScene.camera);

    const snapshot = game.getSnapshot(
      fpsSmoothed,
      stepMsSmoothed,
      passengerManager.getActiveRagdollCount(),
      passengerManager.getQueuedCount(),
    );
    hud.update(
      snapshot,
      game.cooldowns,
      game.cooldownTotals,
      dt * TIME_SCALE,
      stationHudState(),
    );
  };

  // Headless verification hook (station flow / exchange log / draw calls).
  (window as unknown as { __mrt: unknown }).__mrt = {
    journey,
    game,
    mrtScene,
    passengerManager,
    poolSize: PASSENGER_POOL_SIZE,
    dedicatedVoiceLabels: Object.keys(DEDICATED_VOICE_CLIPS),
    exchangeLog,
    skipToStation: beginArriving,
    hud,
    sound,
    phaseTimer: () => phaseTimer,
    segSeconds: SEGMENT_SECONDS,
    adDesignIds: () => mrtScene.adDesignIds(),
    refreshAds: () => mrtScene.refreshAds(),
    drawCalls: () => renderer.info.render.calls,
    triangles: () => renderer.info.render.triangles,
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
