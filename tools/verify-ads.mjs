// Headless verification: 20 carriage ad designs, random reshuffle per station.
// Usage: npm run build && node tools/verify-ads.mjs
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';

const PORT = 4184;
const CDP = 9338;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const server = spawn('python3', ['-m', 'http.server', String(PORT), '-d', 'dist'], { stdio: 'ignore' });
const chrome = spawn(process.env.CHROME_BIN || `${process.env.HOME}/workspace/baishatun-rendering-lab/.browsers/chrome-linux64/chrome`, [
  '--headless=new', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
  '--no-sandbox', '--disable-dev-shm-usage',
  '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding', '--run-all-compositor-stages-before-draw',
  `--user-data-dir=/tmp/mrt-ads-${Date.now()}`,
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

try {
  await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/?seg=600&lowfx=1&ts=10&max=20` });
  await waitFor('!!window.__mrt');
  await sleep(6000);
  const first = await evaluate('window.__mrt.adDesignIds()');
  console.log('initial ads', JSON.stringify(first));
  console.log('slots', first.length, 'unique', new Set(first).size);
  await shot('ads-carriage-1.png');

  // Manual reshuffle: every slot must change.
  await evaluate('window.__mrt.refreshAds()');
  await sleep(1200);
  const second = await evaluate('window.__mrt.adDesignIds()');
  console.log('reshuffled ads', JSON.stringify(second));
  console.log('slots changed', second.filter((id, i) => id !== first[i]).length, '/', second.length);
  await shot('ads-carriage-2.png');

  // Ride two stations: ads must reshuffle automatically per station.
  const seen = new Set([...first, ...second]);
  let prev = second;
  for (let s = 0; s < 2; s++) {
    await evaluate('window.__mrt.skipToStation()');
    await waitFor(`window.__mrt.journey.phase === 'running' && window.__mrt.phaseTimer() > 0.1`);
    await sleep(600);
    const cur = await evaluate('window.__mrt.adDesignIds()');
    console.log('station', await evaluate('window.__mrt.journey.station.name'),
      'changed slots', cur.filter((id, i) => id !== prev[i]).length, '/', cur.length,
      JSON.stringify(cur));
    cur.forEach((id) => seen.add(id));
    prev = cur;
  }
  await shot('ads-carriage-3.png');
  console.log('distinct designs seen', seen.size);
  console.log('draw calls', await evaluate('window.__mrt.drawCalls()'));
  console.log('page errors', pageErrors);
  if (pageErrors > 0) process.exitCode = 1;
} finally {
  ws.close(); chrome.kill(); server.kill();
}
