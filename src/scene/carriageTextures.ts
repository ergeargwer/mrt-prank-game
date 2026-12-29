import * as THREE from 'three';
import { BANNAN_STATIONS } from '../game/Stations';
import { BANNAN_TRANSFERS, type RouteDisplayState } from '../game/RouteDisplay';

/**
 * Procedural CanvasTextures for the carriage interior (floor, posters,
 * route map, signs). All artwork and wording is original/generic — no
 * real advertisements or trademarks are reproduced.
 *
 * Returns null outside the browser (vitest runs in Node without a DOM),
 * so callers must treat the map as optional.
 */

type Ctx = CanvasRenderingContext2D;

function makeCanvas(
  w: number,
  h: number,
  draw: (ctx: Ctx, w: number, h: number) => void,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

const FONT = '"Noto Sans TC","Microsoft JhengHei",sans-serif';

/** Fine horizontal grain for stainless steel surfaces. */
export function brushedSteelTexture(): THREE.CanvasTexture | null {
  return makeCanvas(512, 256, (ctx, w, h) => {
    ctx.fillStyle = '#c8ced1';
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y++) {
      const light = (y * 73 + 19) % 17;
      ctx.fillStyle = `rgba(255,255,255,${light / 100})`;
      ctx.fillRect(0, y, w, 1);
      if (y % 7 === 0) {
        ctx.fillStyle = 'rgba(40,50,55,0.08)';
        ctx.fillRect(0, y, w, 1);
      }
    }
  });
}

/**
 * Floor plan texture: light-grey centre aisle, darker grey-blue side
 * bands under the seats/doors (reference photo 3), tile grid, speckles,
 * yellow door-zone lines and dark threshold strips at the door bays.
 * Canvas x = car length (-6.4..6.4), canvas y = car width (-1.45..1.45).
 */
export function floorTexture(): THREE.CanvasTexture | null {
  return makeCanvas(2048, 464, (ctx, w, h) => {
    const X = (mx: number) => ((mx + 6.4) / 12.8) * w;
    const Y = (mz: number) => ((mz + 1.45) / 2.9) * h;

    // Side bands (under seats / door pockets)
    ctx.fillStyle = '#79828d';
    ctx.fillRect(0, 0, w, h);
    // Centre aisle
    ctx.fillStyle = '#d9dde0';
    ctx.fillRect(0, Y(-0.58), w, Y(0.58) - Y(-0.58));
    // Slight tonal split inside the aisle
    ctx.fillStyle = '#cfd4d8';
    ctx.fillRect(0, Y(-0.58), w, Y(-0.3) - Y(-0.58));
    ctx.fillRect(0, Y(0.3), w, Y(0.58) - Y(0.3));

    // Speckle noise
    let seed = 1234567;
    const rand = () => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed / 0x7fffffff;
    };
    for (let i = 0; i < 18000; i++) {
      const x = rand() * w;
      const y = rand() * h;
      ctx.fillStyle = rand() > 0.5 ? 'rgba(45,55,65,0.24)' : 'rgba(255,255,255,0.24)';
      ctx.fillRect(x, y, 2, 2);
    }

    // Tile grid (0.8 m along length, band seams across width)
    ctx.strokeStyle = 'rgba(90,100,110,0.35)';
    ctx.lineWidth = 2;
    for (let mx = -6.4; mx <= 6.41; mx += 0.8) {
      ctx.beginPath();
      ctx.moveTo(X(mx), 0);
      ctx.lineTo(X(mx), h);
      ctx.stroke();
    }
    for (const mz of [-1.45, -0.92, -0.58, 0.58, 0.92, 1.45]) {
      ctx.beginPath();
      ctx.moveTo(0, Y(mz));
      ctx.lineTo(w, Y(mz));
      ctx.stroke();
    }

    // Door zones: yellow safety line + dark threshold at both door bays
    for (const dx of [-3.9, 3.9]) {
      for (const s of [-1, 1]) {
        ctx.fillStyle = '#3c434b';
        ctx.fillRect(X(dx - 0.72), s < 0 ? 0 : Y(1.28), X(dx + 0.72) - X(dx - 0.72), Y(1.45) - Y(1.28));
        ctx.fillStyle = '#f5be18';
        const ly = s < 0 ? Y(-1.12) : Y(1.04);
        ctx.fillRect(X(dx - 0.78), ly, X(dx + 0.78) - X(dx - 0.78), Y(1.12) - Y(1.04));
        // hatch ticks inside the yellow line
        ctx.fillStyle = 'rgba(40,40,40,0.55)';
        for (let i = 0; i < 9; i++) {
          ctx.fillRect(X(dx - 0.72 + i * 0.18), ly + 2, 5, Y(1.12) - Y(1.04) - 4);
        }
      }
    }

    // Standing-position footprints near doors (dark rounded marks)
    ctx.fillStyle = 'rgba(50,58,66,0.5)';
    for (const dx of [-3.9, 3.9]) {
      for (const off of [-0.45, 0.45]) {
        for (const s of [-1, 1]) {
          ctx.beginPath();
          ctx.ellipse(X(dx + off), Y(s * 0.82), 16, 7, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  });
}

/** Dark tinted window glass with a diagonal reflection streak. */
export function windowGlassTexture(): THREE.CanvasTexture | null {
  return makeCanvas(512, 320, (ctx, w, h) => {
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, '#2b3d4d');
    grad.addColorStop(0.45, '#16222e');
    grad.addColorStop(1, '#0d151f');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    const reflection = ctx.createLinearGradient(w * 0.08, h, w * 0.62, 0);
    reflection.addColorStop(0, 'rgba(190,220,240,0.02)');
    reflection.addColorStop(0.5, 'rgba(190,220,240,0.23)');
    reflection.addColorStop(1, 'rgba(190,220,240,0.02)');
    ctx.fillStyle = reflection;
    ctx.beginPath();
    ctx.moveTo(w * 0.08, h);
    ctx.lineTo(w * 0.42, 0);
    ctx.lineTo(w * 0.62, 0);
    ctx.lineTo(w * 0.28, h);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(190,220,240,0.07)';
    ctx.beginPath();
    ctx.moveTo(w * 0.55, h);
    ctx.lineTo(w * 0.82, 0);
    ctx.lineTo(w * 0.92, 0);
    ctx.lineTo(w * 0.65, h);
    ctx.closePath();
    ctx.fill();
  });
}

/** Original generic posters for the ad frames above the windows. */
export function posterTexture(index: number): THREE.CanvasTexture | null {
  const designs = [
    { bg: '#e8f4f8', band: '#12a5b4', title: '城市漫遊', sub: '搭捷運．看風景', motif: 'mountain' },
    { bg: '#fdf3e0', band: '#f59e0b', title: '節能出行', sub: '少開車．多走路', motif: 'sun' },
    { bg: '#eaf6ec', band: '#2e9e5b', title: '綠意生活', sub: '把公園帶回家', motif: 'leaf' },
    { bg: '#fdeef4', band: '#e0527e', title: '閱讀時光', sub: '一本書．一段路', motif: 'book' },
    { bg: '#eceafd', band: '#5b5bd6', title: '夜空星圖', sub: '抬頭看看天', motif: 'stars' },
  ];
  const d = designs[index % designs.length];
  return makeCanvas(512, 160, (ctx, w, h) => {
    ctx.fillStyle = d.bg;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = d.band;
    ctx.fillRect(0, h - 26, w, 26);
    // Motif (simple original shapes, right side)
    ctx.save();
    ctx.translate(w - 118, h / 2 - 8);
    if (d.motif === 'mountain') {
      ctx.fillStyle = d.band;
      ctx.beginPath();
      ctx.moveTo(-72, 42); ctx.lineTo(-22, -38); ctx.lineTo(8, 6); ctx.lineTo(30, -22); ctx.lineTo(74, 42);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#f5be18';
      ctx.beginPath(); ctx.arc(52, -42, 15, 0, Math.PI * 2); ctx.fill();
    } else if (d.motif === 'sun') {
      ctx.fillStyle = '#f5be18';
      ctx.beginPath(); ctx.arc(0, 0, 34, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = d.band; ctx.lineWidth = 7;
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 44, Math.sin(a) * 44);
        ctx.lineTo(Math.cos(a) * 60, Math.sin(a) * 60);
        ctx.stroke();
      }
    } else if (d.motif === 'leaf') {
      ctx.fillStyle = d.band;
      ctx.beginPath();
      ctx.moveTo(0, 52);
      ctx.quadraticCurveTo(-58, 8, -34, -52);
      ctx.quadraticCurveTo(34, -40, 40, 18);
      ctx.quadraticCurveTo(30, 46, 0, 52);
      ctx.fill();
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(0, 48); ctx.quadraticCurveTo(-6, 0, -26, -44); ctx.stroke();
    } else if (d.motif === 'book') {
      ctx.fillStyle = d.band;
      ctx.fillRect(-56, -40, 112, 84);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-48, -32, 44, 68);
      ctx.fillRect(4, -32, 44, 68);
      ctx.strokeStyle = '#c9ced6'; ctx.lineWidth = 3;
      for (let i = 0; i < 5; i++) {
        ctx.beginPath(); ctx.moveTo(-40, -18 + i * 13); ctx.lineTo(-12, -18 + i * 13); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(12, -18 + i * 13); ctx.lineTo(40, -18 + i * 13); ctx.stroke();
      }
    } else {
      ctx.fillStyle = '#23234d';
      ctx.beginPath(); ctx.arc(0, 0, 56, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffe9a3';
      let s = 42;
      const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
      for (let i = 0; i < 26; i++) {
        const a = rnd() * Math.PI * 2;
        const r = rnd() * 48;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * r, Math.sin(a) * r, 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#f5be18';
      ctx.beginPath(); ctx.arc(18, -14, 13, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#23234d';
      ctx.beginPath(); ctx.arc(25, -19, 11, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    ctx.fillStyle = '#22303c';
    ctx.font = `bold 52px ${FONT}`;
    ctx.fillText(d.title, 30, 72);
    ctx.fillStyle = '#5a6a76';
    ctx.font = `30px ${FONT}`;
    ctx.fillText(d.sub, 32, 116);
  });
}

/** Route-map strip above the doors: line, station dots, next-station mark. */
export function routeMapTexture(): THREE.CanvasTexture | null {
  return makeCanvas(1024, 128, (ctx, w, h) => {
    ctx.fillStyle = '#f4f6f7';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#12a5b4';
    ctx.fillRect(0, 0, w, 14);
    // line
    ctx.strokeStyle = '#12a5b4';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(50, 62);
    ctx.lineTo(w - 50, 62);
    ctx.stroke();
    const stations = 11;
    for (let i = 0; i < stations; i++) {
      const x = 50 + (i / (stations - 1)) * (w - 100);
      const passed = i < 5;
      const current = i === 5;
      ctx.fillStyle = current ? '#e03131' : passed ? '#9fb3bd' : '#ffffff';
      ctx.strokeStyle = current ? '#e03131' : '#12a5b4';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(x, 62, current ? 17 : 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (current) {
        ctx.fillStyle = '#e03131';
        ctx.font = `bold 30px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.fillText('下一站', x, 112);
        ctx.textAlign = 'left';
      }
    }
    ctx.fillStyle = '#22303c';
    ctx.font = `bold 26px ${FONT}`;
    ctx.fillText('路線圖', 24, 40);
    ctx.fillStyle = '#5a6a76';
    ctx.font = `22px ${FONT}`;
    ctx.fillText('Route Map', w - 150, 40);
  });
}

/** Orange LED destination / next-station board. */
export function ledTexture(text: string): THREE.CanvasTexture | null {
  return makeCanvas(640, 80, (ctx, w, h) => {
    ctx.fillStyle = '#0a0d10';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#ffb020';
    ctx.font = `bold 46px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, w / 2, h / 2 + 2);
    // dot-matrix feel
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    for (let y = 0; y < h; y += 5) ctx.fillRect(0, y, w, 2);
  });
}

export type SignKind = 'priority' | 'noFood' | 'noSmoking' | 'extinguisher' | 'emergency';

/** Wall stickers: priority seat, prohibitions, extinguisher, intercom. */
export function signTexture(kind: SignKind): THREE.CanvasTexture | null {
  return makeCanvas(256, 320, (ctx, w, h) => {
    if (kind === 'priority') {
      ctx.fillStyle = '#1d4e9e';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#ffffff';
      // seated figure pictogram
      ctx.beginPath(); ctx.arc(108, 74, 26, 0, Math.PI * 2); ctx.fill();
      ctx.fillRect(84, 104, 34, 84); // torso
      ctx.fillRect(84, 176, 92, 26); // thigh
      ctx.fillRect(150, 176, 26, 84); // shin
      ctx.fillRect(52, 118, 20, 142); // seat back
      ctx.fillRect(52, 232, 130, 20); // seat base
      ctx.font = `bold 44px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText('博愛座', w / 2, h - 24);
      return;
    }
    if (kind === 'extinguisher') {
      ctx.fillStyle = '#d92b2b';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(96, 92, 64, 104); // body
      ctx.fillRect(118, 66, 20, 28); // neck
      ctx.fillRect(96, 54, 64, 14); // handle
      ctx.beginPath(); // down arrow
      ctx.moveTo(108, 210); ctx.lineTo(148, 210); ctx.lineTo(148, 246);
      ctx.lineTo(168, 246); ctx.lineTo(128, 292); ctx.lineTo(88, 246); ctx.lineTo(108, 246);
      ctx.closePath(); ctx.fill();
      ctx.font = `bold 40px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText('滅火器', w / 2, 34 + 0); // top label overlaps handle area edge
      return;
    }
    if (kind === 'emergency') {
      ctx.fillStyle = '#d92b2b';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(w / 2, 108, 58, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#d92b2b';
      ctx.font = `bold 76px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText('!', w / 2, 136);
      ctx.fillStyle = '#ffffff';
      ctx.font = `bold 38px ${FONT}`;
      ctx.fillText('緊急對講', w / 2, 228);
      ctx.font = `28px ${FONT}`;
      ctx.fillText('Emergency', w / 2, 272);
      return;
    }
    // Prohibition signs
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#22303c';
    if (kind === 'noFood') {
      // cup with straw
      ctx.beginPath();
      ctx.moveTo(86, 96); ctx.lineTo(170, 96); ctx.lineTo(158, 216); ctx.lineTo(98, 216);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#22303c';
      ctx.lineWidth = 13;
      ctx.beginPath(); ctx.moveTo(138, 96); ctx.lineTo(166, 44); ctx.stroke();
    } else {
      // cigarette
      ctx.fillRect(52, 150, 118, 26);
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(170, 150, 20, 26);
      ctx.strokeStyle = '#8a97a3';
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(196, 138);
      ctx.quadraticCurveTo(214, 108, 196, 78);
      ctx.stroke();
    }
    ctx.strokeStyle = '#d92b2b';
    ctx.lineWidth = 22;
    ctx.beginPath(); ctx.arc(w / 2, 140, 102, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(w / 2 - 72, 212);
    ctx.lineTo(w / 2 + 72, 68);
    ctx.stroke();
    ctx.fillStyle = '#22303c';
    ctx.font = `bold 40px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(kind === 'noFood' ? '禁止飲食' : '禁止吸菸', w / 2, h - 30);
  });
}

/** White instruction label wrapped on the extinguisher body. */
export function extinguisherLabelTexture(): THREE.CanvasTexture | null {
  return makeCanvas(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#f7f7f2';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#d92b2b';
    ctx.fillRect(0, 0, w, 58);
    ctx.fillStyle = '#ffffff';
    ctx.font = `bold 36px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('滅火器', w / 2, 42);
    ctx.fillStyle = '#3c434b';
    for (let i = 0; i < 6; i++) {
      ctx.fillRect(28, 84 + i * 26, w - 56 - (i % 3) * 34, 11);
    }
  });
}

/** Lower wall panel: white panels, seams, dark skirting at the bottom. */
export function wallPanelTexture(): THREE.CanvasTexture | null {
  const tex = makeCanvas(1024, 256, (ctx, w, h) => {
    ctx.fillStyle = '#edf0f2';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#e2e7eb';
    ctx.fillRect(0, 0, w, 40);
    ctx.strokeStyle = 'rgba(120,132,142,0.45)';
    ctx.lineWidth = 3;
    for (let i = 0; i <= 4; i++) {
      ctx.beginPath();
      ctx.moveTo((i / 4) * w, 0);
      ctx.lineTo((i / 4) * w, h);
      ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(0, 40); ctx.lineTo(w, 40); ctx.stroke();
    // skirting
    ctx.fillStyle = '#4a545e';
    ctx.fillRect(0, h - 34, w, 34);
    ctx.fillStyle = '#39424b';
    ctx.fillRect(0, h - 40, w, 6);
  });
  if (tex) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.repeat.set(3, 1);
  }
  return tex;
}

/** Ceiling AC vent strip: rows of dark slots on light grey. */
export function ceilingVentTexture(): THREE.CanvasTexture | null {
  const tex = makeCanvas(512, 64, (ctx, w, h) => {
    ctx.fillStyle = '#dfe4e8';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#39424b';
    for (let x = 10; x < w - 20; x += 42) {
      ctx.beginPath();
      ctx.roundRect(x, 14, 28, 10, 5);
      ctx.fill();
      ctx.beginPath();
      ctx.roundRect(x, 38, 28, 10, 5);
      ctx.fill();
    }
  });
  if (tex) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.repeat.set(10, 1);
  }
  return tex;
}

/** Canvas texture that can be redrawn per station (route map / LED / platform sign). */
export interface DynamicTexture {
  texture: THREE.CanvasTexture | null;
  update(draw: (ctx: Ctx, w: number, h: number) => void): void;
}

export function createDynamicTexture(w: number, h: number): DynamicTexture {
  if (typeof document === 'undefined') {
    return { texture: null, update: () => undefined };
  }
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return {
    texture,
    update(draw) {
      if (!ctx) return;
      draw(ctx, w, h);
      texture.needsUpdate = true;
    },
  };
}

const BANNAN_BLUE = '#0070bd';

/** Shared route strip, laid out in a 2048 × 256 design space. */
export function drawBannanRouteMap(
  ctx: Ctx,
  w: number,
  h: number,
  state: RouteDisplayState,
  flashOn: boolean,
): void {
  const { currentIndex, nextIndex, displayDirection, doorSide, flash } = state;
  const stationNames = BANNAN_STATIONS.map((station) => station.name);
  ctx.save();
  ctx.scale(w / 2048, h / 256);
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#f4f6f7';
  ctx.fillRect(0, 0, 2048, 256);
  ctx.fillStyle = BANNAN_BLUE;
  ctx.fillRect(0, 0, 2048, 40);
  ctx.fillStyle = '#ffffff';
  ctx.font = `bold 27px ${FONT}`;
  ctx.textAlign = 'left';
  ctx.fillText('板南線 Bannan Line', 20, 29);
  ctx.textAlign = 'center';
  ctx.fillText(displayDirection === 1 ? '往 台北南港展覽館 ▶' : '◀ 往 頂埔', 1024, 29);
  const warning = flash === 'arriving' || flash === 'door-warning';
  ctx.fillStyle = warning && !flashOn ? '#315b78' : '#ffffff';
  ctx.textAlign = 'right';
  ctx.fillText(doorSide === 'left' ? '◀ 左側開門' : '右側開門 ▶', 2028, 29);

  const x0 = 48;
  const x1 = 2000;
  const y = 72;
  const X = (i: number) => x0 + (i / (stationNames.length - 1)) * (x1 - x0);
  ctx.strokeStyle = BANNAN_BLUE;
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(x0, y);
  ctx.lineTo(x1, y);
  ctx.stroke();
  ctx.strokeStyle = '#b6c2ca';
  ctx.beginPath();
  ctx.moveTo(displayDirection === 1 ? x0 : x1, y);
  ctx.lineTo(X(currentIndex), y);
  ctx.stroke();

  ctx.textAlign = 'center';
  for (let i = 0; i < stationNames.length; i++) {
    const current = i === currentIndex;
    const passed = displayDirection === 1 ? i < currentIndex : i > currentIndex;
    const arriving = current && flash === 'arriving';
    const next = i === nextIndex && flash === 'next';
    const blinking = arriving || next;
    const transfers = BANNAN_TRANSFERS[i] ?? [];
    const radius = transfers.length || current ? 16 : 11;
    const signalColor = arriving ? '#e65024' : '#d97706';
    ctx.fillStyle = blinking ? (flashOn ? signalColor : '#4d555b') : current ? BANNAN_BLUE : passed ? '#c3ced4' : '#ffffff';
    ctx.strokeStyle = blinking ? (flashOn ? signalColor : '#4d555b') : current ? '#e03131' : passed ? '#93a5af' : BANNAN_BLUE;
    ctx.lineWidth = current && !arriving ? 5 : 3;
    ctx.beginPath();
    ctx.arc(X(i), y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    if (current) {
      ctx.fillStyle = '#ffffff';
      ctx.font = `bold 12px ${FONT}`;
      ctx.fillText(String(i + 1), X(i), y + 4);
    }
    ctx.fillStyle = passed ? '#8a969e' : '#38566c';
    ctx.font = `bold 15px ${FONT}`;
    ctx.fillText(`BL${String(i + 1).padStart(2, '0')}`, X(i), 104);
    ctx.fillStyle = blinking ? signalColor : current ? '#123a5c' : passed ? '#8a969e' : '#39454f';
    const chars = Array.from(stationNames[i]);
    const nameSize = chars.length <= 3 ? 27 : chars.length === 4 ? 24 : chars.length === 5 ? 20 : 16;
    ctx.font = `${current || next ? 'bold ' : ''}${nameSize}px ${FONT}`;
    chars.forEach((character, row) => {
      ctx.fillText(character, X(i), 124 + row * (nameSize + 2));
    });
    transfers.forEach((transfer, j) => {
      const bx = X(i) - 44 + (j % 2) * 46;
      const by = 216 + Math.floor(j / 2) * 19;
      ctx.fillStyle = transfer.color;
      ctx.fillRect(bx, by, 42, 17);
      ctx.fillStyle = transfer.code === 'Y' || transfer.code === 'O' ? '#27313a' : '#ffffff';
      ctx.font = `bold 13px ${FONT}`;
      ctx.fillText(transfer.code === 'TRA' || transfer.code === 'THSR' ? transfer.label : transfer.code, bx + 21, by + 13, 40);
    });
  }
  ctx.restore();
}

/** Orange LED board text (本站 / 下一站). */
export function drawLedBoard(ctx: Ctx, w: number, h: number, text: string, flashOn = true): void {
  ctx.fillStyle = '#0a0d10';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = flashOn ? '#ffb020' : '#48351b';
  ctx.font = `bold ${Math.floor(h * 0.58)}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, h / 2 + 2, w - 20);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  for (let y = 0; y < h; y += 5) ctx.fillRect(0, y, w, 2);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}

/** Platform station name board seen through the open doors. */
export function drawPlatformSign(
  ctx: Ctx,
  w: number,
  h: number,
  stationName: string,
  direction: 1 | -1,
): void {
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = BANNAN_BLUE;
  ctx.fillRect(0, 0, w, 54);
  ctx.fillStyle = '#ffffff';
  ctx.font = `bold 34px ${FONT}`;
  ctx.textAlign = 'left';
  ctx.fillText('板南線', 28, 40);
  ctx.textAlign = 'right';
  ctx.font = `28px ${FONT}`;
  ctx.fillText(direction === 1 ? '往 台北南港展覽館' : '往 頂埔', w - 28, 40);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#123a5c';
  ctx.font = `bold 118px ${FONT}`;
  ctx.fillText(stationName, w / 2, 196);
  ctx.fillStyle = BANNAN_BLUE;
  ctx.fillRect(0, h - 26, w, 26);
  ctx.textAlign = 'left';
}
