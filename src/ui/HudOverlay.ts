import type {
  GameActionType,
  GameStats,
  PassengerCountOption,
  PhysicsEngineType,
} from '../types';

/**
 * Prototype B interface (docs/ui-prototypes, commit 61bcdbf): full-screen
 * carriage + aircraft-throttle quadrant lever on the right (draggable,
 * detent snap, release inertia) + instrument-style LED panels.
 *
 * Lever notches P4..P1 / N / B1..B3 / EB. The lever stays in its notch;
 * while it sits in a power/brake notch the game fires repeated impulses
 * gated by the existing action cooldowns, charge scaled by notch depth
 * (P4 = full-charge +34 km/h, B3 = full brake -40, EB = emergency -72
 * once on entering EB). During station dwell the lever locks to N.
 */
export type LeverNotch = 'P4'|'P3'|'P2'|'P1'|'N'|'B1'|'B2'|'B3'|'EB';
export const LEVER_NOTCHES: LeverNotch[] = ['P4','P3','P2','P1','N','B1','B2','B3','EB'];
export const LEVER_CHARGE: Record<LeverNotch, number> = {
  P4: 1, P3: 0.8, P2: 0.55, P1: 0.3, N: 0, B1: 0.35, B2: 0.65, B3: 1, EB: 1,
};
export function leverAction(notch: LeverNotch): GameActionType | null {
  if (notch.startsWith('P')) return 'accelerate';
  if (notch.startsWith('B')) return 'decelerate';
  if (notch === 'EB') return 'emergency';
  return null;
}
export interface HudCallbacks {
  onSwitchEngine: (engine: PhysicsEngineType) => void;
  onChangePassengerCount: (count: PassengerCountOption) => void;
  onRestart: () => void;
  onSkipToStation: () => void;
}
export interface StationHudState {
  level: number;
  stationName: string;
  nextStationName: string;
  phaseLabel: string;
  onboard: number;
  progress01: number;
  actionsEnabled: boolean;
}
const NOTCH_COLORS: Record<LeverNotch, string> = {
  P4: '#40ff96', P3: '#40ff96', P2: '#40ff96', P1: '#6ec8ff',
  N: '#f0f5fa', B1: '#ffc83c', B2: '#ff9628', B3: '#ff6e28', EB: '#ff3c32',
};
function quadrantSvg(): string {
  const ticks = LEVER_NOTCHES.map((name, i) => {
    const y = 70 + i * 52.5;
    const x2 = 96 + i * 6.25;
    const c = NOTCH_COLORS[name];
    return `<text x="52" y="${y + 7}" fill="${c}" font-size="21" font-weight="800" font-family="monospace" text-anchor="end">${name}</text>` +
      `<line x1="60" y1="${y}" x2="${x2}" y2="${y}" stroke="${c}" stroke-width="5"/>`;
  }).join('');
  const _gripLines = Array.from({ length: 13 }, (_, i) => {
    const x = 52 + i * 13;
    return `<line x1="${x}" y1="152" x2="${x}" y2="198" stroke="#050608" stroke-width="4" opacity=".75"/>`;
  }).join('');
  void _gripLines;
  return `
<svg id="lever-svg" viewBox="0 0 260 560" role="slider" aria-label="主控制器推桿，前推加速、後拉煞車、到底緊急煞車" aria-valuemin="0" aria-valuemax="8" aria-valuenow="4" tabindex="0">
<defs>
<linearGradient id="plateB" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#39424e"/><stop offset=".5" stop-color="#22282f"/><stop offset="1" stop-color="#12161c"/></linearGradient>
<linearGradient id="armB" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#454e59"/><stop offset=".32" stop-color="#d7e1ec"/><stop offset=".55" stop-color="#8b99a9"/><stop offset="1" stop-color="#39424d"/></linearGradient>
<linearGradient id="silverB" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f2f6fa"/><stop offset=".35" stop-color="#c3ccd6"/><stop offset=".6" stop-color="#7d8896"/><stop offset="1" stop-color="#d7e1ec"/></linearGradient>
</defs>
<clipPath id="plateClip"><rect x="4" y="4" width="252" height="552" rx="20"/></clipPath>
<rect x="4" y="4" width="252" height="552" rx="20" fill="url(#plateB)" stroke="#8b97a6" stroke-width="3"/>
<rect x="12" y="12" width="236" height="536" rx="15" fill="none" stroke="#05070a" stroke-width="3"/>
<g fill="#9aa6b4" stroke="#22282f" stroke-width="2"><circle cx="24" cy="24" r="7"/><circle cx="236" cy="24" r="7"/><circle cx="24" cy="536" r="7"/><circle cx="236" cy="536" r="7"/></g>
<text x="130" y="38" fill="#eef3f8" font-size="22" font-weight="800" text-anchor="middle">主控制器</text>
<text id="lever-top-label" x="130" y="60" fill="#40ff96" font-size="15" font-weight="700" text-anchor="middle">前推加速 ▲</text>
<path d="M112,66 L162,494" stroke="#060708" stroke-width="42" stroke-linecap="round"/>
<path d="M112,66 L162,494" stroke="#1b1f25" stroke-width="32" stroke-linecap="round"/>
${ticks}
<text x="226" y="120" fill="#40ff96" font-size="15" font-weight="800" font-family="monospace" text-anchor="middle" transform="rotate(90 226 120)">POWER</text>
<text x="226" y="420" fill="#ff9628" font-size="15" font-weight="800" font-family="monospace" text-anchor="middle" transform="rotate(90 226 420)">BRAKE</text>
<rect x="168" y="238" width="66" height="42" rx="4" fill="#f5c400" stroke="#111" stroke-width="2"/>
<text x="201" y="256" fill="#111" font-size="12" font-weight="800" text-anchor="middle">⚠ 注意</text>
<text x="201" y="272" fill="#111" font-size="10" font-weight="700" text-anchor="middle">超速緊急煞車</text>
<g id="lever-arm" clip-path="url(#plateClip)">
<polygon points="118,196 162,196 176,640 128,640" fill="url(#armB)" stroke="#1d232b" stroke-width="3"/>
<line x1="140" y1="210" x2="152" y2="620" stroke="#eef4fb" stroke-width="5" opacity=".65"/>
<g fill="#9aa6b4" stroke="#22282f" stroke-width="2"><circle cx="143" cy="270" r="8"/><circle cx="148" cy="400" r="8"/></g>
<path d="M140,196 C140,168 138,158 140,150" stroke="url(#armB)" stroke-width="26" fill="none" stroke-linecap="round"/>
<rect x="42" y="140" width="196" height="46" rx="23" fill="url(#silverB)" stroke="#3a424c" stroke-width="3"/>
<rect x="58" y="147" width="164" height="9" rx="4" fill="#ffffff" opacity=".75"/>
<ellipse cx="46" cy="163" rx="10" ry="20" fill="#e8eef4" stroke="#3a424c" stroke-width="2"/>
<ellipse cx="234" cy="163" rx="10" ry="20" fill="#9aa6b4" stroke="#3a424c" stroke-width="2"/>
<rect x="112" y="196" width="56" height="16" rx="4" fill="#f5c400" stroke="#111" stroke-width="2"/>
<text x="140" y="208" fill="#111" font-size="11" font-weight="800" text-anchor="middle">注意 POWER</text>
</g>
<circle cx="152" cy="505" r="40" fill="#262d36" stroke="#8b97a6" stroke-width="3"/>
<circle cx="152" cy="505" r="24" fill="#46505c" stroke="#14181e" stroke-width="2"/>
<circle cx="152" cy="505" r="10" fill="#c3ccd6" stroke="#22282f" stroke-width="2"/>
<text id="lever-bottom-label" x="130" y="546" fill="#ffaa3c" font-size="14" font-weight="700" text-anchor="middle">後拉煞車 ▼ 到底 EB</text>
</svg>`;
}

function speedoSvg(): string {
  const ticks = Array.from({ length: 10 }, (_, i) => {
    const v = i * 10;
    const a = (-225 + (v / 90) * 270) * Math.PI / 180;
    const x1 = 40 + Math.cos(a) * 30, y1 = 40 + Math.sin(a) * 30;
    const x2 = 40 + Math.cos(a) * 35, y2 = 40 + Math.sin(a) * 35;
    const tx = 40 + Math.cos(a) * 23, ty = 40 + Math.sin(a) * 23 + 3;
    return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${v >= 70 ? '#ff3c32' : '#c8d2de'}" stroke-width="2"/>` +
      `<text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" fill="#c8d2de" font-size="8" font-family="monospace" text-anchor="middle">${v}</text>`;
  }).join('');
  return `<svg class="speedo-svg" viewBox="0 0 80 80" aria-hidden="true">
<circle cx="40" cy="40" r="38" fill="#0c0f14" stroke="#7d8896" stroke-width="2"/>
<path d="M13,61 A32,32 0 1 1 67,61" fill="none" stroke="#ff3c32" stroke-width="3" opacity=".55"/>
${ticks}
<g id="speedo-needle"><line x1="40" y1="40" x2="40" y2="10" stroke="#ff3c32" stroke-width="3" stroke-linecap="round"/></g>
<circle cx="40" cy="40" r="5" fill="#c3ccd6" stroke="#22282f" stroke-width="2"/>
<text x="40" y="66" fill="#8b97a6" font-size="8" font-family="monospace" text-anchor="middle">km/h</text>
</svg>`;
}

export class HudOverlay {
  private readonly root: HTMLElement;
  private readonly floatingLayer: HTMLElement;
  private readonly scoreEl: HTMLElement;
  private readonly speedEl: HTMLElement;
  private readonly onboardEl: HTMLElement;
  private readonly ragePctEl: HTMLElement;
  private readonly rageSegs: HTMLElement[] = [];
  private readonly fpsEl: HTMLElement;
  private readonly speedoNeedle: SVGGElement;
  private readonly engineBtnEl: HTMLButtonElement;
  private readonly countButtons: Map<PassengerCountOption, HTMLButtonElement> = new Map();
  private readonly gameOverModal: HTMLElement;
  private readonly goScoreEl: HTMLElement;
  private readonly goKnockdownsEl: HTMLElement;
  private readonly goMaxChainEl: HTMLElement;
  private readonly goEngineEl: HTMLElement;
  private readonly stationEl: HTMLElement;
  private readonly stationLevelEl: HTMLElement;
  private readonly stationBarEl: HTMLElement;
  private readonly stationSubEl: HTMLElement;
  private readonly nextPillEl: HTMLElement;
  private readonly toastEl: HTMLElement;
  private toastTimer = 0;
  private syncCurrentEngine: (e: PhysicsEngineType) => void = () => {};

  private leverPos = 0.5;
  private leverVel = 0;
  private dragging = false;
  private dragLastT = 0;
  private dragLastPos = 0.5;
  private leverLocked = false;
  private entryVelocity = 0;
  private lastNotch: LeverNotch = 'N';
  private readonly leverBox: HTMLElement;
  private readonly leverArm: SVGGElement;
  private readonly leverSvg: SVGSVGElement;
  private readonly notchLabelEl: HTMLElement;
  private readonly leverTopLabel: SVGTextElement;
  private readonly leverBottomLabel: SVGTextElement;

  constructor(container: HTMLElement, callbacks: HudCallbacks) {
    this.root = document.createElement('div');
    this.root.className = 'hud-root';
    container.appendChild(this.root);
    this.floatingLayer = document.createElement('div');
    this.floatingLayer.className = 'floating-layer';
    this.root.appendChild(this.floatingLayer);

    const info = document.createElement('div');
    info.className = 'panel-b info-panel';
    info.innerHTML = `
      <div class="info-level" id="hud-level">第 1 關・板南線</div>
      <div class="info-station" id="hud-station">板橋 → 新埔</div>
      <div class="info-row">
        <span class="speedo">${speedoSvg()}<b class="led-green" id="hud-speed">45</b> km/h</span>
        <span>車內 <b class="led-cyan" id="hud-onboard">20</b> 人</span>
      </div>
      <div class="info-sub" id="hud-station-sub">行駛中</div>
      <div class="station-track"><div class="station-fill" id="hud-station-fill"></div></div>
      <div class="info-controls">
        <button class="pill-btn" id="btn-skip-station" type="button">進站 ⏩</button>
        <button class="pill-btn" id="btn-switch-engine" type="button" title="切換物理引擎">引擎: Rapier ⇄</button>
        <span class="count-group" role="group" aria-label="起始乘客人數">
          <button class="count-btn" data-count="16" type="button">16</button>
          <button class="count-btn active" data-count="20" type="button">20</button>
          <button class="count-btn" data-count="24" type="button">24</button>
        </span>
        <span class="perf-mini">FPS <b id="hud-fps">60</b></span>
      </div>`;
    this.root.appendChild(info);
    this.stationLevelEl = info.querySelector('#hud-level')!;
    this.stationEl = info.querySelector('#hud-station')!;
    this.speedEl = info.querySelector('#hud-speed')!;
    this.onboardEl = info.querySelector('#hud-onboard')!;
    this.stationSubEl = info.querySelector('#hud-station-sub')!;
    this.stationBarEl = info.querySelector('#hud-station-fill')!;
    this.fpsEl = info.querySelector('#hud-fps')!;
    this.speedoNeedle = info.querySelector('#speedo-needle')!;
    this.engineBtnEl = info.querySelector('#btn-switch-engine')!;
    info.querySelector('#btn-skip-station')!.addEventListener('click', () => callbacks.onSkipToStation());

    this.nextPillEl = document.createElement('div');
    this.nextPillEl.className = 'next-pill';
    this.nextPillEl.textContent = '下一站：新埔';
    this.root.appendChild(this.nextPillEl);

    const score = document.createElement('div');
    score.className = 'panel-b score-panel';
    score.innerHTML = `
      <div class="score-row"><span>分數</span><b class="led-amber" id="hud-score">0</b></div>
      <div class="score-row"><span>怒氣值</span><b class="led-amber" id="hud-rage-pct">0%</b></div>
      <div class="rage-segs" id="hud-rage-segs"></div>`;
    this.root.appendChild(score);
    this.scoreEl = score.querySelector('#hud-score')!;
    this.ragePctEl = score.querySelector('#hud-rage-pct')!;
    const segs = score.querySelector('#hud-rage-segs')!;
    for (let i = 0; i < 20; i++) {
      const seg = document.createElement('i');
      segs.appendChild(seg);
      this.rageSegs.push(seg);
    }

    this.toastEl = document.createElement('div');
    this.toastEl.className = 'hud-toast hidden';
    this.root.appendChild(this.toastEl);

    this.leverBox = document.createElement('div');
    this.leverBox.className = 'lever-box';
    this.leverBox.innerHTML = `${quadrantSvg()}<div class="notch-label" id="lever-notch">N</div>`;
    this.root.appendChild(this.leverBox);
    this.leverSvg = this.leverBox.querySelector('#lever-svg')!;
    this.leverArm = this.leverBox.querySelector('#lever-arm')!;
    this.notchLabelEl = this.leverBox.querySelector('#lever-notch')!;
    this.leverTopLabel = this.leverBox.querySelector('#lever-top-label')!;
    this.leverBottomLabel = this.leverBox.querySelector('#lever-bottom-label')!;
    this.bindLeverPointer();
    this.renderLever();

    this.gameOverModal = document.createElement('div');
    this.gameOverModal.className = 'gameover-backdrop hidden';
    this.gameOverModal.innerHTML = `
      <div class="gameover-card">
        <div class="go-badge">RAGE OVERLOAD · 乘客暴動！</div>
        <h2>車廂怒氣值爆表</h2>
        <div class="go-grid">
          <div class="go-stat"><span>總分 TOTAL SCORE</span><strong id="go-score">0</strong></div>
          <div class="go-stat"><span>倒地總人次 KNOCKDOWNS</span><strong id="go-knockdowns">0</strong></div>
          <div class="go-stat"><span>最大連鎖 MAX CHAIN</span><strong id="go-chain">0</strong></div>
          <div class="go-stat"><span>物理引擎 ENGINE</span><strong id="go-engine">Rapier</strong></div>
        </div>
        <button class="restart-btn" id="btn-restart" type="button">再玩一次 RESTART</button>
      </div>`;
    this.root.appendChild(this.gameOverModal);
    this.goScoreEl = this.gameOverModal.querySelector('#go-score')!;
    this.goKnockdownsEl = this.gameOverModal.querySelector('#go-knockdowns')!;
    this.goMaxChainEl = this.gameOverModal.querySelector('#go-chain')!;
    this.goEngineEl = this.gameOverModal.querySelector('#go-engine')!;
    this.gameOverModal.querySelector('#btn-restart')!.addEventListener('click', () => callbacks.onRestart());

    let currentEngine: PhysicsEngineType = 'rapier';
    this.engineBtnEl.addEventListener('click', () => {
      callbacks.onSwitchEngine(currentEngine === 'rapier' ? 'jolt' : 'rapier');
    });
    info.querySelectorAll<HTMLButtonElement>('.count-btn').forEach((btn) => {
      const count = Number(btn.dataset.count) as PassengerCountOption;
      this.countButtons.set(count, btn);
      btn.addEventListener('click', () => callbacks.onChangePassengerCount(count));
    });
    this.syncCurrentEngine = (e) => { currentEngine = e; };
  }

  get leverNotch(): LeverNotch {
    const idx = Math.min(8, Math.max(0, Math.round(this.leverPos * 8)));
    return LEVER_NOTCHES[idx];
  }
  get leverPosition(): number { return this.leverPos; }
  get isLeverLocked(): boolean { return this.leverLocked; }

  leverCharge(): number {
    const base = LEVER_CHARGE[this.leverNotch];
    const boost = Math.min(0.15, Math.max(0, (Math.abs(this.entryVelocity) - 1.2) * 0.06));
    return Math.min(1, base + boost);
  }

  stepLever(dir: -1 | 1): void {
    if (this.leverLocked) return;
    const idx = Math.min(8, Math.max(0, Math.round(this.leverPos * 8) + dir));
    this.leverPos = idx / 8;
    this.leverVel = 0;
    this.entryVelocity = 0;
    this.renderLever();
  }

  setLeverNotch(notch: LeverNotch): void {
    if (this.leverLocked) return;
    this.leverPos = LEVER_NOTCHES.indexOf(notch) / 8;
    this.leverVel = 0;
    this.renderLever();
  }

  resetLever(): void {
    this.leverPos = 0.5;
    this.leverVel = 0;
    this.dragging = false;
    this.renderLever();
  }

  private bindLeverPointer(): void {
    const setFromEvent = (e: PointerEvent) => {
      const r = this.leverSvg.getBoundingClientRect();
      const y = ((e.clientY - r.top) / r.height) * 560;
      let p = Math.min(1, Math.max(0, (y - 70) / 420));
      for (let i = 0; i <= 8; i++) {
        if (Math.abs(p - i / 8) < 0.028) p = i / 8;
      }
      const now = performance.now();
      if (this.dragLastT > 0) {
        const v = (p - this.dragLastPos) / Math.max(1, now - this.dragLastT) * 1000;
        this.leverVel = this.leverVel * 0.6 + v * 0.4;
      }
      this.dragLastT = now;
      this.dragLastPos = p;
      this.leverPos = p;
      this.renderLever();
    };
    this.leverSvg.addEventListener('pointerdown', (e) => {
      if (this.leverLocked) return;
      e.preventDefault();
      this.dragging = true;
      this.leverVel = 0;
      this.dragLastT = 0;
      try { this.leverSvg.setPointerCapture(e.pointerId); } catch { /* enhancement only */ }
      setFromEvent(e);
    });
    this.leverSvg.addEventListener('pointermove', (e) => {
      if (this.dragging && !this.leverLocked) setFromEvent(e);
    });
    const release = () => { this.dragging = false; this.dragLastT = 0; };
    this.leverSvg.addEventListener('pointerup', release);
    this.leverSvg.addEventListener('pointercancel', release);
    this.leverSvg.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private renderLever(): void {
    const p = this.leverPos;
    this.leverArm.setAttribute('transform',
      `translate(${(p - 0.25) * 44} ${(p - 0.25) * 420}) rotate(${-3 + 6 * p} 140 505)`);
    const notch = this.leverNotch;
    if (notch !== this.lastNotch) {
      this.entryVelocity = this.leverVel;
      this.lastNotch = notch;
    }
    this.notchLabelEl.textContent = this.leverLocked ? `${notch} 鎖定` : notch;
    this.notchLabelEl.style.color = this.leverLocked ? '#8b97a6' : NOTCH_COLORS[notch];
    this.leverSvg.setAttribute('aria-valuenow', String(Math.round(p * 8)));
    this.leverBox.classList.toggle('locked', this.leverLocked);
  }

  private stepLeverPhysics(dt: number): void {
    if (this.leverLocked) {
      this.leverPos += (0.5 - this.leverPos) * Math.min(1, dt * 6);
      if (Math.abs(this.leverPos - 0.5) < 0.002) this.leverPos = 0.5;
      this.leverVel = 0;
      this.renderLever();
      return;
    }
    if (this.dragging) return;
    if (Math.abs(this.leverVel) > 0.02) {
      this.leverPos = Math.min(1, Math.max(0, this.leverPos + this.leverVel * dt));
      this.leverVel *= Math.pow(0.02, dt);
      if (this.leverPos === 0 || this.leverPos === 1) this.leverVel = 0;
    } else {
      this.leverVel = 0;
      const target = Math.round(this.leverPos * 8) / 8;
      this.leverPos += (target - this.leverPos) * Math.min(1, dt * 14);
      if (Math.abs(target - this.leverPos) < 0.001) this.leverPos = target;
    }
    this.renderLever();
  }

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
    window.setTimeout(() => el.remove(), 950);
  }

  update(
    stats: GameStats,
    _cooldowns: Record<GameActionType, number>,
    _cooldownTotals: Record<GameActionType, number>,
    dt: number,
    station: StationHudState | null = null,
  ): void {
    this.stepLeverPhysics(Math.min(dt, 0.1));
    if (station) {
      this.stationLevelEl.textContent = `第 ${station.level} 關・板南線`;
      this.stationEl.textContent = `${station.stationName} → ${station.nextStationName}`;
      this.stationSubEl.textContent = station.phaseLabel;
      this.onboardEl.textContent = String(station.onboard);
      this.stationBarEl.style.width = `${Math.min(100, Math.max(0, station.progress01 * 100))}%`;
      this.nextPillEl.textContent = station.actionsEnabled
        ? `下一站：${station.nextStationName}`
        : `${station.stationName}・${station.phaseLabel}`;
      const lock = !station.actionsEnabled || stats.isGameOver;
      if (lock !== this.leverLocked) {
        this.leverLocked = lock;
        this.dragging = false;
        this.leverTopLabel.textContent = lock ? '停站鎖定' : '前推加速 ▲';
        this.leverBottomLabel.textContent = lock ? '上下車中・推桿鎖定' : '後拉煞車 ▼ 到底 EB';
        this.renderLever();
      }
    }
    this.syncCurrentEngine(stats.engine);
    this.scoreEl.textContent = stats.score.toLocaleString();
    this.speedEl.textContent = Math.round(stats.speedKmh).toString();
    const needleDeg = -135 + (Math.min(95, Math.max(0, stats.speedKmh)) / 90) * 270;
    this.speedoNeedle.setAttribute('transform', `rotate(${needleDeg.toFixed(1)} 40 40)`);
    this.ragePctEl.textContent = `${Math.round(stats.rage)}%`;
    const lit = Math.round((stats.rage / 100) * this.rageSegs.length);
    this.rageSegs.forEach((seg, i) => {
      seg.className = i < lit ? (stats.rage >= 75 ? 'on danger' : 'on') : '';
    });
    this.fpsEl.textContent = Math.round(stats.fps).toString();
    const engineTitle = stats.engine === 'rapier' ? 'Rapier' : 'Jolt';
    this.engineBtnEl.textContent = `引擎: ${engineTitle} ⇄`;
    for (const [count, btn] of this.countButtons.entries()) {
      btn.classList.toggle('active', count === stats.passengerCount);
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
      if (this.toastTimer === 0) this.toastEl.classList.add('hidden');
    }
  }
}
