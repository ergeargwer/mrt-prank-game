// Headless verification: sound module loads, unlocks on interaction,
// every effect triggers without page errors, mute persists.
// Actual audibility is NOT verified here (no speakers) — iPad check.
// Usage: npm run build && node tools/verify-sound.mjs
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';

const PORT = 4181;
const CDP = 9335;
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
  '--autoplay-policy=no-user-gesture-required',
  '--disable-background-timer-throttling',
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding',
  '--run-all-compositor-stages-before-draw',
  `--user-data-dir=/tmp/mrt-sound-verify-${Date.now()}`,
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

mkdirSync('docs/screenshots', { recursive: true });

try {
  await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/?seg=600&lowfx=1&ts=10` });
  for (let i = 0; i < 60 && !(await evaluate('!!window.__mrt')); i++) await sleep(1000);
  await sleep(4000);
  console.log('sound before interaction:', JSON.stringify(await evaluate('window.__mrt.sound.state()')));
  console.log('sound button present:', await evaluate(`!!document.querySelector('.mini-sound')`),
    'volume slider present:', await evaluate(`!!document.querySelector('.sound-volume')`));

  // First interaction unlocks AudioContext (click on canvas area).
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 300, y: 300, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 300, y: 300, button: 'left', clickCount: 1 });
  await sleep(600);
  console.log('sound after interaction:', JSON.stringify(await evaluate('window.__mrt.sound.state()')));

  // Fire every effect directly.
  await evaluate(`(() => { const s = window.__mrt.sound;
    s.doorOpen(); s.doorCloseWarning(); s.arriving('新埔'); s.departing();
    s.scream(1); s.leverClick('P4'); s.leverClick('EB');
    s.brakeSqueal(1); s.accelSurge(1); s.updateAmbient(80); return true; })()`);
  await sleep(1800);
  console.log('no speech/complaints:', JSON.stringify(await evaluate(
    '({speak: typeof window.__mrt.sound.speak, complaints: typeof window.__mrt.sound.complaints})')));
  console.log('all effects fired, ctx:', JSON.stringify(await evaluate('window.__mrt.sound.state()')));

  // Full station cycle triggers arriving/door/departure sounds.
  await evaluate('window.__mrt.skipToStation()');
  for (let i = 0; i < 40; i++) {
    const phase = await evaluate('window.__mrt.journey.phase');
    if (phase === 'running') break;
    await sleep(1000);
  }
  console.log('station cycle done, phase:', await evaluate('window.__mrt.journey.phase'),
    'station:', await evaluate('window.__mrt.journey.station.name'));

  // EB via lever: scream + squeal path through real game logic.
  await evaluate(`window.__mrt.hud.setLeverNotch('P4')`);
  await sleep(1500);
  await evaluate(`window.__mrt.hud.setLeverNotch('EB')`);
  await sleep(1500);
  console.log('after EB speed:', await evaluate('Math.round(window.__mrt.game.speedKmh)'),
    'ragdolls:', await evaluate('window.__mrt.passengerManager.getActiveRagdollCount()'));
  await evaluate(`window.__mrt.hud.setLeverNotch('N')`);

  // Mute toggle persists to localStorage.
  const btn = await evaluate(`(() => { const r = document.querySelector('.mini-sound').getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: btn.x, y: btn.y, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: btn.x, y: btn.y, button: 'left', clickCount: 1 });
  await sleep(400);
  console.log('after mute click:', JSON.stringify(await evaluate('window.__mrt.sound.state()')),
    'localStorage:', await evaluate(`localStorage.getItem('mrt-sound-v1')`));
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: btn.x, y: btn.y, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: btn.x, y: btn.y, button: 'left', clickCount: 1 });
  await sleep(400);
  console.log('after unmute click:', JSON.stringify(await evaluate('window.__mrt.sound.state()')));

  const shotMsg = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('docs/screenshots/sound-controls.png', Buffer.from(shotMsg.result.data, 'base64'));
  console.log('screenshot docs/screenshots/sound-controls.png');
  console.log('page errors:', pageErrors);
  if (pageErrors > 0) process.exitCode = 1;
} finally {
  ws.close();
  chrome.kill();
  server.kill();
}
