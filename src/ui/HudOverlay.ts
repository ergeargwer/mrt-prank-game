import type {
  GameActionType,
  GameStats,
  PassengerCountOption,
  PhysicsEngineType,
} from '../types';
import {
  STATION_ANNOUNCE_CREDIT,
  STATION_ANNOUNCE_SOURCE_URL,
} from '../audio/SoundEngine';

/**
 * Minimal transparent HUD (2026-12-26 user iPad feedback): no info panel,
 * no rage. Only a next-station pill, small score, small speed readout,
 * a small skip-to-station icon button, and a simple translucent lever
 * (vertical track + round knob) that does not cover the carriage.
 * Engine / density / FPS dev controls show only with ?dev=1.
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
  onSkipToStation: () => void;
  /** Sound toggle/volume; initial state read from these getters. */
  sound?: {
    initialMuted: boolean;
    initialVolume: number;
    onMutedChange: (muted: boolean) => void;
    onVolumeChange: (volume: number) => void;
    onTestVoice?: () => void;
  };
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

// Lever geometry: track x=78, notch centres y=70..490 (step 52.5).
const TRACK_X = 78;
const TRACK_TOP = 70;
const TRACK_LEN = 420;

function leverSvg(): string {
  const ticks = LEVER_NOTCHES.map((name, i) => {
    const y = TRACK_TOP + (i / 8) * TRACK_LEN;
    const c = NOTCH_COLORS[name];
    return `<text x="46" y="${y + 5}" fill="${c}" font-size="15" font-weight="700" font-family="monospace" text-anchor="end" class="lever-tick-label">${name}</text>` +
      `<line x1="54" y1="${y}" x2="68" y2="${y}" stroke="${c}" stroke-width="3" stroke-linecap="round" opacity=".85"/>`;
  }).join('');
  return `
<svg id="lever-svg" viewBox="0 0 120 560" role="slider" aria-label="速度控制桿，前推加速、後拉煞車、到底緊急煞車" aria-valuemin="0" aria-valuemax="8" aria-valuenow="4" tabindex="0">
<line x1="${TRACK_X}" y1="${TRACK_TOP}" x2="${TRACK_X}" y2="${TRACK_TOP + TRACK_LEN}" stroke="rgba(255,255,255,.28)" stroke-width="10" stroke-linecap="round"/>
<line x1="${TRACK_X}" y1="${TRACK_TOP}" x2="${TRACK_X}" y2="${TRACK_TOP + TRACK_LEN}" stroke="rgba(10,16,24,.35)" stroke-width="4" stroke-linecap="round"/>
${ticks}
<g id="lever-knob">
<circle cx="${TRACK_X}" cy="0" r="27" fill="rgba(255,255,255,.16)" stroke="rgba(255,255,255,.85)" stroke-width="2.5"/>
<circle id="lever-knob-dot" cx="${TRACK_X}" cy="0" r="9" fill="#f0f5fa"/>
</g>
</svg>`;
}

export class HudOverlay {
  private readonly root: HTMLElement;
  private readonly floatingLayer: HTMLElement;
  private readonly scoreEl: HTMLElement;
  private readonly speedEl: HTMLElement;
  private readonly nextPillEl: HTMLElement;
  private readonly toastEl: HTMLElement;
  private toastTimer = 0;
  /** Collision-line subtitle bubbles on/off (💬 toggle). */
  subtitlesEnabled = true;

  // dev-only (?dev=1)
  private readonly devEl: HTMLElement | null;
  private readonly fpsEl: HTMLElement | null;
  private readonly engineBtnEl: HTMLButtonElement | null;
  private readonly countButtons: Map<PassengerCountOption, HTMLButtonElement> = new Map();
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
  private readonly leverKnob: SVGGElement;
  private readonly leverKnobDot: SVGCircleElement;
  private readonly leverSvg: SVGSVGElement;
  private readonly notchLabelEl: HTMLElement;

  constructor(container: HTMLElement, callbacks: HudCallbacks) {
    this.root = document.createElement('div');
    this.root.className = 'hud-root';
    container.appendChild(this.root);
    this.floatingLayer = document.createElement('div');
    this.floatingLayer.className = 'floating-layer';
    this.root.appendChild(this.floatingLayer);

    this.nextPillEl = document.createElement('div');
    this.nextPillEl.className = 'next-pill';
    this.nextPillEl.textContent = '下一站：新埔';
    this.root.appendChild(this.nextPillEl);

    const score = document.createElement('div');
    score.className = 'mini-score';
    score.innerHTML = `分數 <b id="hud-score">0</b>`;
    this.root.appendChild(score);
    this.scoreEl = score.querySelector('#hud-score')!;

    // Station announcement recording credit (author permission terms).
    const credit = document.createElement('a');
    credit.className = 'audio-credit';
    credit.href = STATION_ANNOUNCE_SOURCE_URL;
    credit.target = '_blank';
    credit.rel = 'noopener noreferrer';
    credit.textContent = STATION_ANNOUNCE_CREDIT;
    this.root.appendChild(credit);

    const skip = document.createElement('button');
    skip.className = 'mini-skip';
    skip.type = 'button';
    skip.title = '提前進站';
    skip.setAttribute('aria-label', '提前進站');
    skip.textContent = '⏩';
    skip.addEventListener('click', () => callbacks.onSkipToStation());
    this.root.appendChild(skip);

    if (callbacks.sound) {
      const sound = callbacks.sound;
      const box = document.createElement('div');
      box.className = 'sound-box';
      const btn = document.createElement('button');
      btn.className = 'mini-sound';
      btn.type = 'button';
      btn.title = '音效開關';
      btn.setAttribute('aria-label', '音效開關');
      let muted = sound.initialMuted;
      const renderBtn = () => {
        btn.textContent = muted ? '🔇' : '🔊';
        btn.setAttribute('aria-pressed', String(!muted));
      };
      renderBtn();
      btn.addEventListener('click', () => {
        muted = !muted;
        renderBtn();
        sound.onMutedChange(muted);
      });
      const slider = document.createElement('input');
      slider.className = 'sound-volume';
      slider.type = 'range';
      slider.min = '0';
      slider.max = '100';
      slider.value = String(Math.round(sound.initialVolume * 100));
      slider.title = '音量';
      slider.setAttribute('aria-label', '音量');
      slider.addEventListener('input', () => {
        const v = Number(slider.value) / 100;
        if (v > 0 && muted) {
          muted = false;
          renderBtn();
        }
        sound.onVolumeChange(v);
      });
      const subBtn = document.createElement('button');
      subBtn.className = 'mini-sound';
      subBtn.type = 'button';
      subBtn.title = '碰撞台詞字幕開關';
      subBtn.setAttribute('aria-label', '碰撞台詞字幕開關');
      const renderSub = () => {
        subBtn.textContent = this.subtitlesEnabled ? '💬' : '🚫';
        subBtn.setAttribute('aria-pressed', String(this.subtitlesEnabled));
      };
      renderSub();
      subBtn.addEventListener('click', () => {
        this.subtitlesEnabled = !this.subtitlesEnabled;
        renderSub();
      });
      const voiceBtn = document.createElement('button');
      voiceBtn.className = 'mini-sound voice-test';
      voiceBtn.type = 'button';
      voiceBtn.title = '語音測試（碰撞台詞發聲）';
      voiceBtn.setAttribute('aria-label', '語音測試');
      voiceBtn.textContent = '🗣';
      voiceBtn.addEventListener('click', () => sound.onTestVoice?.());
      box.append(btn, slider, subBtn, voiceBtn);
      this.root.appendChild(box);
    }

    this.toastEl = document.createElement('div');
    this.toastEl.className = 'hud-toast hidden';
    this.root.appendChild(this.toastEl);

    this.leverBox = document.createElement('div');
    this.leverBox.className = 'lever-box';
    this.leverBox.innerHTML =
      `<div class="mini-speed"><b id="hud-speed">45</b> km/h</div>` +
      `${leverSvg()}<div class="notch-label" id="lever-notch">N</div>`;
    this.root.appendChild(this.leverBox);
    this.speedEl = this.leverBox.querySelector('#hud-speed')!;
    this.leverSvg = this.leverBox.querySelector('#lever-svg')!;
    this.leverKnob = this.leverBox.querySelector('#lever-knob')!;
    this.leverKnobDot = this.leverBox.querySelector('#lever-knob-dot')!;
    this.notchLabelEl = this.leverBox.querySelector('#lever-notch')!;
    this.bindLeverPointer();
    this.renderLever();

    const devMode = new URLSearchParams(window.location.search).get('dev') === '1';
    if (devMode) {
      const dev = document.createElement('div');
      dev.className = 'dev-panel';
      dev.innerHTML = `
        <span id="dev-station"></span>
        <button class="pill-btn" id="btn-switch-engine" type="button">引擎: Rapier ⇄</button>
        <span class="count-group" role="group" aria-label="起始乘客人數">
          <button class="count-btn" data-count="20" type="button">20</button>
          <button class="count-btn active" data-count="28" type="button">28</button>
          <button class="count-btn" data-count="36" type="button">36</button>
        </span>
        <span>FPS <b id="hud-fps">60</b></span>`;
      this.root.appendChild(dev);
      this.devEl = dev.querySelector('#dev-station')!;
      this.fpsEl = dev.querySelector('#hud-fps')!;
      this.engineBtnEl = dev.querySelector('#btn-switch-engine')!;
      let currentEngine: PhysicsEngineType = 'rapier';
      this.engineBtnEl.addEventListener('click', () => {
        callbacks.onSwitchEngine(currentEngine === 'rapier' ? 'jolt' : 'rapier');
      });
      dev.querySelectorAll<HTMLButtonElement>('.count-btn').forEach((btn) => {
        const count = Number(btn.dataset.count) as PassengerCountOption;
        this.countButtons.set(count, btn);
        btn.addEventListener('click', () => callbacks.onChangePassengerCount(count));
      });
      this.syncCurrentEngine = (e) => { currentEngine = e; };
    } else {
      this.devEl = null;
      this.fpsEl = null;
      this.engineBtnEl = null;
    }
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
      let p = Math.min(1, Math.max(0, (y - TRACK_TOP) / TRACK_LEN));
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
    const cy = TRACK_TOP + p * TRACK_LEN;
    this.leverKnob.setAttribute('transform', `translate(0 ${cy})`);
    const notch = this.leverNotch;
    if (notch !== this.lastNotch) {
      this.entryVelocity = this.leverVel;
      this.lastNotch = notch;
    }
    this.leverKnobDot.setAttribute('fill', this.leverLocked ? '#8b97a6' : NOTCH_COLORS[notch]);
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

  /** Speech bubble at a screen position (collision apology/scolding). */
  spawnSpeechBubble(
    screenX: number, screenY: number, text: string,
    kind: 'apology' | 'victim', translation?: string,
  ): void {
    if (!this.subtitlesEnabled) return;
    const el = document.createElement('div');
    el.className = `speech-bubble ${kind}`;
    el.textContent = text;
    if (translation) {
      const sub = document.createElement('div');
      sub.className = 'speech-bubble-translation';
      sub.textContent = translation;
      el.appendChild(sub);
    }
    el.style.left = `${screenX}px`;
    el.style.top = `${screenY}px`;
    this.floatingLayer.appendChild(el);
    window.setTimeout(() => el.remove(), 2100);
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
      this.nextPillEl.textContent = station.actionsEnabled
        ? `下一站：${station.nextStationName}`
        : station.phaseLabel;
      const lock = !station.actionsEnabled;
      if (lock !== this.leverLocked) {
        this.leverLocked = lock;
        this.dragging = false;
        this.renderLever();
      }
      if (this.devEl) {
        this.devEl.textContent =
          `第 ${station.level} 關 ${station.stationName}→${station.nextStationName} 車內 ${station.onboard} 人`;
      }
    }
    this.syncCurrentEngine(stats.engine);
    this.scoreEl.textContent = stats.score.toLocaleString();
    this.speedEl.textContent = Math.round(stats.speedKmh).toString();
    if (this.fpsEl) this.fpsEl.textContent = Math.round(stats.fps).toString();
    if (this.engineBtnEl) {
      this.engineBtnEl.textContent = `引擎: ${stats.engine === 'rapier' ? 'Rapier' : 'Jolt'} ⇄`;
    }
    for (const [count, btn] of this.countButtons.entries()) {
      btn.classList.toggle('active', count === stats.passengerCount);
    }
    if (this.toastTimer > 0) {
      this.toastTimer = Math.max(0, this.toastTimer - dt);
      if (this.toastTimer === 0) this.toastEl.classList.add('hidden');
    }
  }
}
