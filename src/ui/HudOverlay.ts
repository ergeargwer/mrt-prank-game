import type {
  GameActionType,
  GameStats,
  PassengerCountOption,
  PhysicsEngineType,
} from '../types';
import { ACTION_COOLDOWNS } from '../game/GameLogic';

export interface HudCallbacks {
  onAction: (action: GameActionType) => void;
  onSwitchEngine: (engine: PhysicsEngineType) => void;
  onChangePassengerCount: (count: PassengerCountOption) => void;
  onRestart: () => void;
}

export class HudOverlay {
  private readonly root: HTMLElement;
  private readonly floatingLayer: HTMLElement;
  private readonly scoreEl: HTMLElement;
  private readonly speedEl: HTMLElement;
  private readonly rageFillEl: HTMLElement;
  private readonly ragePctEl: HTMLElement;
  private readonly fpsEl: HTMLElement;
  private readonly physicsMsEl: HTMLElement;
  private readonly ragdollCapEl: HTMLElement;
  private readonly engineLabelEl: HTMLElement;
  private readonly engineBtnEl: HTMLButtonElement;
  private readonly countButtons: Map<PassengerCountOption, HTMLButtonElement> = new Map();
  private readonly actionButtons: Map<
    GameActionType,
    { btn: HTMLButtonElement; cdBar: HTMLElement; cdText: HTMLElement }
  > = new Map();

  private readonly gameOverModal: HTMLElement;
  private readonly goScoreEl: HTMLElement;
  private readonly goKnockdownsEl: HTMLElement;
  private readonly goMaxChainEl: HTMLElement;
  private readonly goEngineEl: HTMLElement;
  private readonly toastEl: HTMLElement;
  private toastTimer = 0;

  constructor(container: HTMLElement, callbacks: HudCallbacks) {
    this.root = document.createElement('div');
    this.root.className = 'hud-root';
    container.appendChild(this.root);

    this.floatingLayer = document.createElement('div');
    this.floatingLayer.className = 'floating-layer';
    this.root.appendChild(this.floatingLayer);

    // Top HUD Bar
    const topBar = document.createElement('header');
    topBar.className = 'hud-top';
    topBar.innerHTML = `
      <div class="hud-card score-card">
        <div class="label">SCORE 分數</div>
        <div class="value" id="hud-score">0</div>
      </div>

      <div class="hud-card rage-card">
        <div class="rage-header">
          <span class="label">PASSENGER RAGE 乘客怒氣值</span>
          <span class="rage-pct" id="hud-rage-pct">0%</span>
        </div>
        <div class="rage-track">
          <div class="rage-fill" id="hud-rage-fill"></div>
        </div>
      </div>

      <div class="hud-card speed-card">
        <div class="label">SPEED 車速</div>
        <div class="value"><span id="hud-speed">45</span> <small>km/h</small></div>
      </div>

      <div class="hud-card perf-card">
        <div class="perf-row">
          <span>FPS: <strong id="hud-fps">60</strong></span>
          <span>STEP: <strong id="hud-ms">0.0</strong> ms</span>
        </div>
        <div class="perf-row">
          <span>RAGDOLL: <strong id="hud-ragdolls">0/16</strong></span>
          <span>ENGINE: <strong id="hud-engine">Rapier</strong></span>
        </div>
      </div>

      <div class="hud-controls-top">
        <button class="pill-btn engine-btn" id="btn-switch-engine" type="button" title="切換物理引擎">
          切換引擎
        </button>
        <div class="count-group" role="group" aria-label="乘客數壓測">
          <button class="count-btn" data-count="12" type="button">12人</button>
          <button class="count-btn active" data-count="18" type="button">18人</button>
          <button class="count-btn" data-count="24" type="button">24人</button>
        </div>
      </div>
    `;
    this.root.appendChild(topBar);

    this.scoreEl = topBar.querySelector('#hud-score')!;
    this.speedEl = topBar.querySelector('#hud-speed')!;
    this.rageFillEl = topBar.querySelector('#hud-rage-fill')!;
    this.ragePctEl = topBar.querySelector('#hud-rage-pct')!;
    this.fpsEl = topBar.querySelector('#hud-fps')!;
    this.physicsMsEl = topBar.querySelector('#hud-ms')!;
    this.ragdollCapEl = topBar.querySelector('#hud-ragdolls')!;
    this.engineLabelEl = topBar.querySelector('#hud-engine')!;
    this.engineBtnEl = topBar.querySelector('#btn-switch-engine')!;

    this.toastEl = document.createElement('div');
    this.toastEl.className = 'hud-toast hidden';
    this.root.appendChild(this.toastEl);

    // Bottom 3 Big Action Buttons
    const bottomBar = document.createElement('footer');
    bottomBar.className = 'hud-bottom';

    const specs: Array<{
      action: GameActionType;
      title: string;
      sub: string;
      cls: string;
    }> = [
      { action: 'decelerate', title: '減速', sub: '向前傾倒 · A / ←', cls: 'btn-decel' },
      { action: 'emergency', title: '緊急停止', sub: '最強前飛 · Space', cls: 'btn-emerg' },
      { action: 'accelerate', title: '加速', sub: '向後傾倒 · D / →', cls: 'btn-accel' },
    ];

    for (const s of specs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `action-btn ${s.cls}`;
      btn.innerHTML = `
        <div class="cd-overlay"></div>
        <div class="btn-content">
          <span class="btn-title">${s.title}</span>
          <span class="btn-sub">${s.sub}</span>
        </div>
        <span class="cd-timer"></span>
      `;
      btn.addEventListener('click', () => callbacks.onAction(s.action));
      bottomBar.appendChild(btn);

      this.actionButtons.set(s.action, {
        btn,
        cdBar: btn.querySelector('.cd-overlay')!,
        cdText: btn.querySelector('.cd-timer')!,
      });
    }
    this.root.appendChild(bottomBar);

    // Game Over Modal
    this.gameOverModal = document.createElement('div');
    this.gameOverModal.className = 'gameover-backdrop hidden';
    this.gameOverModal.innerHTML = `
      <div class="gameover-card">
        <div class="go-badge">RAGE OVERLOAD · 乘客暴動！</div>
        <h2>車廂怒氣值爆表</h2>
        <div class="go-grid">
          <div class="go-stat">
            <span>總分 TOTAL SCORE</span>
            <strong id="go-score">0</strong>
          </div>
          <div class="go-stat">
            <span>倒地總人次 KNOCKDOWNS</span>
            <strong id="go-knockdowns">0</strong>
          </div>
          <div class="go-stat">
            <span>最大連鎖 MAX CHAIN</span>
            <strong id="go-chain">0</strong>
          </div>
          <div class="go-stat">
            <span>物理引擎 ENGINE</span>
            <strong id="go-engine">Rapier</strong>
          </div>
        </div>
        <button class="restart-btn" id="btn-restart" type="button">再玩一次 RESTART</button>
      </div>
    `;
    this.root.appendChild(this.gameOverModal);

    this.goScoreEl = this.gameOverModal.querySelector('#go-score')!;
    this.goKnockdownsEl = this.gameOverModal.querySelector('#go-knockdowns')!;
    this.goMaxChainEl = this.gameOverModal.querySelector('#go-chain')!;
    this.goEngineEl = this.gameOverModal.querySelector('#go-engine')!;

    this.gameOverModal.querySelector('#btn-restart')!.addEventListener('click', () => {
      callbacks.onRestart();
    });

    // Engine switch button
    let currentEngine: PhysicsEngineType = 'rapier';
    this.engineBtnEl.addEventListener('click', () => {
      const next: PhysicsEngineType = currentEngine === 'rapier' ? 'jolt' : 'rapier';
      callbacks.onSwitchEngine(next);
    });

    // Passenger count buttons
    topBar.querySelectorAll<HTMLButtonElement>('.count-btn').forEach((btn) => {
      const count = Number(btn.dataset.count) as PassengerCountOption;
      this.countButtons.set(count, btn);
      btn.addEventListener('click', () => {
        callbacks.onChangePassengerCount(count);
      });
    });

    // Store sync helper on instance
    this.syncCurrentEngine = (e: PhysicsEngineType) => {
      currentEngine = e;
    };
  }

  private syncCurrentEngine: (e: PhysicsEngineType) => void;

  showToast(message: string, durationSec = 2.0): void {
    this.toastEl.textContent = message;
    this.toastEl.classList.remove('hidden');
    this.toastTimer = durationSec;
  }

  spawnFloatingText(screenX: number, screenY: number, text: string, isChain: boolean): void {
    const el = document.createElement('div');
    el.className = isChain ? 'float-score chain' : 'float-score';
    el.textContent = text;
    el.style.left = `${screenX}px`;
    el.style.top = `${screenY}px`;
    this.floatingLayer.appendChild(el);
    window.setTimeout(() => {
      el.remove();
    }, 950);
  }

  update(
    stats: GameStats,
    cooldowns: Record<GameActionType, number>,
    dt: number,
  ): void {
    this.syncCurrentEngine(stats.engine);

    this.scoreEl.textContent = stats.score.toLocaleString();
    this.speedEl.textContent = Math.round(stats.speedKmh).toString();

    const ragePct = Math.round(stats.rage);
    this.ragePctEl.textContent = `${ragePct}%`;
    this.rageFillEl.style.width = `${Math.min(100, Math.max(0, stats.rage))}%`;
    this.rageFillEl.classList.toggle('danger', stats.rage >= 75);

    this.fpsEl.textContent = Math.round(stats.fps).toString();
    this.physicsMsEl.textContent = stats.physicsStepMs.toFixed(2);
    this.ragdollCapEl.textContent =
      stats.queuedRagdolls > 0
        ? `${stats.activeRagdolls}/16 (+${stats.queuedRagdolls})`
        : `${stats.activeRagdolls}/16`;

    const engineTitle = stats.engine === 'rapier' ? 'Rapier' : 'Jolt';
    this.engineLabelEl.textContent = engineTitle;
    this.engineBtnEl.textContent = `引擎: ${engineTitle} ⇄`;

    for (const [count, btn] of this.countButtons.entries()) {
      btn.classList.toggle('active', count === stats.passengerCount);
    }

    for (const [action, ui] of this.actionButtons.entries()) {
      const rem = cooldowns[action];
      const maxCd = ACTION_COOLDOWNS[action];
      const ratio = Math.min(1, Math.max(0, rem / maxCd));
      ui.cdBar.style.transform = `scaleY(${ratio})`;
      if (rem > 0.02) {
        ui.btn.disabled = true;
        ui.cdText.textContent = `${rem.toFixed(1)}s`;
      } else {
        ui.btn.disabled = stats.isGameOver;
        ui.cdText.textContent = '';
      }
    }

    if (stats.isGameOver) {
      this.gameOverModal.classList.remove('hidden');
      this.goScoreEl.textContent = stats.score.toLocaleString();
      this.goKnockdownsEl.textContent = stats.totalKnockdowns.toString();
      this.goMaxChainEl.textContent = stats.maxChain > 0 ? `x${stats.maxChain + 1}` : '0';
      this.goEngineEl.textContent = engineTitle;
    } else {
      this.gameOverModal.classList.add('hidden');
    }

    if (this.toastTimer > 0) {
      this.toastTimer = Math.max(0, this.toastTimer - dt);
      if (this.toastTimer === 0) {
        this.toastEl.classList.add('hidden');
      }
    }
  }
}
