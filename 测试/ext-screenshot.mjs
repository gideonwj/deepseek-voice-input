// 生成扩展版自动化界面预览：独立临时 profile + 无头 Edge + 本地 mock 页面/讯飞服务。
// 输出到 测试输出/自动截图/：深色 4 张（空闲 / 录音中 / 设置面板 / 设置页授权麦克风）+ 浅色 4 张（同名前缀「浅色-」），
// 均为 1280×800 PNG，设置页版本号随 manifest.version。
// 注意：仓库 预览/ 深色 4 张已是真实 Edge + 真实 DeepSeek 页面实拍，本脚本只生成自动化对照图，不覆盖 预览/。
// 用法：在 测试 目录执行 node ext-screenshot.mjs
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
const extSrcDir = path.join(root, 'extension');
const previewPagePath = path.join(here, 'ext-preview-page.html');
const EXPECTED_VERSION_LABEL = 'v' + JSON.parse(fs.readFileSync(path.join(extSrcDir, 'manifest.json'), 'utf8')).version;
const outDir = path.join(root, '测试输出', '自动截图');
fs.mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const WIDTH = 1280;
const HEIGHT = 800;
const DSV_KEY = 'dsv_config_v1';
const DEMO_CONFIG = {
  appId: 'demoapp',
  apiKey: 'demokey',
  apiSecret: 'demosecret',
  language: 'zh_cn',
  eos: 3000,
  autoSend: false,
};

/* ------------------------ 本地 mock 页面 + 讯飞服务 ------------------------ */
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://localhost');
  if (u.pathname === '/preview.html' || u.pathname === '/preview') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(fs.readFileSync(previewPagePath));
  } else {
    res.writeHead(404); res.end('not found');
  }
});

const wss = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, socket, head) => {
  const u = new URL(req.url, 'http://localhost');
  if (u.pathname !== '/v2/iat') { socket.destroy(); return; }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});

const PIECES = ['你好，', '今天天气', '真不错，', '我们出去', '走走吧。'];
let connSeq = 0;
wss.on('connection', (ws) => {
  connSeq++;
  let frames = 0;
  let pieceIdx = 0;
  const sendResult = (status, text) => {
    ws.send(JSON.stringify({
      code: 0, message: 'success', sid: 'shot',
      data: { status, result: { ws: [{ cw: [{ w: text }] }] } },
    }));
  };
  ws.on('message', (buf) => {
    let msg; try { msg = JSON.parse(buf.toString('utf8')); } catch (e) { return; }
    frames++;
    const d = msg.data || {};
    // 每 3 帧（约 120ms）回一段中间结果，让“文字实时流入”截图在约 1 秒内自然出现。
    if (frames > 2 && frames % 3 === 0 && pieceIdx < PIECES.length) {
      sendResult(1, PIECES[pieceIdx++]);
    }
    if (d.status === 2) {
      setTimeout(() => { try { sendResult(2, ''); } catch (e) { /* ignore */ } }, 60);
    }
  });
  ws.on('close', () => { /* 取消会话时关闭 */ });
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const httpPort = server.address().port;

const edgePath = findBrowserPath();
if (!edgePath) { console.error('找不到可用浏览器（可设置环境变量 DSV_BROWSER 指定浏览器可执行文件）'); process.exit(2); }

async function freePort() {
  return new Promise((resolve) => {
    const s = http.createServer();
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
}

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, ent.name);
    const d = path.join(dst, ent.name);
    if (ent.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

function buildTestExtension() {
  const buildDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsv-shot-build-'));
  copyDir(extSrcDir, buildDir);
  const manifestPath = path.join(buildDir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  manifest.content_scripts[0].matches = [`http://127.0.0.1:${httpPort}/*`];
  manifest.host_permissions = manifest.host_permissions.concat([
    `http://127.0.0.1:${httpPort}/*`,
    `ws://127.0.0.1:${httpPort}/*`,
  ]);
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  return buildDir;
}

const buildDir = buildTestExtension();

class Driver {
  constructor() {
    this.conns = new Map();
    this.msgId = 0;
    this.targets = [];
  }

  conn(key) {
    const c = this.conns.get(key);
    if (!c) throw new Error('CDP 连接不存在：' + key);
    return c;
  }

  async launch() {
    const dbgPort = await freePort();
    this.dbgPort = dbgPort;
    this.profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsv-shot-profile-'));
    this.edge = spawn(edgePath, [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--hide-scrollbars',
      `--window-size=${WIDTH},${HEIGHT}`,
      '--force-device-scale-factor=1',
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--autoplay-policy=no-user-gesture-required',
      `--load-extension=${buildDir}`,
      `--disable-extensions-except=${buildDir}`,
      `--remote-debugging-port=${dbgPort}`,
      `--user-data-dir=${this.profileDir}`,
      ...extraBrowserArgs(),
      'about:blank',
    ], spawnOpts());
  }

  async listTargets() {
    for (let i = 0; i < 50; i++) {
      try {
        const list = await fetch(`http://127.0.0.1:${this.dbgPort}/json/list`).then((r) => r.json());
        this.targets = list;
        return list;
      } catch (e) { /* retry */ }
      await sleep(200);
    }
    return this.targets;
  }

  async findTarget(pred, timeoutMs = 15000) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
      const list = await this.listTargets();
      const t = list.find(pred);
      if (t) return t;
      await sleep(200);
    }
    return null;
  }

  async attach(key, target) {
    const cdp = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { cdp.onopen = resolve; cdp.onerror = () => reject(new Error('CDP ws error')); });
    const entry = { cdp, pending: new Map(), msgId: 0, target };
    cdp.onmessage = (ev) => {
      let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (m.id && entry.pending.has(m.id)) { entry.pending.get(m.id)(m); entry.pending.delete(m.id); }
    };
    this.conns.set(key, entry);
    return entry;
  }

  send(key, method, params = {}) {
    const c = this.conn(key);
    return new Promise((resolve) => {
      const id = ++c.msgId;
      c.pending.set(id, resolve);
      c.cdp.send(JSON.stringify({ id, method, params }));
    });
  }

  async evalJs(key, expression, awaitPromise = true) {
    const r = await this.send(key, 'Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
    if (r.result && r.result.exceptionDetails) {
      throw new Error('页面求值异常: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 300));
    }
    return r.result && r.result.result ? r.result.result.value : undefined;
  }

  async setViewport(key) {
    await this.send(key, 'Emulation.setDeviceMetricsOverride', {
      width: WIDTH, height: HEIGHT, deviceScaleFactor: 1, mobile: false,
    });
  }

  async mouseClick(key, x, y, button = 'left') {
    await this.send(key, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', pointerType: 'mouse' });
    await this.send(key, 'Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, buttons: button === 'right' ? 2 : 1, clickCount: 1, pointerType: 'mouse' });
    await this.send(key, 'Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button, buttons: 0, clickCount: 1, pointerType: 'mouse' });
  }

  async pressEscape(key) {
    const base = { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 };
    await this.send(key, 'Input.dispatchKeyEvent', Object.assign({ type: 'keyDown' }, base));
    await this.send(key, 'Input.dispatchKeyEvent', Object.assign({ type: 'keyUp' }, base));
  }

  async screenshot(key, filename) {
    const r = await this.send(key, 'Page.captureScreenshot', {
      format: 'png', fromSurface: true, captureBeyondViewport: false,
      clip: { x: 0, y: 0, width: WIDTH, height: HEIGHT, scale: 1 },
    });
    const data = r.result && r.result.data;
    if (!data) throw new Error('截图失败: ' + JSON.stringify(r).slice(0, 300));
    const p = path.join(outDir, filename);
    fs.writeFileSync(p, Buffer.from(data, 'base64'));
    const buf = fs.readFileSync(p);
    const w = buf.readUInt32BE(16);
    const h = buf.readUInt32BE(20);
    console.log(`saved ${filename} ${w}x${h} ${buf.length} bytes`);
    if (w !== WIDTH || h !== HEIGHT) throw new Error(`截图尺寸不是 ${WIDTH}x${HEIGHT}: ${w}x${h}`);
    return { path: p, w, h, bytes: buf.length };
  }

  async findOurSw() {
    const t0 = Date.now();
    while (Date.now() - t0 < 20000) {
      const list = await this.listTargets();
      for (const t of list.filter((x) => x.type === 'service_worker')) {
        try {
          const ws = new WebSocket(t.webSocketDebuggerUrl);
          await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
          const name = await new Promise((resolve) => {
            ws.onmessage = (ev) => {
              const m = JSON.parse(ev.data);
              if (m.id === 1) resolve(m.result && m.result.result ? m.result.result.value : null);
            };
            ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: 'chrome.runtime.getManifest().name', returnByValue: true } }));
          });
          ws.close();
          if (name === 'DeepSeek 语音输入') return t;
        } catch (e) { /* 跳过不可达 SW */ }
      }
      await sleep(250);
    }
    return null;
  }

  kill() {
    for (const c of this.conns.values()) { try { c.cdp.close(); } catch (e) { /* ignore */ } }
    killBrowser(this.edge);
    setTimeout(() => {
      for (const d of [this.profileDir, buildDir]) {
        try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch (e) { /* ignore */ }
      }
    }, 1500);
  }
}

const driver = new Driver();
let exitCode = 0;
try {
  await driver.launch();
  const sw = await driver.findOurSw();
  if (!sw) throw new Error('找不到本扩展 service worker');
  await driver.attach('sw', sw);
  await driver.send('sw', 'Runtime.enable');
  const extId = await driver.evalJs('sw', 'chrome.runtime.id');
  console.log('extension id:', extId);

  async function setConfig(theme) {
    const cfg = Object.assign({}, DEMO_CONFIG, {
      endpoint: `ws://127.0.0.1:${httpPort}/v2/iat`,
      theme,
    });
    await driver.evalJs('sw', `chrome.storage.local.set(${JSON.stringify({ [DSV_KEY]: cfg })})`);
  }

  /* ---------- 设置页（场景 4）：先开标签页并完成首次授权，后续主题仅刷新页面 ---------- */
  async function openOptionsTab() {
    await driver.evalJs('sw', 'chrome.tabs.create({ url: chrome.runtime.getURL("options.html"), active: true })');
    const optTarget = await driver.findTarget((x) => x.type === 'page' && x.url.includes('options.html'), 10000);
    if (!optTarget) throw new Error('找不到 options 页目标');
    await driver.attach('opt', optTarget);
    await driver.send('opt', 'Runtime.enable');
    await driver.send('opt', 'Page.enable');
    await driver.setViewport('opt');
  }

  async function waitOptionsReady() {
    for (let i = 0; i < 60; i++) {
      const ver = await driver.evalJs('opt', 'document.getElementById("version") ? document.getElementById("version").textContent : ""');
      const st = await driver.evalJs('opt', 'document.getElementById("mic-status") ? document.getElementById("mic-status").textContent : ""');
      if (ver === EXPECTED_VERSION_LABEL && st && !st.includes('检测中')) break;
      await sleep(150);
    }
  }

  async function shootOptions(theme, prefix, first) {
    await setConfig(theme);
    if (first) {
      await openOptionsTab();
    } else {
      await driver.send('opt', 'Page.navigate', { url: `chrome-extension://${extId}/options.html` });
    }
    await waitOptionsReady();
    if (first) {
      const before = await driver.evalJs('opt', `(() => ({
        status: document.getElementById('mic-status').textContent,
        cls: document.getElementById('mic-status').className,
        btn: document.getElementById('btn-mic-auth').textContent,
        desc: document.getElementById('mic-desc').textContent,
      }))()`);
      console.log('options before auth:', JSON.stringify(before));
      // 用可见扩展页的真实鼠标点击「授权麦克风」，让页面进入“已授权 + 授权成功”状态（无头假麦克风会自动允许）
      const authRect = await driver.evalJs('opt', '(() => { const r = document.getElementById("btn-mic-auth").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()');
      await driver.mouseClick('opt', authRect.x, authRect.y);
      for (let i = 0; i < 80; i++) {
        const tip = await driver.evalJs('opt', 'document.getElementById("mic-tip").textContent || ""');
        if (tip) break;
        await sleep(100);
      }
      await sleep(350);
      const after = await driver.evalJs('opt', `(() => ({
        status: document.getElementById('mic-status').textContent,
        cls: document.getElementById('mic-status').className,
        btn: document.getElementById('btn-mic-auth').textContent,
        tip: document.getElementById('mic-tip').textContent,
        tipCls: document.getElementById('mic-tip').className,
        appidFilled: document.getElementById('in-appid').value.length > 0,
        scrollH: document.documentElement.scrollHeight,
      }))()`);
      console.log('options after auth:', JSON.stringify(after));
    } else {
      await sleep(350);
    }
    await driver.screenshot('opt', `${prefix}4-设置页-授权麦克风.png`);
  }

  /* ---------- 本地模拟 DeepSeek 页面（场景 1/2/3）：首次开标签页，后续主题刷新页面 ---------- */
  async function openPreviewTab(theme, first) {
    const pageTheme = theme === 'light' ? 'light' : 'dark';
    const url = `http://127.0.0.1:${httpPort}/preview.html?pageTheme=${pageTheme}`;
    if (first) {
      await fetch(`http://127.0.0.1:${driver.dbgPort}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' }).catch(() => {});
      const pageTarget = await driver.findTarget((x) => x.type === 'page' && x.url.includes('preview.html'), 10000);
      if (!pageTarget) throw new Error('找不到预览页目标');
      await driver.attach('page', pageTarget);
      await driver.send('page', 'Runtime.enable');
      await driver.send('page', 'Page.enable');
      await driver.setViewport('page');
    } else {
      await driver.send('page', 'Page.navigate', { url });
    }
    for (let i = 0; i < 80; i++) {
      const ready = await driver.evalJs('page', 'window.__DSV_READY === true && !!document.getElementById("dsv-inline-mic")');
      if (ready) break;
      await sleep(150);
    }
    await sleep(700);
  }

  async function shootPreviewScenes(prefix) {
    const idleState = await driver.evalJs('page', `(() => {
      const b = document.getElementById('dsv-inline-mic');
      const r = b ? b.getBoundingClientRect() : null;
      return { inline: !!b, parentId: b && b.parentElement ? b.parentElement.id : '', rect: r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null };
    })()`);
    console.log('idle state:', JSON.stringify(idleState));
    await driver.screenshot('page', `${prefix}1-空闲-输入框内麦克风.png`);

    // 点击麦克风开始录音
    await driver.mouseClick('page', idleState.rect.x, idleState.rect.y);
    let recordingText = '';
    for (let i = 0; i < 100; i++) {
      recordingText = await driver.evalJs('page', 'document.getElementById("fake-input").value');
      const st = await driver.evalJs('page', 'window.__dsvState ? window.__dsvState() : null');
      if (recordingText.includes('走走吧') && st && st.phase === 'recording') break;
      await sleep(80);
    }
    await sleep(500);
    const recState = await driver.evalJs('page', 'window.__dsvState ? window.__dsvState() : null');
    console.log('recording state:', JSON.stringify({ text: recordingText, phase: recState && recState.phase, capsule: recState && recState.capsuleHidden === false }));
    await driver.screenshot('page', `${prefix}2-录音中-声波胶囊-文字实时流入.png`);

    // Esc 取消，回到空闲
    await driver.pressEscape('page');
    for (let i = 0; i < 50; i++) {
      const st = await driver.evalJs('page', 'window.__dsvState ? window.__dsvState() : null');
      if (st && st.phase === 'idle' && st.sessionActive === false) break;
      await sleep(100);
    }
    // 等「已取消」轻提示自动消失，右键设置面板截图更干净
    await sleep(1500);

    // 右键麦克风打开设置面板
    const micRect2 = await driver.evalJs('page', '(() => { const r = document.getElementById("dsv-inline-mic").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()');
    await driver.mouseClick('page', micRect2.x, micRect2.y, 'right');
    for (let i = 0; i < 50; i++) {
      const st = await driver.evalJs('page', 'window.__dsvState ? window.__dsvState() : null');
      if (st && st.panelHidden === false && st.permText && !st.permText.includes('检测中')) break;
      await sleep(120);
    }
    await sleep(400);
    const panelState = await driver.evalJs('page', 'window.__dsvState ? window.__dsvState() : null');
    console.log('panel state:', JSON.stringify({ panelHidden: panelState && panelState.panelHidden, permText: panelState && panelState.permText, permBtnText: panelState && panelState.permBtnText }));
    await driver.screenshot('page', `${prefix}3-设置面板.png`);
  }

  /* ---------- 深色套图（主图） ---------- */
  await shootOptions('dark', '', true);
  await openPreviewTab('dark', true);
  await shootPreviewScenes('');

  /* ---------- 浅色套图（同界面浅色主题对照） ---------- */
  await shootOptions('light', '浅色-', false);
  await openPreviewTab('light', false);
  await shootPreviewScenes('浅色-');
} catch (e) {
  console.error('截图脚本出错:', e && e.stack || e);
  exitCode = 1;
} finally {
  driver.kill();
  try { wss.close(); } catch (e) { /* ignore */ }
  try { server.close(); } catch (e) { /* ignore */ }
  await sleep(1800);
  process.exit(exitCode);
}
