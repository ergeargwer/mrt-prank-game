import * as THREE from 'three';

/**
 * Carriage advertisements: 30 original fictional designs (no real
 * brands/trademarks), drawn procedurally on canvas textures and
 * randomly re-assigned to the ad slots at every station. Ten are
 * orthopaedic/rehab/fall-injury themed (2026-12-27 user direction:
 * 增加很多骨科廣告, hinting fall victims should visit them) and are
 * weighted to about a third of the slots each station.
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
  /** Orthopaedic / rehab / fall-injury themed; weighted in assignAds. */
  ortho?: boolean;
}

type MotifKind =
  | 'cup' | 'signal' | 'card' | 'house' | 'book' | 'plane' | 'phone'
  | 'drop' | 'store' | 'shield' | 'dumbbell' | 'play' | 'bag' | 'car'
  | 'glasses' | 'tooth' | 'paw' | 'gamepad' | 'heart' | 'handrail'
  | 'bone' | 'cross' | 'steps' | 'brace' | 'patch' | 'pill' | 'bell'
  | 'cane' | 'spine' | 'bandage';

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
  // ---- Orthopaedic / rehab / fall-injury block (all fictional) ----
  { id: 'ortho-clinic', category: '骨科診所', brand: '安骨骨科診所', title: '跌倒了嗎？骨科免等', sub: '扭傷拉傷．當日看診', badge: '免預約', bg: '#e8f4fb', accent: '#0e7bb8', ink: '#0d3550', motif: 'bone', ortho: true },
  { id: 'rehab', category: '復健科', brand: '樂活復健科', title: '跌傷復健找我們', sub: '電療熱敷．徒手治療', badge: '健保特約', bg: '#eaf7ee', accent: '#1d9a5f', ink: '#0f4028', motif: 'cross', ortho: true },
  { id: 'physio', category: '物理治療', brand: '步步物理治療所', title: '扭傷拉傷別硬撐', sub: '運動復健．肌力訓練', badge: '首次評估免費', bg: '#fdf3e3', accent: '#d98a06', ink: '#4d3405', motif: 'steps', ortho: true },
  { id: 'brace', category: '護具', brand: '穩膝護具', title: '護膝護腰跌不怕', sub: '支撐加壓．透氣不悶熱', badge: '第二件半價', bg: '#eef0fb', accent: '#4a55c4', ink: '#1d2450', motif: 'brace', ortho: true },
  { id: 'patch', category: '痠痛貼布', brand: '貼貼樂', title: '摔到哪裡貼哪裡', sub: '涼感鎮痛．八小時長效', badge: '買二送一', bg: '#e6f7f5', accent: '#0a9a8c', ink: '#0a3d38', motif: 'patch', ortho: true },
  { id: 'calcium', category: '鈣片保健', brand: '骨力鈣', title: '骨頭硬朗不怕跌', sub: '鈣加維生素D．每日一錠', badge: '會員價', bg: '#fdf6e0', accent: '#c79a0a', ink: '#4a3a05', motif: 'pill', ortho: true },
  { id: 'fall-alarm', category: '跌倒警報器', brand: '安心守護', title: '跌倒自動求救', sub: '偵測跌倒．即時通知家人', badge: '首月免費', bg: '#fdecec', accent: '#d92b2b', ink: '#4d1010', motif: 'bell', ortho: true },
  { id: 'cane', category: '助行器', brand: '扶手杖', title: '站穩每一步', sub: '輕量鋁合金．高度可調', badge: '敬老優惠', bg: '#f3ece2', accent: '#8a5a2b', ink: '#3d2810', motif: 'cane', ortho: true },
  { id: 'spine', category: '整脊中心', brand: '脊安整脊中心', title: '閃到腰？找我們', sub: '脊椎調理．姿勢矯正', badge: '預約制', bg: '#eceafd', accent: '#6a4ac4', ink: '#281a50', motif: 'spine', ortho: true },
  { id: 'icepack', category: '急救用品', brand: '急救小包', title: '扭傷先冰敷', sub: '冷熱兩用．隨身攜帶', badge: '超商有售', bg: '#e6f2fb', accent: '#2b7bbb', ink: '#14344d', motif: 'bandage', ortho: true },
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
    case 'bone': {
      ctx.save(); ctx.rotate(-0.7);
      ctx.fillRect(-34, -11, 68, 22);
      for (const [x, y] of [[-38, -14], [-38, 14], [38, -14], [38, 14]] as const) {
        ctx.beginPath(); ctx.arc(x, y, 15, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
      break;
    }
    case 'cross': {
      ctx.beginPath(); ctx.arc(0, 0, 48, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-11, -30, 22, 60);
      ctx.fillRect(-30, -11, 60, 22);
      break;
    }
    case 'steps': {
      ctx.beginPath(); ctx.ellipse(-20, 18, 15, 26, 0.25, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(20, -20, 15, 26, 0.25, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(-30, 48, 8, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(10, 10, 8, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'brace': {
      ctx.beginPath(); ctx.roundRect(-26, -50, 52, 100, 16); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-26, -34, 52, 9);
      ctx.fillRect(-26, 25, 52, 9);
      ctx.beginPath(); ctx.arc(0, 0, 15, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = accent;
      ctx.beginPath(); ctx.arc(0, 0, 7, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'patch': {
      ctx.save(); ctx.rotate(-0.18);
      ctx.beginPath(); ctx.roundRect(-46, -34, 92, 68, 10); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.roundRect(-30, -20, 60, 40, 7); ctx.fill();
      ctx.restore();
      break;
    }
    case 'pill': {
      ctx.save(); ctx.rotate(-0.6);
      ctx.beginPath(); ctx.roundRect(-48, -19, 96, 38, 19); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.roundRect(0, -19, 48, 38, 19); ctx.fill();
      ctx.fillRect(0, -19, 20, 38);
      ctx.restore();
      break;
    }
    case 'bell': {
      ctx.beginPath();
      ctx.moveTo(0, -46);
      ctx.quadraticCurveTo(34, -40, 34, 6);
      ctx.lineTo(44, 30); ctx.lineTo(-44, 30); ctx.lineTo(-34, 6);
      ctx.quadraticCurveTo(-34, -40, 0, -46);
      ctx.fill();
      ctx.beginPath(); ctx.arc(0, 42, 10, 0, Math.PI * 2); ctx.fill();
      ctx.lineWidth = 7; ctx.lineCap = 'round';
      for (const dir of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(dir * 30, -28, 18, dir > 0 ? -1.1 : Math.PI - 0.5, dir > 0 ? 0.5 : Math.PI + 1.1, dir < 0);
        ctx.stroke();
      }
      break;
    }
    case 'cane': {
      ctx.lineWidth = 11; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(6, -34, 20, Math.PI, Math.PI * 2.15);
      ctx.lineTo(26, 48);
      ctx.stroke();
      ctx.fillRect(12, 46, 28, 9);
      break;
    }
    case 'spine': {
      for (let i = 0; i < 5; i++) {
        const w = 54 - Math.abs(i - 2) * 7;
        const x = Math.sin(i * 1.1) * 7;
        ctx.beginPath();
        ctx.roundRect(x - w / 2, -50 + i * 21, w, 15, 6);
        ctx.fill();
      }
      break;
    }
    case 'bandage': {
      for (const rot of [0.7, -0.7]) {
        ctx.save(); ctx.rotate(rot);
        ctx.beginPath(); ctx.roundRect(-52, -15, 104, 30, 15); ctx.fill();
        ctx.restore();
      }
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.roundRect(-17, -17, 34, 34, 7); ctx.fill();
      ctx.fillStyle = accent;
      for (const [x, y] of [[-8, -8], [8, -8], [-8, 8], [8, 8]] as const) {
        ctx.beginPath(); ctx.arc(x, y, 3.2, 0, Math.PI * 2); ctx.fill();
      }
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
 * Orthopaedic/rehab designs are weighted to about a third of the
 * slots (2026-12-27: 增加很多骨科廣告), spread evenly along the car.
 */
export function assignAds(
  slotCount: number,
  previous: number[] = [],
  rng: () => number = Math.random,
): number[] {
  const shuffle = (items: number[]): number[] => {
    const arr = [...items];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  };
  const orthoPool = shuffle(
    AD_DESIGNS.map((d, i) => (d.ortho ? i : -1)).filter((i) => i >= 0),
  );
  const normalPool = shuffle(
    AD_DESIGNS.map((d, i) => (d.ortho ? -1 : i)).filter((i) => i >= 0),
  );
  // About a third of the slots go to ortho designs, evenly spaced
  // with a random phase so the pattern shifts each station.
  const orthoTarget = Math.min(orthoPool.length, Math.round(slotCount / 3));
  const orthoSlots = new Set<number>();
  if (orthoTarget > 0) {
    const phase = rng();
    for (let k = 0; k < orthoTarget; k++) {
      orthoSlots.add(Math.floor(((k + phase) * slotCount) / orthoTarget) % slotCount);
    }
  }
  const result: number[] = [];
  const used = new Set<number>();
  for (let s = 0; s < slotCount; s++) {
    const pool = orthoSlots.has(s) ? orthoPool : normalPool;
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
    if (used.size === AD_DESIGNS.length) used.clear();
  }
  return result;
}
