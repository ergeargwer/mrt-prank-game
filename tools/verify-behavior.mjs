// Headless verification: 150 behaviour variants + voice prime/fallback.
// Usage: npm run build && node tools/verify-behavior.mjs
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';

const PORT = 4183;
const CDP = 9337;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const server = spawn('python3', ['-m', 'http.server', String(PORT), '-d', 'dist'], { stdio: 'ignore' });
const chrome = spawn(process.env.CHROME_BIN || `${process.env.HOME}/workspace/baishatun-rendering-lab/.browsers/chrome-linux64/chrome`, [
  '--headless=new', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
  '--no-sandbox', '--disable-dev-shm-usage',
  '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding', '--run-all-compositor-stages-before-draw',
  `--user-data-dir=/tmp/mrt-behavior-${Date.now()}`,
  `--remote-debugging-port=${CDP}`, '--window-size=1180,820', 'about:blank',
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
  await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/?seg=600&lowfx=1&ts=10&dev=1` });
  await waitFor('!!window.__mrt');
  await sleep(5000);
  console.log('initial stats', JSON.stringify(await evaluate('window.__mrt.passengerManager.getBehaviorStats()')));
  console.log('voice test button', await evaluate(`!!document.querySelector('.voice-test')`));

  // Real pointer gesture: primes AudioContext + speechSynthesis.
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 300, y: 300, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 300, y: 300, button: 'left', clickCount: 1 });
  await sleep(1200);
  console.log('sound after gesture', JSON.stringify(await evaluate('window.__mrt.sound.state()')));
  console.log('testVoice', await evaluate('window.__mrt.sound.testVoice()'));
  await sleep(1500);
  console.log('collisionVoices', JSON.stringify(await evaluate('window.__mrt.sound.collisionVoices()')));
  await sleep(1800);
  console.log('voice state', JSON.stringify(await evaluate('window.__mrt.sound.collisionVoiceState()')));

  // Ride to peak stations for rush-hour behaviour distribution.
  for (let s = 0; s < 5; s++) {
    await evaluate('window.__mrt.skipToStation()');
    await waitFor(`window.__mrt.journey.phase === 'running' && window.__mrt.phaseTimer() > 0.1`);
    await sleep(500);
    console.log('station', await evaluate('window.__mrt.journey.station.name'),
      JSON.stringify(await evaluate('window.__mrt.passengerManager.getBehaviorStats()')));
  }
  await sleep(4000);
  await shot('behavior-rush-hour.png');

  // Near-miss unstable reactions, then EB mass fall + recovery variants.
  await evaluate(`window.__mrt.passengerManager.applyTrainInertialEvent(0.45, 1, 1.4)`);
  await sleep(350);
  await shot('behavior-unstable.png');
  console.log('after near-miss', JSON.stringify(await evaluate('window.__mrt.passengerManager.getBehaviorStats()')));
  await evaluate(`window.__mrt.hud.setLeverNotch('EB')`);
  await sleep(1600);
  await shot('behavior-eb-fall.png');
  let sawSheepish = false;
  for (let i = 0; i < 50; i++) {
    await sleep(700);
    const states = await evaluate(`window.__mrt.passengerManager.getGripInfo().map(g => g.state)`);
    if (states.includes('sheepish')) { sawSheepish = true; await shot('behavior-sheepish.png'); break; }
  }
  console.log('sawSheepish', sawSheepish);
  await sleep(5000);
  console.log('final stats', JSON.stringify(await evaluate('window.__mrt.passengerManager.getBehaviorStats()')));
  console.log('final voice', JSON.stringify(await evaluate('window.__mrt.sound.state()')));
  console.log('page errors', pageErrors);
  if (pageErrors > 0) process.exitCode = 1;
} finally {
  ws.close(); chrome.kill(); server.kill();
}
