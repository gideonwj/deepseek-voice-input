// 油猴脚本界面辅助预览：无头 Edge + 本地 mock 讯飞服务，对新版（内嵌式）语音输入界面截图。
// 说明：交付主图（4 张深色 + 4 张浅色，含设置页）由 ext-screenshot.mjs 生成并维护；
// 本脚本仅供用户脚本（deepseek-voice.user.js）本地预览，输出深色 3 张 + 浅色 3 张（前缀「浅色-」），
// 与扩展共享 1~3 号文件名（4 号设置页仅扩展生成）。为避免油猴图覆盖扩展主图：
// 本地/CI 先跑本脚本（test:screenshot:user），再跑 ext-screenshot.mjs（test:screenshot），
// 共享文件名最终以扩展版为准。均为 1280×800 PNG。
// 用法：在 测试 目录执行 node screenshot.mjs
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import { findBrowserPath, killBrowser, extraBrowserArgs, spawnOpts } from './browser-utils.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const outDir = path.join(root, '预览');
fs.mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const WIDTH = 1280;
const HEIGHT = 800;

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://localhost');
  if (u.pathname === '/preview.html') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(fs.readFileSync(path.join(here, 'preview-page.html'))); }
  else if (u.pathname === '/deepseek-voice.user.js') { res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' }); res.end(fs.readFileSync(path.join(root, 'deepseek-voice.user.js'))); }
  else { res.writeHead(404); res.end('nf'); }
});
const wss = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, socket, head) => {
  if (new URL(req.url, 'http://localhost').pathname !== '/v2/iat') { socket.destroy(); return; }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws));
});
let conn = 0;
wss.on('connection', (ws) => {
  conn++;
  let frames = 0;
  ws.on('message', (buf) => {
    let m; try { m = JSON.parse(buf.toString('utf8')); } catch (e) { return; }
    const d = m.data || {};
    frames++;
    if (frames === 1) return;
    const send = (status, text) => ws.send(JSON.stringify({ code: 0, message: 'success', sid: 's', data: { status, result: { ws: [{ cw: [{ w: text }] }] } } }));
    if (frames === 5) send(1, '你好，');
    if (frames === 20) send(1, '今天天气');
    if (frames === 34) send(1, '真不错，我们出去');
    if (frames === 48) send(1, '走走吧。');
    if (d.status === 2) setTimeout(() => send(2, ''), 60);
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const httpPort = server.address().port;

const edgePath = findBrowserPath();
if (!edgePath) { console.error('找不到可用浏览器（可设置环境变量 DSV_BROWSER 指定浏览器可执行文件）'); process.exit(2); }
const dbgPort = await new Promise((resolve) => { const s = http.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
const profileDir = path.join(os.tmpdir(), 'dsv-shot-' + Date.now());
const edge = spawn(edgePath, ['--headless=new', '--disable-gpu', '--no-first-run', '--disable-extensions', `--window-size=${WIDTH},${HEIGHT}`, '--force-device-scale-factor=1', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required', `--remote-debugging-port=${dbgPort}`, `--user-data-dir=${profileDir}`, ...extraBrowserArgs(), `http://127.0.0.1:${httpPort}/preview.html`], spawnOpts());

let cdp;
let exitCode = 0;
try {
  let target = null;
  for (let i = 0; i < 80 && !target; i++) {
    try {
      const list = await fetch(`http://127.0.0.1:${dbgPort}/json/list`).then((r) => r.json());
      target = list.find((x) => x.type === 'page' && x.url.includes('preview.html'));
    } catch (e) { /* retry */ }
    if (!target) await sleep(250);
  }
  if (!target) throw new Error('no target');
  cdp = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { cdp.onopen = res; cdp.onerror = rej; });
  let id = 0; const pending = new Map();
  cdp.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
  const send = (method, params = {}) => new Promise((resolve) => { const i = ++id; pending.set(i, resolve); cdp.send(JSON.stringify({ id: i, method, params })); });
  await send('Page.enable');
  const evalJs = async (expression) => { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); return r.result && r.result.result ? r.result.result.value : undefined; };
  const click = async (x, y, button = 'left') => {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' });
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, buttons: button === 'right' ? 2 : 1, clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button, buttons: 0, clickCount: 1 });
  };
  const shot = async (name) => {
    const r = await send('Page.captureScreenshot', {
      format: 'png', fromSurface: true, captureBeyondViewport: false,
      clip: { x: 0, y: 0, width: WIDTH, height: HEIGHT, scale: 1 },
    });
    const p = path.join(outDir, name);
    fs.writeFileSync(p, Buffer.from(r.result.data, 'base64'));
    const buf = fs.readFileSync(p);
    const w = buf.readUInt32BE(16);
    const h = buf.readUInt32BE(20);
    console.log(`saved ${name} ${w}x${h} ${buf.length} bytes`);
    if (w !== WIDTH || h !== HEIGHT) throw new Error(`截图尺寸不是 ${WIDTH}x${HEIGHT}: ${w}x${h}`);
  };
  const micCenter = async () => evalJs(`(() => { const r = document.getElementById('dsv-inline-mic').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);

  async function shootTheme(theme, prefix) {
    const pageTheme = theme === 'light' ? 'light' : 'dark';
    await send('Page.navigate', { url: `http://127.0.0.1:${httpPort}/preview.html?theme=${theme}&pageTheme=${pageTheme}` });
    for (let i = 0; i < 60; i++) { if (await evalJs('window.__DSV_READY === true && !!document.getElementById("dsv-inline-mic")')) break; await sleep(150); }
    await sleep(700);
    await shot(`${prefix}1-空闲-输入框内麦克风.png`);

    const m = await micCenter();
    await click(m.x, m.y);
    for (let i = 0; i < 80; i++) {
      const v = await evalJs('document.getElementById("fake-input").value');
      if (v && v.includes('走走吧')) break;
      await sleep(100);
    }
    await sleep(350);
    await shot(`${prefix}2-录音中-声波胶囊-文字实时流入.png`);

    // 取消
    const cancelRect = await evalJs('(() => { const h = document.getElementById("dsv-root").shadowRoot; const r = h.getElementById("cap-cancel").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()');
    await click(cancelRect.x, cancelRect.y);
    await sleep(1500);

    // 右键打开设置面板
    const m2 = await micCenter();
    await click(m2.x, m2.y, 'right');
    await sleep(500);
    await shot(`${prefix}3-设置面板.png`);
  }

  await shootTheme('dark', '');
  await shootTheme('light', '浅色-');
} catch (e) {
  console.error('截图脚本出错:', e && e.stack || e);
  exitCode = 1;
} finally {
  try { if (cdp) cdp.close(); } catch (e) { /* ignore */ }
  killBrowser(edge);
  await sleep(300);
  try { fs.rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch (e) { /* ignore */ }
  try { wss.close(); } catch (e) { /* ignore */ }
  server.close();
  process.exit(exitCode);
}
