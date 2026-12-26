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
  const msg = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (msg.result?.exceptionDetails) throw new Error(JSON.stringify(msg.result.exceptionDetails).slice(0, 500));
  return msg.result?.result?.value;
};
const waitFor = async (expr, timeoutMs = 180000) => {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await evaluate(expr)) return true;
    await sleep(800);
  }
  throw new Error(`timeout waiting for ${expr}; phase=${await evaluate('window.__mrt?.journey.phase')}`);
};
mkdirSync('docs/screenshots', { recursive: true });
const shot = async (name) => {
  const msg = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(`docs/screenshots/${name}`, Buffer.from(msg.result.data, 'base64'));
  console.log('screenshot', name);
};
try {
  // seg long so we control arrivals; ts accelerates dwell/walk.
  await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/?seg=600&lowfx=1&ts=10` });
  await waitFor('!!window.__mrt');
  await sleep(7000);
  console.log('initial onboard', await evaluate('window.__mrt.passengerManager.getOnboardCount()'));
  // Ride to peak stations: 板橋->新埔->江子翠->龍山寺->西門->台北車站
  for (let s = 0; s < 5; s++) {
    await evaluate('window.__mrt.skipToStation()');
    await waitFor(`window.__mrt.journey.phase === 'running' && window.__mrt.phaseTimer() > 0.1`);
    await sleep(600);
    console.log('station', await evaluate('window.__mrt.journey.station.name'),
      'onboard', await evaluate('window.__mrt.passengerManager.getOnboardCount()'));
  }
  console.log('exchangeLog', JSON.stringify(await evaluate('window.__mrt.exchangeLog')));
  await sleep(4000); // boarding models stream in
  await shot('rush-hour-peak.png');
  console.log('draw calls', await evaluate('window.__mrt.drawCalls()'),
    'triangles', await evaluate('window.__mrt.triangles()'));
  const fps = await evaluate(`new Promise((resolve) => { let f = 0; const st = performance.now();
    const loop = () => { f++; if (performance.now() - st < 3000) requestAnimationFrame(loop); else resolve(f / 3); };
    requestAnimationFrame(loop); })`);
  console.log('headless fps (swiftshader, ts=10):', fps.toFixed(1));
  // Collision voice direct check + subtitle bubble DOM.
  console.log('collisionVoices', JSON.stringify(await evaluate('window.__mrt.sound.collisionVoices()')));
  // Emergency brake: mass fall, collisions, sheepish recovery.
  await evaluate(`window.__mrt.hud.setLeverNotch('EB')`);
  await sleep(1500);
  console.log('ragdolls', await evaluate('window.__mrt.passengerManager.getActiveRagdollCount()'),
    'queued', await evaluate('window.__mrt.passengerManager.getQueuedCount()'));
  await shot('rush-hour-eb-fall.png');
  let sawSheepish = false;
  for (let i = 0; i < 40; i++) {
    await sleep(700);
    const states = await evaluate(`window.__mrt.passengerManager.getGripInfo().map(g => g.state)`);
    if (states.includes('sheepish')) { sawSheepish = true; await shot('rush-hour-sheepish.png'); break; }
  }
  console.log('sawSheepish', sawSheepish);
  await sleep(6000);
  const grips = await evaluate(`window.__mrt.passengerManager.getGripInfo()`);
  console.log('final states', JSON.stringify(grips.reduce((a, g) => ((a[g.state] = (a[g.state] || 0) + 1), a), {})),
    'gripping', grips.filter((g) => g.grip).length, '/', grips.length);
  console.log('speech bubbles in DOM', await evaluate(`document.querySelectorAll('.speech-bubble').length`));
} finally {
  ws.close();
  chrome.kill();
  server.kill();
}
