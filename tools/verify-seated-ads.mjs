// Headless verification: >70% seated at every density + ortho ads ~1/3.
// Usage: npm run build && node tools/verify-seated-ads.mjs
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';

const PORT = 4186;
const CDP = 9340;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const server = spawn('python3', ['-m', 'http.server', String(PORT), '-d', 'dist'], { stdio: 'ignore' });
const chrome = spawn(process.env.CHROME_BIN || `${process.env.HOME}/workspace/baishatun-rendering-lab/.browsers/chrome-linux64/chrome`, [
  '--headless=new', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
  '--no-sandbox', '--disable-dev-shm-usage',
  '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding', '--run-all-compositor-stages-before-draw',
  `--user-data-dir=/tmp/mrt-seated-${Date.now()}`,
  `--remote-debugging-port=${CDP}`, '--window-size=1440,900', 'about:blank',
], { stdio: 'ignore' });

let pageErrors = 0;
async function cdpClient() {
  for (let i = 0; i < 50; i++) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json();
      const page = targets.find((t) => t.type === 'page');
      if (page) {
        const ws = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((r) => ws.addEventListener('open', r, { once: true }));
        let id = 0;
        const pending = new Map();
        ws.addEventListener('message', (ev) => {
          const msg = JSON.parse(ev.data);
          if (msg.method === 'Runtime.exceptionThrown') { pageErrors++; console.log('PAGE EXCEPTION', JSON.stringify(msg.params).slice(0, 600)); }
          if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
        });
        const send = (method, params = {}) => new Promise((resolve) => {
          const mid = ++id; pending.set(mid, resolve);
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
await send('Page.enable'); await send('Runtime.enable');
await send('Page.bringToFront');
await send('Emulation.setFocusEmulationEnabled', { enabled: true });
const evaluate = async (expression) => {
  const msg = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (msg.result?.exceptionDetails) throw new Error(JSON.stringify(msg.result.exceptionDetails).slice(0, 600));
  return msg.result?.result?.value;
};
const waitFor = async (expr, timeoutMs = 180000) => {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await evaluate(expr)) return;
    await sleep(800);
  }
  throw new Error(`timeout: ${expr}`);
};
mkdirSync('docs/screenshots', { recursive: true });
const shot = async (name) => {
  const msg = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(`docs/screenshots/${name}`, Buffer.from(msg.result.data, 'base64'));
  console.log('screenshot', name);
};

const ORTHO_IDS = ['ortho-clinic', 'rehab', 'physio', 'brace', 'patch',
  'calcium', 'fall-alarm', 'cane', 'spine', 'icepack'];
let failures = 0;
const check = (label, ok, detail) => {
  console.log(ok ? 'PASS' : 'FAIL', label, detail);
  if (!ok) failures++;
};

try {
  await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/?seg=600&lowfx=1&ts=10&dev=1` });
  await waitFor('!!window.__mrt');
  await sleep(6000);

  // Seated ratio at every density (fresh spawn each time).
  for (const count of [16, 20, 24, 32, 40]) {
    await evaluate(`window.__mrt.passengerManager.spawnPassengers(${count})`);
    await sleep(2500);
    const stats = await evaluate('window.__mrt.passengerManager.getBehaviorStats()');
    check(`seated ratio @${count}`, stats.seatedRatio > 0.7,
      `seated ${stats.seatedCount}/${stats.onboard} = ${stats.seatedRatio} (slots ${stats.seatedSlots})`);
    if (count === 40) {
      console.log('drawCalls', await evaluate('window.__mrt.drawCalls()'),
        'triangles', await evaluate('window.__mrt.triangles()'));
      await shot('seated-70-rush.png');
    }
    if (count === 20) await shot('seated-70-normal.png');
  }

  // Ortho ad share across reshuffles (14 slots, expect 5 ortho each).
  const seenOrtho = new Set();
  for (let round = 0; round < 6; round++) {
    await evaluate('window.__mrt.refreshAds()');
    await sleep(400);
    const ids = await evaluate('window.__mrt.adDesignIds()');
    const ortho = ids.filter((id) => ORTHO_IDS.includes(id));
    ortho.forEach((id) => seenOrtho.add(id));
    check(`ortho ads round ${round}`, ortho.length === 5 && new Set(ids).size === ids.length,
      `${ortho.length}/${ids.length} ortho: ${ortho.join(',')}`);
  }
  console.log('ortho designs seen', seenOrtho.size, '/ 10');
  await shot('ads-ortho.png');

  // Ride a few stations: exchange keeps seated ratio >70%.
  for (let s = 0; s < 4; s++) {
    await evaluate('window.__mrt.skipToStation()');
    await waitFor(`window.__mrt.journey.phase === 'running' && window.__mrt.phaseTimer() > 0.1`);
    await sleep(600);
    const stats = await evaluate('window.__mrt.passengerManager.getBehaviorStats()');
    check(`seated ratio after exchange ${s}`, stats.seatedRatio > 0.7,
      `${await evaluate('window.__mrt.journey.station.name')} seated ${stats.seatedCount}/${stats.onboard} = ${stats.seatedRatio}`);
  }

  console.log('page errors', pageErrors);
  if (pageErrors > 0 || failures > 0) process.exitCode = 1;
} finally {
  ws.close(); chrome.kill(); server.kill();
}
