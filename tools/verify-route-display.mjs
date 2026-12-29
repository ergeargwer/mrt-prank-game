// Headless verification for v2 Phase 2 route map / door-side lamps.
// Usage: npm run build && node tools/verify-route-display.mjs
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';

const PORT = 4181;
const CDP = 9335;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const server = spawn('python3', ['-m', 'http.server', String(PORT), '-d', 'dist'], { stdio: 'ignore' });
const chrome = spawn(process.env.CHROME_BIN || `${process.env.HOME}/workspace/baishatun-rendering-lab/.browsers/chrome-linux64/chrome`, [
  '--headless=new', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
  '--no-sandbox', '--disable-dev-shm-usage', '--disable-background-timer-throttling',
  '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding',
  '--run-all-compositor-stages-before-draw',
  `--user-data-dir=/tmp/mrt-route-verify-${Date.now()}`,
  `--remote-debugging-port=${CDP}`, '--window-size=1600,900', 'about:blank',
], { stdio: 'ignore' });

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
          if (msg.method === 'Runtime.exceptionThrown') {
            console.log('PAGE EXCEPTION', JSON.stringify(msg.params).slice(0, 800));
          }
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
await send('Page.enable');
await send('Runtime.enable');
await send('Page.bringToFront');
await send('Emulation.setFocusEmulationEnabled', { enabled: true });
const evaluate = async (expression) => {
  const msg = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (msg.result?.exceptionDetails) throw new Error(JSON.stringify(msg.result.exceptionDetails).slice(0, 500));
  return msg.result?.result?.value;
};
const waitFor = async (expr, timeoutMs = 60000) => {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await evaluate(expr)) return;
    await sleep(250);
  }
  throw new Error(`timeout waiting for ${expr}; phase=${await evaluate('window.__mrt?.journey.phase')}`);
};
mkdirSync('docs/screenshots', { recursive: true });
const shot = async (name) => {
  const msg = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(`docs/screenshots/${name}`, Buffer.from(msg.result.data, 'base64'));
  console.log('screenshot', name);
};
// Freeze the verification camera on the left door-top route map. The scene
// update loop repositions the camera each frame, so re-apply right before
// each capture and grab the frame in the same task.
const closeup = async (name) => {
  await evaluate(`(() => {
    const c = window.__mrt.mrtScene.camera;
    c.position.set(-3.9, 2.08, 0.55);
    c.lookAt(-3.9, 2.04, -1.43);
    c.position.set = () => c.position;
    c.lookAt = () => {};
    return true;
  })()`);
  await shot(name);
};

try {
  await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/?seg=600&lowfx=1&ts=3` });
  await waitFor('!!window.__mrt');
  await sleep(6000); // initial models load
  console.log('phase', await evaluate('window.__mrt.journey.phase'),
    'station', await evaluate('window.__mrt.journey.station.name'),
    'next', await evaluate('window.__mrt.journey.nextStation.name'),
    'drawCalls', await evaluate('window.__mrt.drawCalls()'));
  await shot('v2-phase2-running.png');
  await evaluate(`new Promise((resolve) => {
    const check = () => {
      if (window.__mrt.mrtScene.routeDisplayDebug().flashOn) {
        window.__origSceneUpdate = window.__mrt.mrtScene.update;
        window.__mrt.mrtScene.update = () => {};
        resolve(true);
      } else requestAnimationFrame(check);
    };
    check();
  })`);
  await closeup('v2-phase2-running-routemap.png');
  await evaluate('window.__mrt.mrtScene.update = window.__origSceneUpdate');
  await evaluate('window.__mrt.skipToStation()');
  await waitFor(`window.__mrt.journey.phase === 'arriving'`);
  await evaluate(`new Promise((resolve) => {
    const check = () => {
      if (window.__mrt.mrtScene.routeDisplayDebug().flashOn) {
        window.__mrt.mrtScene.update = () => {};
        resolve(true);
      }
      else requestAnimationFrame(check);
    };
    check();
  })`);
  console.log('arriving at', await evaluate('window.__mrt.journey.station.name'));
  await closeup('v2-phase2-arriving-routemap.png');
  await evaluate('window.__mrt.mrtScene.update = window.__origSceneUpdate');
  await waitFor(`window.__mrt.journey.phase === 'dwelling'`);
  await sleep(600);
  await shot('v2-phase2-dwelling.png');
  console.log('dwelling at', await evaluate('window.__mrt.journey.station.name'),
    'drawCalls', await evaluate('window.__mrt.drawCalls()'));
} finally {
  ws.close();
  chrome.kill();
  server.kill();
}
