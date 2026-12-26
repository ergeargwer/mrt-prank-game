// Headless verification: ride 5 stations, screenshot dwell/departure,
// log exchange counts + roster overlap, emergency-stop regression.
// Usage: npm run build && node tools/verify-stations.mjs
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';

const PORT = 4179;
const CDP = 9333;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const server = spawn('python3', ['-m', 'http.server', String(PORT), '-d', 'dist'], {
  stdio: 'ignore',
});
const chrome = spawn(process.env.CHROME_BIN || `${process.env.HOME}/workspace/baishatun-rendering-lab/.browsers/chrome-linux64/chrome`, [
  '--headless=new',
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
  '--no-sandbox',
  '--disable-dev-shm-usage',
  '--disable-background-timer-throttling',
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding',
  '--run-all-compositor-stages-before-draw',
  `--user-data-dir=/tmp/mrt-verify-${Date.now()}`,
  `--remote-debugging-port=${CDP}`,
  '--window-size=960,540',
  'about:blank',
], { stdio: 'ignore' });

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
            console.log('PAGE EXCEPTION', JSON.stringify(msg.params).slice(0, 800));
          }
          if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
            console.log('PAGE CONSOLE ERROR', JSON.stringify(msg.params.args).slice(0, 500));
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

const waitFor = async (expr, timeoutMs = 60000) => {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await evaluate(expr)) return true;
    console.log('waiting', expr, 'phase=', await evaluate('window.__mrt?.journey.phase'), 'timer=', await evaluate('window.__mrt?.phaseTimer?.()'), 'speed=', await evaluate('window.__mrt?.game.speedKmh'), 'over=', await evaluate('window.__mrt?.game.isGameOver'));
    await sleep(1000);
  }
  throw new Error(`timeout waiting for ${expr}`);
};

mkdirSync('docs/screenshots', { recursive: true });
const shot = async (name) => {
  const msg = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(`docs/screenshots/${name}`, Buffer.from(msg.result.data, 'base64'));
  console.log('screenshot', name);
};

try {
  await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/?seg=600&lowfx=1&ts=25` });
  await waitFor('!!window.__mrt');
  await sleep(6000); // initial models load
  await shot('station-running-bannan.png');

  const rosters = [];
  rosters.push(await evaluate('window.__mrt.passengerManager.getOnboardPoolIds()'));
  for (let s = 0; s < 5; s++) {
    console.log('frames in 2s', await evaluate(`new Promise((r)=>{let n=0;const s=performance.now();const l=()=>{n++;if(performance.now()-s<2000)requestAnimationFrame(l);else r(n)};requestAnimationFrame(l)})`));
    await evaluate('window.__mrt.skipToStation()');
    await waitFor(`window.__mrt.journey.phase === 'dwelling'`);
    await sleep(900); // mid-exchange walk
    if (s === 0) await shot('station-dwelling-exchange.png');
    if (s === 2) await shot('station-dwelling-exchange-3.png');
    await waitFor(`window.__mrt.journey.phase === 'running'`, 40000);
    await sleep(800);
    rosters.push(await evaluate('window.__mrt.passengerManager.getOnboardPoolIds()'));
    if (s === 0) await shot('station-departed-new-roster.png');
    console.log(
      'station done',
      await evaluate(`window.__mrt.journey.station.name`),
      'level',
      await evaluate('window.__mrt.journey.level'),
      'onboard',
      rosters[rosters.length - 1].length,
    );
  }

  const log = await evaluate('window.__mrt.exchangeLog');
  console.log('exchangeLog', JSON.stringify(log, null, 1));
  for (let i = 1; i < rosters.length; i++) {
    const prev = new Set(rosters[i - 1]);
    const overlap = rosters[i].filter((id) => prev.has(id)).length;
    console.log(
      `roster overlap station ${i}: ${overlap}/${rosters[i].length} = ${(overlap / rosters[i].length).toFixed(2)}`,
    );
  }

  // Lever drag regression (prototype B quadrant): P3 -> B2 -> locked -> EB.
  const dragLever = async (pos01) => {
    const rect = await evaluate(`(() => { const r = document.querySelector('#lever-svg').getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
    const x = rect.x + rect.w * 0.55;
    const yFor = (p) => rect.y + rect.h * ((70 + p * 420) / 560);
    const cur = await evaluate('window.__mrt.hud.leverPosition');
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y: yFor(cur), button: 'left', clickCount: 1 });
    for (let i = 1; i <= 8; i++) {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: yFor(cur + (pos01 - cur) * i / 8), button: 'left' });
      await sleep(60);
    }
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y: yFor(pos01), button: 'left', clickCount: 1 });
    await sleep(700);
    console.log('lever drag to', pos01, '-> notch', await evaluate('window.__mrt.hud.leverNotch'),
      'pos', await evaluate('window.__mrt.hud.leverPosition'),
      'speed', await evaluate('Math.round(window.__mrt.game.speedKmh)'),
      'ragdolls', await evaluate('window.__mrt.passengerManager.getActiveRagdollCount()'));
  };
  await dragLever(0.125); // P3
  await shot('lever-power-p3.png');
  await sleep(2500);
  await dragLever(0.75); // B2
  await shot('lever-brake-b2.png');
  await sleep(2500);
  await evaluate('window.__mrt.skipToStation()');
  await waitFor(`window.__mrt.journey.phase === 'dwelling'`);
  await sleep(900);
  console.log('lever locked during dwell:', await evaluate('window.__mrt.hud.isLeverLocked'),
    'notch', await evaluate('window.__mrt.hud.leverNotch'));
  await shot('lever-locked-dwelling.png');
  await waitFor(`window.__mrt.journey.phase === 'running'`, 40000);
  await sleep(800);

  // Prank regression: speed up, then drag lever to EB.
  await evaluate('window.__mrt.game.rage = 0');
  await dragLever(0); // P4
  await sleep(3000);
  await evaluate('window.__mrt.game.rage = 0');
  await dragLever(1); // EB
  await sleep(2500);
  const downed = await evaluate('window.__mrt.passengerManager.getActiveRagdollCount()');
  await shot('station-emergency-ragdoll.png');
  await sleep(9000);
  const downedLater = await evaluate('window.__mrt.passengerManager.getActiveRagdollCount()');
  console.log('ragdolls after emergency:', downed, '-> after recovery wait:', downedLater);

  const fps = await evaluate(`new Promise((resolve) => {
    let frames = 0; const start = performance.now();
    const loop = () => { frames++; if (performance.now() - start < 3000) requestAnimationFrame(loop); else resolve(frames / 3); };
    requestAnimationFrame(loop);
  })`);
  console.log('headless fps (swiftshader):', fps.toFixed(1));
  console.log('draw calls:', await evaluate('window.__mrt.drawCalls()'));
  console.log('triangles:', await evaluate('window.__mrt.triangles()'));
} finally {
  ws.close();
  chrome.kill();
  server.kill();
}
