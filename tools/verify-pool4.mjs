// Headless verification: pool4 idea characters (passenger-150..169).
// Pool size 170, 20 dedicated labels, all 20 GLBs + 40 dedicated mp3s
// fetchable, seeded spawn puts pool4 passengers aboard and their
// models load without page errors, dedicated voice + subtitle text.
// Usage: npm run build && node tools/verify-pool4.mjs
import { spawn } from 'node:child_process';

const PORT = 4187;
const CDP = 9341;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Replicate PassengerManager.spawnPassengers shuffle to find a seed
// whose 40-person draw includes several pool4 ids (150..169).
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
let seed = 1;
let pool4Aboard = [];
for (; seed < 500; seed++) {
  const rng = mulberry32(seed);
  const ids = Array.from({ length: 170 }, (_, i) => i).filter((id) => id !== 6);
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  pool4Aboard = ids.slice(0, 39).filter((id) => id >= 150);
  if (pool4Aboard.length >= 5) break;
}
console.log('seed', seed, 'expected pool4 aboard', pool4Aboard);

const server = spawn('python3', ['-m', 'http.server', String(PORT), '-d', 'dist'], {
  stdio: 'ignore',
});
const chrome = spawn(process.env.CHROME_BIN || `${process.env.HOME}/workspace/baishatun-rendering-lab/.browsers/chrome-linux64/chrome`, [
  '--headless=new',
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
  '--no-sandbox',
  '--disable-dev-shm-usage',
  '--autoplay-policy=no-user-gesture-required',
  '--disable-background-timer-throttling',
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding',
  '--run-all-compositor-stages-before-draw',
  `--user-data-dir=/tmp/mrt-pool4-verify-${Date.now()}`,
  `--remote-debugging-port=${CDP}`,
  '--window-size=1180,820',
  'about:blank',
], { stdio: 'ignore' });

let pageErrors = 0;
async function cdpClient() {
  for (let i = 0; i < 50; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${CDP}/json/list`);
      const targets = await res.json();
      const page = targets.find((t) => t.type === 'page');
      if (page) {
        const ws = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((r) => ws.addEventListener('open', r, { once: true }));
        let id = 0;
        const pending = new Map();
        ws.addEventListener('message', (ev) => {
          const msg = JSON.parse(ev.data);
          if (msg.method === 'Runtime.exceptionThrown') {
            pageErrors++;
            console.log('PAGE EXCEPTION', JSON.stringify(msg.params).slice(0, 600));
          }
          if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
            pageErrors++;
            console.log('PAGE CONSOLE ERROR', JSON.stringify(msg.params.args).slice(0, 400));
          }
          if (msg.id && pending.has(msg.id)) {
            pending.get(msg.id)(msg);
            pending.delete(msg.id);
          }
        });
        const send = (method, params = {}) =>
          new Promise((resolve) => {
            const mid = ++id;
            pending.set(mid, resolve);
            ws.send(JSON.stringify({ id: mid, method, params }));
          });
        return { send, ws };
      }
    } catch { /* retry */ }
    await sleep(300);
  }
  throw new Error('CDP not available');
}

const { send, ws } = await cdpClient();
await send('Page.enable');
await send('Runtime.enable');
await send('Page.bringToFront');
await send('Emulation.setFocusEmulationEnabled', { enabled: true });

const evaluate = async (expression) => {
  const msg = await send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (msg.result?.exceptionDetails) {
    throw new Error(JSON.stringify(msg.result.exceptionDetails).slice(0, 500));
  }
  return msg.result?.result?.value;
};

let failures = 0;
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${extra}`);
  if (!ok) failures++;
};

try {
  await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/?seg=600&lowfx=1&ts=4` });
  for (let i = 0; i < 60 && !(await evaluate('!!window.__mrt')); i++) await sleep(1000);
  await sleep(3000);

  check('pool size 170', (await evaluate('window.__mrt.poolSize')) === 170);
  const labels = await evaluate('window.__mrt.dedicatedVoiceLabels');
  check('20 dedicated labels', labels.length === 20, JSON.stringify(labels));

  // Every pool4 GLB + dedicated mp3 fetchable with sane size / magic.
  const assets = await evaluate(`(async () => {
    const out = [];
    for (let i = 150; i < 170; i++) {
      const r = await fetch('models/passenger-' + i + '.glb');
      const buf = new Uint8Array(await r.arrayBuffer());
      const magic = String.fromCharCode(...buf.slice(0, 4));
      out.push({ kind: 'glb', i, status: r.status, bytes: buf.length, magic });
      for (const n of [1, 2]) {
        const v = await fetch('audio/voices/dedicated/passenger-' + i + '-' + n + '.mp3');
        const vb = await v.arrayBuffer();
        out.push({ kind: 'mp3', i, n, status: v.status, bytes: vb.byteLength });
      }
    }
    return out;
  })()`);
  const badAssets = assets.filter(
    (a) => a.status !== 200 || a.bytes < 5000 || (a.kind === 'glb' && a.magic !== 'glTF'),
  );
  check('20 GLB + 40 mp3 fetchable', assets.length === 60 && badAssets.length === 0,
    badAssets.length ? JSON.stringify(badAssets) : '');

  // Seeded spawn: pool4 passengers aboard, models load (no errors).
  await evaluate(`window.__mrt.passengerManager.spawnPassengers(40, (() => {
    let a = ${seed} >>> 0;
    return () => {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  })())`);
  await sleep(5000);
  const onboard = await evaluate('window.__mrt.passengerManager.getOnboardPoolIds()');
  const aboardPool4 = onboard.filter((id) => id >= 150);
  check('pool4 aboard after spawn', aboardPool4.length >= 5,
    `onboard=${onboard.length} pool4=${JSON.stringify(aboardPool4)}`);
  console.log('draw calls', await evaluate('window.__mrt.drawCalls()'),
    'triangles', await evaluate('window.__mrt.triangles()'));

  // Dedicated voice: unlock audio, complaint line + collision priority.
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 300, y: 300, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 300, y: 300, button: 'left', clickCount: 1 });
  await sleep(600);
  const dedicated = await evaluate(`window.__mrt.sound.dedicatedVoice('買菜大姐')`);
  check('dedicatedVoice 買菜大姐', !!dedicated && dedicated.label === '買菜大姐',
    JSON.stringify(dedicated));
  const collision = await evaluate(`window.__collision = window.__mrt.sound.collisionVoices({
    victim: { label: '進香團香客', ageYears: 34 },
    striker: { label: '上班族男', ageYears: 33 },
  })`);
  check('collision victim dedicated line',
    !!collision && /進香旗|平安符/.test(collision.victim),
    JSON.stringify(collision));
  // Subtitle bubble carries the dedicated line text + translation.
  await evaluate(`window.__mrt.hud.spawnSpeechBubble(
    400, 300, window.__collision.victim, 'victim', window.__collision.victimTranslation)`);
  const bubble = await evaluate(
    `document.querySelector('.speech-bubble')?.textContent ?? ''`);
  check('subtitle bubble renders dedicated line',
    bubble.includes(collision.victim), bubble);
  await sleep(1500);

  check('no page errors', pageErrors === 0, `errors=${pageErrors}`);
  console.log(failures === 0 ? 'POOL4 VERIFY OK' : `POOL4 VERIFY FAILURES=${failures}`);
  if (failures > 0) process.exitCode = 1;
} finally {
  ws.close();
  chrome.kill();
  server.kill();
}
