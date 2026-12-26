import * as THREE from 'three';

/**
 * Carriage advertisements: 20 original fictional designs (no real
 * brands/trademarks), drawn procedurally on canvas textures and
 * randomly re-assigned to the ad slots at every station.
 *
 * Formats mirror common Taipei MRT placements:
 *  - 'lightbox'  wide strip above the windows / seats
 *  - 'banner'    long hanging-style banner on the ceiling fascia
 *  - 'poster'    vertical poster on the end bulkheads
 *  - 'sticker'   small window sticker
 */

export type AdFormat = 'lightbox' | 'banner' | 'poster' | 'sticker';

export interface AdDesign {
  id: string;
  category: string;
  brand: string;
  title: string;
  sub: string;
  badge: string;
  bg: string;
  accent: string;
  ink: string;
  motif: MotifKind;
}

type MotifKind =
  | 'cup' | 'signal' | 'card' | 'house' | 'book' | 'plane' | 'phone'
  | 'drop' | 'store' | 'shield' | 'dumbbell' | 'play' | 'bag' | 'car'
  | 'glasses' | 'tooth' | 'paw' | 'gamepad' | 'heart' | 'handrail';

export const AD_DESIGNS: AdDesign[] = [
  { id: 'tea', category: '手搖飲', brand: '山茶堂', title: '珍珠鮮奶茶', sub: '現煮黑糖珍珠．第二杯半價', badge: '買一送一', bg: '#fdf1e0', accent: '#c96a1e', ink: '#4a2c10', motif: 'cup' },
  { id: 'telecom', category: '電信', brand: '星訊電信', title: '5G 吃到飽', sub: '月付 499．全台收訊滿格', badge: '新申辦禮', bg: '#e6f0ff', accent: '#2563eb', ink: '#12294d', motif: 'signal' },
  { id: 'bank', category: '銀行信用卡', brand: '豐年銀行', title: '捷運聯名卡', sub: '搭車回饋 10%．自動加值', badge: '首刷禮', bg: '#eaf6ee', accent: '#1d8a4e', ink: '#123c24', motif: 'card' },
  { id: 'realty', category: '房仲', brand: '安居房屋', title: '捷運宅精選', sub: '步行 5 分鐘．首購優惠', badge: '新上架', bg: '#fff4e5', accent: '#d97b06', ink: '#4d2f05', motif: 'house' },
  { id: 'cram', category: '補習班', brand: '登峰補習班', title: '學測衝刺班', sub: '名師小班制．免費試聽', badge: '早鳥優惠', bg: '#fdeef4', accent: '#d6336c', ink: '#4d1228', motif: 'book' },
  { id: 'travel', category: '旅遊', brand: '島嶼旅行社', title: '日本賞櫻團', sub: '五天四夜．早鳥減八千', badge: '限量席次', bg: '#fdeef0', accent: '#e0527e', ink: '#4d1a2a', motif: 'plane' },
  { id: 'phone3c', category: '3C', brand: 'Nova 手機', title: '摺疊旗艦上市', sub: '舊換新最高折一萬二', badge: '新機發表', bg: '#eceafd', accent: '#5b5bd6', ink: '#23234d', motif: 'phone' },
  { id: 'skincare', category: '保養品', brand: '澄膚實驗室', title: '玻尿酸保濕', sub: '72 小時鎖水．敏感肌適用', badge: '醫美推薦', bg: '#e8f8f6', accent: '#0e9a8a', ink: '#0d3d37', motif: 'drop' },
  { id: 'cvs', category: '便利商店', brand: '日日便利店', title: '鮮食兩件 79 折', sub: '咖啡寄杯．全台門市適用', badge: '本週限定', bg: '#fff7e0', accent: '#e8a00c', ink: '#4d3803', motif: 'store' },
  { id: 'insurance', category: '保險', brand: '守護人壽', title: '旅平險 99 元起', sub: '線上投保．出發前一小時', badge: '安心出遊', bg: '#e9f2fb', accent: '#1d6fb8', ink: '#10334f', motif: 'shield' },
  { id: 'gym', category: '健身房', brand: '勁動健身', title: '首月 0 元入會', sub: '24 小時營業．教練課程', badge: '免費體驗', bg: '#f2f7e6', accent: '#6aa50c', ink: '#2c4205', motif: 'dumbbell' },
  { id: 'streaming', category: '串流影音', brand: '劇場 PLUS', title: '台劇原創首播', sub: '首月免費．4K 高畫質', badge: '獨家上架', bg: '#1f2430', accent: '#f5be18', ink: '#f4f6f8', motif: 'play' },
  { id: 'delivery', category: '美食外送', brand: '速達美食', title: '免運到家', sub: '新用戶首單折百元', badge: '30 分鐘送達', bg: '#fdeee6', accent: '#e85d1e', ink: '#4d2108', motif: 'bag' },
  { id: 'car', category: '汽車', brand: '馳風汽車', title: '電動休旅登場', sub: '續航 600 公里．試乘預約', badge: '上市優惠', bg: '#e9edf2', accent: '#3c5a78', ink: '#1c2c3c', motif: 'car' },
  { id: 'glasses', category: '眼鏡', brand: '明眸眼鏡', title: '配鏡 30 分鐘', sub: '第二副半價．免費驗光', badge: '學生優惠', bg: '#eef6fd', accent: '#2b7bbb', ink: '#14344d', motif: 'glasses' },
  { id: 'dental', category: '牙醫', brand: '皓齒牙醫', title: '隱形矯正諮詢', sub: '免費評估．分期零利率', badge: '預約制', bg: '#eafaf7', accent: '#12a594', ink: '#0d4038', motif: 'tooth' },
  { id: 'pet', category: '寵物', brand: '毛孩小舖', title: '天然寵糧 8 折', sub: '滿額免運．獸醫師推薦', badge: '會員日', bg: '#fdf3e3', accent: '#c9851e', ink: '#4d3408', motif: 'paw' },
  { id: 'game', category: '遊戲', brand: '星際遠征', title: '手遊公測開跑', sub: '登入送十連抽．跨平台', badge: '免費下載', bg: '#241f3d', accent: '#9b7ff0', ink: '#f0edff', motif: 'gamepad' },
  { id: 'charity', category: '公益宣導', brand: '台灣心基金會', title: '捐血一袋救人', sub: '全台捐血站．定期捐血', badge: '公益宣導', bg: '#fdecec', accent: '#d92b2b', ink: '#4d1010', motif: 'heart' },
  { id: 'mrt-psa', category: '捷運宣導', brand: '台北捷運', title: '緊握扶手', sub: '博愛座禮讓需要的人', badge: '乘車禮儀', bg: '#e6f2fb', accent: '#0070bd', ink: '#123a5c', motif: 'handrail' },
];

const FONT = '"Noto Sans TC","Microsoft JhengHei",sans-serif';
type Ctx = CanvasRenderingContext2D;

/** Simple original glyph per motif, drawn centred at (0,0) in a ~100px box. */
function drawMotif(ctx: Ctx, kind: MotifKind, accent: string, ink: string): void {
  ctx.fillStyle = accent;
  ctx.strokeStyle = accent;
  switch (kind) {
    case 'cup': {
      ctx.beginPath();
      ctx.moveTo(-30, -34); ctx.lineTo(30, -34); ctx.lineTo(22, 44); ctx.lineTo(-22, 44);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = ink; ctx.lineWidth = 7;
      ctx.beginPath(); ctx.moveTo(10, -34); ctx.lineTo(26, -58); ctx.stroke();
      ctx.fillStyle = ink;
      for (const [x, y] of [[-12, 30], [4, 36], [14, 24], [-4, 18]] as const) {
        ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2); ctx.fill();
      }
      break;
    }
    case 'signal': {
      for (let i = 0; i < 4; i++) ctx.fillRect(-42 + i * 24, 34 - i * 18, 16, 14 + i * 18);
      break;
    }
    case 'card': {
      ctx.beginPath(); ctx.roundRect(-52, -32, 104, 64, 10); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-52, -16, 104, 13);
      ctx.fillRect(-40, 12, 44, 9);
      break;
    }
    case 'house': {
      ctx.beginPath();
      ctx.moveTo(0, -48); ctx.lineTo(52, -6); ctx.lineTo(38, -6); ctx.lineTo(38, 42);
      ctx.lineTo(-38, 42); ctx.lineTo(-38, -6); ctx.lineTo(-52, -6);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-11, 8, 22, 34);
      break;
    }
    case 'book': {
      ctx.fillRect(-46, -40, 92, 82);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-38, -31, 34, 64);
      ctx.fillRect(4, -31, 34, 64);
      ctx.strokeStyle = accent; ctx.lineWidth = 4;
      for (let i = 0; i < 4; i++) {
        ctx.beginPath(); ctx.moveTo(-31, -16 + i * 14); ctx.lineTo(-11, -16 + i * 14); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(11, -16 + i * 14); ctx.lineTo(31, -16 + i * 14); ctx.stroke();
      }
      break;
    }
    case 'plane': {
      ctx.save(); ctx.rotate(-0.5);
      ctx.beginPath();
      ctx.moveTo(56, 0); ctx.lineTo(-8, -10); ctx.lineTo(-30, -44); ctx.lineTo(-44, -44);
      ctx.lineTo(-34, -6); ctx.lineTo(-52, -2); ctx.lineTo(-52, 8); ctx.lineTo(-34, 12);
      ctx.lineTo(-42, 38); ctx.lineTo(-28, 38); ctx.lineTo(-8, 14);
      ctx.closePath(); ctx.fill();
      ctx.restore();
      break;
    }
    case 'phone': {
      ctx.beginPath(); ctx.roundRect(-26, -50, 52, 100, 10); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-19, -40, 38, 74);
      ctx.fillStyle = accent;
      ctx.beginPath(); ctx.arc(0, 42, 4.5, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'drop': {
      ctx.beginPath();
      ctx.moveTo(0, -52);
      ctx.quadraticCurveTo(38, -2, 38, 18);
      ctx.quadraticCurveTo(38, 48, 0, 48);
      ctx.quadraticCurveTo(-38, 48, -38, 18);
      ctx.quadraticCurveTo(-38, -2, 0, -52);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.beginPath(); ctx.ellipse(-14, 16, 8, 14, 0.4, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'store': {
      ctx.fillRect(-44, -8, 88, 52);
      ctx.beginPath();
      ctx.moveTo(-52, -8); ctx.lineTo(-40, -40); ctx.lineTo(40, -40); ctx.lineTo(52, -8);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-30, 8, 26, 36);
      ctx.fillRect(8, 6, 28, 22);
      break;
    }
    case 'shield': {
      ctx.beginPath();
      ctx.moveTo(0, -50); ctx.lineTo(40, -36); ctx.lineTo(40, 6);
      ctx.quadraticCurveTo(40, 38, 0, 52);
      ctx.quadraticCurveTo(-40, 38, -40, 6);
      ctx.lineTo(-40, -36);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 9; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-18, 0); ctx.lineTo(-5, 14); ctx.lineTo(20, -16); ctx.stroke();
      break;
    }
    case 'dumbbell': {
      ctx.fillRect(-46, -8, 92, 16);
      ctx.fillRect(-58, -30, 16, 60);
      ctx.fillRect(-38, -22, 13, 44);
      ctx.fillRect(42, -30, 16, 60);
      ctx.fillRect(25, -22, 13, 44);
      break;
    }
    case 'play': {
      ctx.beginPath(); ctx.arc(0, 0, 46, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = ink === '#f4f6f8' ? '#1f2430' : '#ffffff';
      ctx.beginPath();
      ctx.moveTo(-14, -24); ctx.lineTo(26, 0); ctx.lineTo(-14, 24);
      ctx.closePath(); ctx.fill();
      break;
    }
    case 'bag': {
      ctx.beginPath();
      ctx.moveTo(-36, -22); ctx.lineTo(36, -22); ctx.lineTo(44, 46); ctx.lineTo(-44, 46);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = accent; ctx.lineWidth = 8;
      ctx.beginPath(); ctx.arc(0, -22, 18, Math.PI, 0); ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(0, 12, 13, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'car': {
      ctx.beginPath();
      ctx.moveTo(-56, 26); ctx.lineTo(-50, 2); ctx.lineTo(-26, -4); ctx.lineTo(-14, -28);
      ctx.lineTo(26, -28); ctx.lineTo(40, -4); ctx.lineTo(54, 4); ctx.lineTo(56, 26);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-12, -22, 34, 15);
      ctx.fillStyle = ink;
      for (const x of [-32, 34]) {
        ctx.beginPath(); ctx.arc(x, 28, 12, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(x, 28, 5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = ink;
      }
      break;
    }
    case 'glasses': {
      ctx.lineWidth = 8;
      ctx.beginPath(); ctx.arc(-27, 4, 22, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(27, 4, 22, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-5, -2); ctx.quadraticCurveTo(0, -10, 5, -2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-49, -2); ctx.lineTo(-60, -14); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(49, -2); ctx.lineTo(60, -14); ctx.stroke();
      break;
    }
    case 'tooth': {
      ctx.beginPath();
      ctx.moveTo(-34, -34);
      ctx.quadraticCurveTo(0, -48, 34, -34);
      ctx.quadraticCurveTo(46, -12, 36, 12);
      ctx.quadraticCurveTo(30, 44, 18, 44);
      ctx.quadraticCurveTo(8, 44, 4, 18);
      ctx.quadraticCurveTo(0, 10, -4, 18);
      ctx.quadraticCurveTo(-8, 44, -18, 44);
      ctx.quadraticCurveTo(-30, 44, -36, 12);
      ctx.quadraticCurveTo(-46, -12, -34, -34);
      ctx.fill();
      break;
    }
    case 'paw': {
      ctx.beginPath(); ctx.ellipse(0, 22, 28, 21, 0, 0, Math.PI * 2); ctx.fill();
      for (const [x, y, r] of [[-36, -2, 11], [-13, -18, 12], [13, -18, 12], [36, -2, 11]] as const) {
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      }
      break;
    }
    case 'gamepad': {
      ctx.beginPath(); ctx.roundRect(-56, -26, 112, 54, 26); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-40, -6, 26, 9);
      ctx.fillRect(-31.5, -14.5, 9, 26);
      for (const [x, y] of [[28, -12], [42, 2], [28, 14], [14, 2]] as const) {
        ctx.beginPath(); ctx.arc(x, y, 5.5, 0, Math.PI * 2); ctx.fill();
      }
      break;
    }
    case 'heart': {
      ctx.beginPath();
      ctx.moveTo(0, 44);
      ctx.bezierCurveTo(-58, 8, -44, -44, -18, -44);
      ctx.bezierCurveTo(-6, -44, 0, -34, 0, -26);
      ctx.bezierCurveTo(0, -34, 6, -44, 18, -44);
      ctx.bezierCurveTo(44, -44, 58, 8, 0, 44);
      ctx.fill();
      break;
    }
    case 'handrail': {
      // Triangular strap ring
      ctx.lineWidth = 9; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, -14); ctx.lineTo(34, 40); ctx.lineTo(-34, 40); ctx.closePath();
      ctx.stroke();
      ctx.fillRect(-4, -52, 8, 40);
      break;
    }
  }
}

function badgePill(ctx: Ctx, d: AdDesign, x: number, y: number, fontPx: number): void {
  ctx.font = `bold ${fontPx}px ${FONT}`;
  const w = ctx.measureText(d.badge).width + fontPx * 1.1;
  const h = fontPx * 1.55;
  ctx.fillStyle = d.accent;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, h / 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(d.badge, x + w / 2, y + h / 2 + 1);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}

/** Draw one ad design into a canvas of the given format size. */
export function drawAd(ctx: Ctx, w: number, h: number, d: AdDesign, format: AdFormat): void {
  ctx.fillStyle = d.bg;
  ctx.fillRect(0, 0, w, h);
  // Decorative accent blob / band
  ctx.fillStyle = d.accent;
  if (format === 'poster') {
    ctx.fillRect(0, h - h * 0.16, w, h * 0.16);
    ctx.globalAlpha = 0.14;
    ctx.beginPath(); ctx.arc(w * 0.85, h * 0.16, w * 0.42, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.save();
    ctx.translate(w / 2, h * 0.3);
    ctx.scale(w / 260, w / 260);
    drawMotif(ctx, d.motif, d.accent, d.ink);
    ctx.restore();
    ctx.textAlign = 'center';
    ctx.fillStyle = d.accent;
    ctx.font = `bold ${Math.floor(w * 0.085)}px ${FONT}`;
    ctx.fillText(d.brand, w / 2, h * 0.52);
    ctx.fillStyle = d.ink;
    ctx.font = `bold ${Math.floor(w * 0.135)}px ${FONT}`;
    ctx.fillText(d.title, w / 2, h * 0.64);
    ctx.globalAlpha = 0.75;
    ctx.font = `${Math.floor(w * 0.07)}px ${FONT}`;
    ctx.fillText(d.sub, w / 2, h * 0.72);
    ctx.globalAlpha = 1;
    ctx.textAlign = 'left';
    badgePill(ctx, d, w * 0.06, h * 0.045, Math.floor(w * 0.07));
    ctx.fillStyle = '#ffffff';
    ctx.font = `bold ${Math.floor(w * 0.075)}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(d.brand, w / 2, h - h * 0.055);
    ctx.textAlign = 'left';
    return;
  }
  if (format === 'sticker') {
    ctx.fillRect(0, 0, w, h * 0.2);
    ctx.save();
    ctx.translate(w * 0.26, h * 0.58);
    ctx.scale(h / 300, h / 300);
    drawMotif(ctx, d.motif, d.accent, d.ink);
    ctx.restore();
    ctx.fillStyle = '#ffffff';
    ctx.font = `bold ${Math.floor(h * 0.13)}px ${FONT}`;
    ctx.fillText(d.brand, w * 0.05, h * 0.15);
    ctx.fillStyle = d.ink;
    ctx.font = `bold ${Math.floor(h * 0.17)}px ${FONT}`;
    ctx.fillText(d.title, w * 0.46, h * 0.55);
    ctx.globalAlpha = 0.75;
    ctx.font = `${Math.floor(h * 0.1)}px ${FONT}`;
    ctx.fillText(d.badge, w * 0.46, h * 0.74);
    ctx.globalAlpha = 1;
    return;
  }
  // lightbox / banner: horizontal layout, motif right, text left
  const wide = format === 'banner';
  ctx.fillRect(0, h - h * 0.14, w, h * 0.14);
  ctx.globalAlpha = 0.13;
  ctx.beginPath(); ctx.arc(w * 0.9, h * 0.42, h * 0.85, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1;
  ctx.save();
  ctx.translate(w - h * 0.72, h * 0.44);
  ctx.scale(h / 190, h / 190);
  drawMotif(ctx, d.motif, d.accent, d.ink);
  ctx.restore();
  const pad = w * 0.045;
  ctx.fillStyle = d.accent;
  ctx.font = `bold ${Math.floor(h * 0.17)}px ${FONT}`;
  ctx.fillText(d.brand, pad, h * 0.3);
  ctx.fillStyle = d.ink;
  ctx.font = `bold ${Math.floor(h * (wide ? 0.34 : 0.36))}px ${FONT}`;
  ctx.fillText(d.title, pad, h * 0.63);
  ctx.globalAlpha = 0.78;
  ctx.font = `${Math.floor(h * 0.15)}px ${FONT}`;
  ctx.fillText(d.sub, pad, h * 0.81);
  ctx.globalAlpha = 1;
  badgePill(ctx, d, w - h * 2.1, h * 0.1, Math.floor(h * 0.15));
}

const FORMAT_SIZE: Record<AdFormat, [number, number]> = {
  lightbox: [768, 196],
  banner: [1024, 160],
  poster: [512, 720],
  sticker: [512, 256],
};

const textureCache = new Map<string, THREE.CanvasTexture>();

/** Cached canvas texture for a design+format (null outside the browser). */
export function adTexture(design: AdDesign, format: AdFormat): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const key = `${design.id}:${format}`;
  const hit = textureCache.get(key);
  if (hit) return hit;
  const [w, h] = FORMAT_SIZE[format];
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  drawAd(ctx, w, h, design, format);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  textureCache.set(key, tex);
  return tex;
}

/**
 * Pick `slotCount` design indices with no adjacent duplicates and,
 * where possible, no slot keeping its previous design (so every
 * station visibly reshuffles). Sampling without replacement when
 * slots <= designs guarantees uniqueness across the whole car.
 */
export function assignAds(
  slotCount: number,
  previous: number[] = [],
  rng: () => number = Math.random,
): number[] {
  const pool = AD_DESIGNS.map((_, i) => i);
  // Fisher-Yates
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const result: number[] = [];
  const used = new Set<number>();
  for (let s = 0; s < slotCount; s++) {
    let pick = pool.find(
      (i) => !used.has(i) && i !== previous[s] && i !== result[s - 1],
    );
    if (pick === undefined) {
      // Pool exhausted (slots > designs) or constraints unsatisfiable:
      // allow reuse, still avoiding neighbours and previous when possible.
      pick =
        pool.find((i) => i !== previous[s] && i !== result[s - 1]) ??
        pool.find((i) => i !== result[s - 1]) ??
        pool[0];
    }
    result.push(pick);
    used.add(pick);
    if (used.size === pool.length) used.clear();
  }
  return result;
}
