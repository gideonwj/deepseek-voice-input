// 可重复端到端延时基准（扩展 MV3 + 油猴脚本，mock 讯飞链路，不访问真实网络）。
// 用法示例：
//   node 测试/benchmark.mjs --env-label Windows-local --warm 15 --interact 20 --cold 10 --autosend 15 --update 3 --json-out 性能基准/baseline.json
// 说明：
// - 每个被测实现都通过同一张本地 bench-page.html 驱动，点击/快捷键由 CDP 真实鼠标/键盘事件发出。
// - 页面与 mock 服务在同一台机器上，统一用 Date.now() 毫秒打点；服务端时间 = Node Date.now()，页面时间 = 页面 Date.now()。
// - 冷启动：全新浏览器进程 + 全新 profile；热启动：同一浏览器/扩展剖面 Page.reload。
// - mock 讯飞链路结果可与真实讯飞链路分开统计（真实链路需密钥，由主代理/用户另行执行）。
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { findBrowserPath, killBrowser, extraBrowserArgs, spawnOpts } from './browser-utils.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(here, '..');
const extSrcDir = path.join(repoRoot, 'extension');
const benchPagePath = path.join(here, 'bench-page.html');
const userScriptPath = path.join(repoRoot, 'deepseek-voice.user.js');
const DSV_KEY = 'dsv_config_v1';
const BASE_TEXT = '原有文字';

function parseArgs(argv) {
  const out = {};
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const k = a.slice(2);
    const v = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : 'true';
    out[k] = v;
  }
  return out;
}
const args = parseArgs(process.argv);
const N_WARM = Number(args.warm || 15);
const N_INTERACT = Number(args.interact || 20);
const N_COLD = Number(args.cold || 10);
const N_AUTOSEND = Number(args.autosend || 15);
const N_UPDATE = Number(args.update || 3);
const UPDATE_DELAY_MS = Number(args['update-delay'] || 1500);
const ENV_LABEL = args['env-label'] || (process.platform === 'win32' ? 'Windows-local' : process.platform === 'linux' ? 'Linux-vm' : process.platform);
const ONLY = args.only || '';
const JSON_OUT = args['json-out'] || '';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ------------------------- mock 讯飞 + mock GitHub HTTP ------------------------- */
const connections = [];
const ghRequests = [];
let connSeq = 0;
let ghDelayMs = 0;

function sendResult(ws, { status, sn, pgs, rg, text }) {
  const result = { ws: [{ cw: [{ w: text }] }] };
  if (sn != null) result.sn = sn;
  if (pgs) result.pgs = pgs;
  if (rg) result.rg = rg;
  ws.send(JSON.stringify({ code: 0, message: 'success', sid: 'mock', data: { status, result } }));
}

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://localhost');
  if (u.pathname === '/bench.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(fs.readFileSync(benchPagePath));
    return;
  }
  if (u.pathname === '/deepseek-voice.user.js') {
    res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(fs.readFileSync(userScriptPath));
    return;
  }
  if (u.pathname === '/repos/gideonwj/deepseek-voice-input/commits/main' || u.pathname === '/repos/gideonwj/deepseek-voice-input/contents/extension/manifest.json') {
    const rec = { url: u.pathname, at: Date.now(), doneAt: 0, status: 200 };
    ghRequests.push(rec);
    const delay = ghDelayMs;
    setTimeout(() => {
      rec.doneAt = Date.now();
      const body = u.pathname.endsWith('/commits/main')
        ? { sha: '0123456789abcdef01234567', html_url: 'https://github.com/gideonwj/deepseek-voice-input/commit/0123456789abcdef01234567', commit: { message: 'bench update', committer: { date: '2027-01-02T00:00:00Z' } } }
        : { content: Buffer.from(JSON.stringify({ version: '2.1.1' })).toString('base64') };
      if (res.destroyed) return;
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(body));
    }, delay);
    return;
  }
  if (u.pathname === '/favicon.ico') { res.writeHead(204); res.end(); return; }
  res.writeHead(404); res.end('not found');
});

const wss = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, socket, head) => {
  const u = new URL(req.url, 'http://localhost');
  if (u.pathname !== '/v2/iat') { socket.destroy(); return; }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});

wss.on('connection', (ws) => {
  const state = {
    seq: ++connSeq, connectedAt: Date.now(),
    frames: 0, audioBytes: 0, frameBytes: [],
    firstFrameAt: 0, firstFrameBytes: 0,
    interimSent: false, interimSendAt: 0,
    status2At: 0, firstFinalSendAt: 0, finalSendAt: 0,
    finalSent: false, closedAt: 0, errors: [],
  };
  connections.push(state);
  ws.on('message', (buf) => {
    let msg;
    try { msg = JSON.parse(buf.toString('utf8')); } catch (e) { state.errors.push('bad json'); return; }
    const d = msg.data || {};
    const audioBuf = Buffer.from(d.audio || '', 'base64');
    if (state.frames === 0) {
      state.firstFrameAt = Date.now();
      state.firstFrameBytes = audioBuf.length;
    }
    state.frames++;
    state.audioBytes += audioBuf.length;
    if (state.frameBytes.length < 20) state.frameBytes.push(audioBuf.length);
    if (state.frames >= 3 && !state.interimSent && d.status === 1) {
      state.interimSent = true;
      state.interimSendAt = Date.now();
      try { sendResult(ws, { status: 1, sn: 1, pgs: 'apd', text: '你好，' }); } catch (e) { /* ignore */ }
    }
    if (d.status === 2 && !state.status2At) {
      state.status2At = Date.now();
      setTimeout(() => {
        if (ws.readyState !== 1) return;
        state.firstFinalSendAt = Date.now();
        try { sendResult(ws, { status: 1, sn: 2, pgs: 'apd', text: '世界。' }); } catch (e) { /* ignore */ }
        setTimeout(() => {
          if (ws.readyState !== 1) return;
          state.finalSendAt = Date.now();
          try { sendResult(ws, { status: 2, sn: 3, pgs: 'rpl', rg: [2, 3], text: '世界。这是讯飞' }); } catch (e) { /* ignore */ }
          state.finalSent = true;
        }, 60);
      }, 80);
    }
  });
  ws.on('close', () => { state.closedAt = Date.now(); });
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const HTTP_PORT = server.address().port;
const PAGE_BASE = `http://127.0.0.1:${HTTP_PORT}`;

/* ------------------------- CDP 驱动 ------------------------- */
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
  const buildDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsv-bench-ext-'));
  copyDir(extSrcDir, buildDir);
  const corePath = path.join(buildDir, 'shared', 'core.js');
  let coreSrc = fs.readFileSync(corePath, 'utf8');
  coreSrc = coreSrc.replace('updateCheck: true,', 'updateCheck: false,');
  fs.writeFileSync(corePath, coreSrc);
  const manifestPath = path.join(buildDir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  manifest.content_scripts[0].matches = [`http://127.0.0.1:${HTTP_PORT}/*`];
  manifest.host_permissions = manifest.host_permissions.concat([
    `http://127.0.0.1:${HTTP_PORT}/*`,
    `ws://127.0.0.1:${HTTP_PORT}/*`,
  ]);
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  return buildDir;
}

class Session {
  constructor({ backend, extDir, profileDir, launchUrl }) {
    this.backend = backend;
    this.extDir = extDir;
    this.profileDir = profileDir;
    this.launchUrl = launchUrl || 'about:blank';
    this.conns = new Map();
    this.msgId = 0;
  }

  async launch() {
    this.dbgPort = await freePort();
    const args = [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--window-size=1280,900',
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--autoplay-policy=no-user-gesture-required',
      `--remote-debugging-port=${this.dbgPort}`,
      `--user-data-dir=${this.profileDir}`,
      ...extraBrowserArgs(),
      this.launchUrl,
    ];
    if (this.backend === 'ext') {
      args.push(`--load-extension=${this.extDir}`, `--disable-extensions-except=${this.extDir}`);
    } else {
      args.push('--disable-extensions');
    }
    this.spawnAt = Date.now();
    this.proc = spawn(findBrowserPath(), args, spawnOpts());
    let pageTarget = null;
    for (let i = 0; i < 120 && !pageTarget; i++) {
      try {
        const list = await fetch(`http://127.0.0.1:${this.dbgPort}/json/list`).then((r) => r.json());
        pageTarget = list.find((x) => x.type === 'page' && x.webSocketDebuggerUrl);
      } catch (e) { /* retry */ }
      if (!pageTarget) await sleep(50);
    }
    if (!pageTarget) throw new Error('无法发现浏览器 page target');
    await this.attach('page', pageTarget);
    await this.send('page', 'Runtime.enable');
    await this.send('page', 'Page.enable');
    return this;
  }

  async attach(key, target) {
    const cdp = new WebSocket(target.webSocketDebuggerUrl);
    const pending = new Map();
    const entry = { cdp, pending, msgId: 0, exceptions: [] };
    await new Promise((resolve, reject) => { cdp.onopen = resolve; cdp.onerror = () => reject(new Error('CDP ws error')); });
    cdp.onmessage = (ev) => {
      let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    };
    this.conns.set(key, entry);
    return entry;
  }

  send(key, method, params = {}) {
    const c = this.conns.get(key);
    if (!c) return Promise.reject(new Error('CDP 连接不存在: ' + key));
    return new Promise((resolve) => {
      const id = ++c.msgId;
      c.pending.set(id, resolve);
      c.cdp.send(JSON.stringify({ id, method, params }));
    });
  }

  async evalJs(expression, key = 'page') {
    const r = await this.send(key, 'Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.result && r.result.exceptionDetails) {
      throw new Error('页面求值异常: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 200));
    }
    return r.result && r.result.result ? r.result.result.value : undefined;
  }

  async findOurSw() {
    for (let i = 0; i < 120; i++) {
      try {
        const list = await fetch(`http://127.0.0.1:${this.dbgPort}/json/list`).then((r) => r.json());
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
      } catch (e) { /* retry */ }
      await sleep(80);
    }
    return null;
  }

  async ensureSw() {
    if (this.swReady) return;
    const sw = await this.findOurSw();
    if (!sw) throw new Error('找不到扩展 service worker');
    await this.attach('sw', sw);
    await this.send('sw', 'Runtime.enable');
    this.swReady = true;
  }

  async seedStorage(cfg) {
    await this.ensureSw();
    await this.evalJs(`chrome.storage.local.set({ ${JSON.stringify(DSV_KEY)}: ${JSON.stringify(cfg)} })`, 'sw');
  }

  async navigate(url) {
    await this.send('page', 'Page.navigate', { url });
  }

  async mouseClick(x, y, button = 'left') {
    await this.send('page', 'Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', pointerType: 'mouse' });
    await this.send('page', 'Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, buttons: button === 'right' ? 2 : 1, clickCount: 1, pointerType: 'mouse' });
    await this.send('page', 'Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button, buttons: 0, clickCount: 1, pointerType: 'mouse' });
  }

  async pressAltM() {
    const base = { modifiers: 1, key: 'm', code: 'KeyM', windowsVirtualKeyCode: 77, nativeVirtualKeyCode: 77 };
    await this.send('page', 'Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base });
    await this.send('page', 'Input.dispatchKeyEvent', { type: 'keyUp', ...base });
  }

  kill() {
    for (const c of this.conns.values()) { try { c.cdp.close(); } catch (e) { /* ignore */ } }
    this.conns.clear();
    killBrowser(this.proc);
  }
}

async function waitEval(sess, expr, pred, timeoutMs = 8000, interval = 10) {
  const t0 = Date.now();
  let last = null;
  while (Date.now() - t0 < timeoutMs) {
    try {
      last = await sess.evalJs(expr);
      if (pred(last)) return { ok: true, value: last };
    } catch (e) { /* 上下文切换中，重试 */ }
    await sleep(interval);
  }
  return { ok: false, value: last };
}

async function waitRoot(sess, opts = {}) {
  // opts.freshDocMarker：若为 true，要求当前文档没有 __benchOld（用于 reload 后确认是新文档）
  const expr = opts.freshDocMarker
    ? '({ root: !!(window.__bench && !window.__benchOld && window.__bench.rootMountedAt > 0), r: window.__bench ? window.__bench.rootMountedPerf : 0, origin: performance.timeOrigin })'
    : '({ root: !!(window.__bench && window.__bench.rootMountedAt > 0), r: window.__bench ? window.__bench.rootMountedPerf : 0, origin: performance.timeOrigin })';
  const res = await waitEval(sess, expr, (v) => v && v.root, 12000, 10);
  if (!res.ok) throw new Error('等待 #dsv-root 挂载超时');
  return res.value;
}

async function waitBenchReady(sess) {
  // 等 root 挂载 + 状态桥/脚本可用 + 内嵌麦克风挂载完成
  await waitRoot(sess);
  const res = await waitEval(
    sess,
    '(async () => { try { return await window.__benchState(); } catch (e) { return null; } })()',
    (s) => !!s && s.inlineMicExists === true,
    10000,
    20
  );
  if (!res.ok) throw new Error('等待测试页状态桥/内嵌麦克风超时');
  await sleep(60);
}

async function waitConnAfter(indexBefore, predicate, timeoutMs = 6000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (connections.length > indexBefore) {
      const c = connections[connections.length - 1];
      if (predicate(c)) return c;
    }
    await sleep(2);
  }
  throw new Error('等待 mock 讯飞连接/帧超时');
}

function cfgFor(mode) {
  return {
    appId: 'testapp',
    apiKey: 'testkey',
    apiSecret: 'testsecret',
    language: 'zh_cn',
    eos: 2000,
    autoSend: mode === 'autosend',
    endpoint: `ws://127.0.0.1:${HTTP_PORT}/v2/iat`,
    theme: 'auto',
    updateCheck: mode === 'update',
    updateApiBase: mode === 'update' ? PAGE_BASE : '',
  };
}

function pageUrl(backend, mode, extra = '') {
  return `${PAGE_BASE}/bench.html?backend=${backend}&mode=${mode}${extra}`;
}

/* ------------------------- 指标计算 ------------------------- */
function pct(sorted, p) {
  if (!sorted.length) return null;
  const idx = Math.max(0, Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}
function stats(samples) {
  const arr = samples.filter((v) => typeof v === 'number' && Number.isFinite(v)).sort((a, b) => a - b);
  if (!arr.length) return { n: 0, p50: null, p95: null, min: null, max: null };
  return {
    n: arr.length,
    p50: Number(pct(arr, 50).toFixed(1)),
    p95: Number(pct(arr, 95).toFixed(1)),
    min: Number(arr[0].toFixed(1)),
    max: Number(arr[arr.length - 1].toFixed(1)),
    mean: Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(1)),
  };
}

async function waitPageInputEvent(sess, needle, afterT, timeoutMs = 6000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const ev = await sess.evalJs(`window.__benchInputEvent(${JSON.stringify(needle)}, ${Number(afterT)})`);
    if (ev) return ev;
    await sleep(2);
  }
  throw new Error('等待输入框文本事件超时: ' + needle);
}

function readLastEvent(sess, name) {
  return sess.evalJs(`(() => { const a = window.__bench.events[${JSON.stringify(name)}]; return a.length ? a[a.length - 1] : 0; })()`);
}

async function waitLastEvent(sess, name, timeoutMs = 2000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const v = await readLastEvent(sess, name);
    if (v) return v;
    await sleep(2);
  }
  throw new Error('等待页面事件超时: ' + name);
}

/* ------------------------- 各阶段测量 ------------------------- */
async function measureWarm(backend, extDir, n) {
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), `dsv-bench-warm-${backend}-`));
  const sess = new Session({ backend, extDir, profileDir });
  try {
    await sess.launch();
    if (backend === 'ext') {
      await sess.ensureSw();
      await sess.seedStorage(cfgFor('ok'));
    }
    await sess.navigate(pageUrl(backend, 'ok'));
    await waitBenchReady(sess);
    const samples = [];
    for (let i = 0; i < n; i++) {
      await sess.evalJs('window.__benchOld = true');
      await sess.send('page', 'Page.reload', { ignoreCache: true });
      const v = await waitRoot(sess, { freshDocMarker: true });
      samples.push(Number(v.r.toFixed(2)));
      // 等页面/内容脚本完整就绪，避免下一次 reload 打断初始化
      await waitEval(sess, '(async () => { try { return await window.__benchState(); } catch (e) { return null; } })()',
        (s) => !!s && s.inlineMicExists === true, 8000, 20);
      await sleep(40);
    }
    return samples;
  } finally {
    sess.kill();
    setTimeout(() => { try { fs.rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (e) { /* ignore */ } }, 600);
  }
}

async function runInteractionOnce(sess) {
  await sess.evalJs('window.__benchReset()');
  await sleep(40);
  const connBefore = connections.length;
  await sess.pressAltM();
  const altmT = await waitLastEvent(sess, 'altm', 2000);

  const conn = await waitConnAfter(connBefore, (c) => c.firstFrameAt > 0, 6000);
  // 等首条中间结果写入输入框
  const interimEv = await waitPageInputEvent(sess, '你好，', altmT, 6000);
  // 等到采集稳定（至少 12 帧 ≈ 0.5s），再点完成
  await waitConnAfter(connBefore, (c) => c.frames >= 12, 8000);

  const rect = await sess.evalJs('window.__benchRect("cap-done")');
  if (!rect) throw new Error('找不到完成按钮坐标');
  await sess.mouseClick(rect.x, rect.y, 'left');
  const doneClickT = await waitLastEvent(sess, 'click', 2500);
  if (!conn.status2At) await waitConnAfter(connBefore, (c) => c.status2At > 0, 4000);
  const firstFinalEv = await waitPageInputEvent(sess, '世界。', doneClickT, 6000);
  const finalEv = await waitPageInputEvent(sess, '这是讯飞', doneClickT, 6000);
  if (finalEv.v !== BASE_TEXT + '你好，世界。这是讯飞') throw new Error('最终文本不符合预期: ' + finalEv.v);

  // 等录音态清理完成（空闲）
  await sess.evalJs('window.__benchArm("idle")');
  const idle = await sess.evalJs('window.__benchGetWait()');

  // 设置面板打开延迟：右键麦克风 -> panelHidden=false
  await sess.evalJs('window.__benchArm("panelOpen")');
  const micRect = await sess.evalJs('window.__benchRect("mic")');
  if (!micRect) throw new Error('找不到麦克风坐标');
  await sess.mouseClick(micRect.x, micRect.y, 'right');
  const ctxT = await waitLastEvent(sess, 'context', 2500);
  const panelWait = await sess.evalJs('window.__benchGetWait()');
  if (!panelWait || !panelWait.ok) throw new Error('设置面板未在超时内打开');
  // 关面板：点空白区域
  const other = await sess.evalJs('(() => { const r = document.getElementById("other").getBoundingClientRect(); return { x: r.left + 20, y: r.top + 8 }; })()');
  await sess.mouseClick(other.x, other.y, 'left');
  await waitEval(sess, '(async () => { try { const s = await window.__benchState(); return !!(s && s.panelHidden === true); } catch (e) { return false; } })()', (v) => v === true, 2500, 5);
  await sleep(30);

  return {
    key_to_first_audio_ms: conn.firstFrameAt - altmT,
    key_to_first_text_ms: interimEv.t - altmT,
    first_interim_send_to_input_ms: interimEv.t - conn.interimSendAt,
    stop_to_firstchar_ms: firstFinalEv.t - doneClickT,
    stop_firstchar_send_to_input_ms: firstFinalEv.t - conn.firstFinalSendAt,
    finish_to_final_text_ms: finalEv.t - doneClickT,
    finish_idle_ms: idle && idle.at ? idle.at - doneClickT : null,
    panel_open_ms: panelWait.at - ctxT,
    first_frame_bytes: conn.firstFrameBytes,
    frames_before_stop: conn.frames,
  };
}

async function measureInteractions(backend, extDir, n) {
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), `dsv-bench-main-${backend}-`));
  const sess = new Session({ backend, extDir, profileDir });
  try {
    await sess.launch();
    if (backend === 'ext') {
      await sess.ensureSw();
      await sess.seedStorage(cfgFor('ok'));
    }
    await sess.navigate(pageUrl(backend, 'ok'));
    await waitBenchReady(sess);

    // 首次交互单独记录（可能赶上 offscreen/音频链路首次预热），不计入稳定态 P50/P95
    const warmup = await runInteractionOnce(sess);
    const records = [];
    for (let i = 0; i < n; i++) records.push(await runInteractionOnce(sess));
    return { records, warmup };
  } finally {
    sess.kill();
    setTimeout(() => { try { fs.rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (e) { /* ignore */ } }, 600);
  }
}

async function runAutosendOnce(sess) {
  await sess.evalJs('window.__benchReset()');
  await sleep(30);
  const connBefore = connections.length;
  await sess.pressAltM();
  await waitLastEvent(sess, 'altm', 2000);
  const conn = await waitConnAfter(connBefore, (c) => c.firstFrameAt > 0, 6000);
  await waitConnAfter(connBefore, (c) => c.frames >= 12, 8000);
  const rect = await sess.evalJs('window.__benchRect("cap-done")');
  await sess.mouseClick(rect.x, rect.y, 'left');
  const doneClickT = await waitLastEvent(sess, 'click', 2500);
  const enterT = await waitLastEvent(sess, 'enter', 4000);
  if (enterT < doneClickT) throw new Error('自动发送 Enter 早于完成点击');
  // 等输入框被页面夹具清空/胶囊收起
  await waitEval(sess, '(async () => { try { const s = await window.__benchState(); return !!(window.__dsvAutoSent && s && s.capsuleHidden === true && (s.inlineMicClass || "") === ""); } catch (e) { return false; } })()', (v) => v === true, 5000, 20);
  await sleep(30);
  return Number((enterT - doneClickT).toFixed(2));
}

async function measureAutosend(backend, extDir, n) {
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), `dsv-bench-auto-${backend}-`));
  const sess = new Session({ backend, extDir, profileDir });
  try {
    await sess.launch();
    if (backend === 'ext') {
      await sess.ensureSw();
      await sess.seedStorage(cfgFor('autosend'));
    }
    await sess.navigate(pageUrl(backend, 'autosend'));
    await waitBenchReady(sess);
    const warmup = await runAutosendOnce(sess);
    const samples = [];
    for (let i = 0; i < n; i++) samples.push(await runAutosendOnce(sess));
    return { samples, warmup };
  } finally {
    sess.kill();
    setTimeout(() => { try { fs.rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (e) { /* ignore */ } }, 600);
  }
}

async function measureCold(backend, extDir, n) {
  const navSamples = [];
  const launchSamples = [];
  for (let i = 0; i < n; i++) {
    const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), `dsv-bench-cold-${backend}-`));
    const sess = new Session({ backend, extDir, profileDir });
    try {
      await sess.launch();
      await sess.navigate(pageUrl(backend, 'ok'));
      const v = await waitRoot(sess);
      navSamples.push(Number(v.r.toFixed(2)));
      launchSamples.push(Number(((v.origin + v.r) - sess.spawnAt).toFixed(2)));
    } finally {
      sess.kill();
      await sleep(120);
      try { fs.rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (e) { /* ignore */ }
    }
  }
  return { nav_to_mount: navSamples, launch_to_mount: launchSamples };
}

async function measureUpdateBlocking(backend, extDir, n) {
  const traces = [];
  ghDelayMs = UPDATE_DELAY_MS;
  for (let i = 0; i < n; i++) {
    const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), `dsv-bench-upd-${backend}-`));
    const sess = new Session({ backend, extDir, profileDir });
    try {
      await sess.launch();
      if (backend === 'ext') {
        await sess.ensureSw();
        const ghBefore = ghRequests.length;
        await sess.seedStorage(cfgFor('update'));
        await sess.navigate(pageUrl('ext', 'ok'));
        const v = await waitRoot(sess);
        const mountWall = v.origin + v.r;
        // 等 mock GitHub 两个请求都返回
        const t0 = Date.now();
        while (Date.now() - t0 < UPDATE_DELAY_MS + 4000) {
          const done = ghRequests.slice(ghBefore).filter((r) => r.doneAt > 0);
          if (done.length >= 2) break;
          await sleep(20);
        }
        const reqs = ghRequests.slice(ghBefore);
        const reqAt = reqs.length ? Math.min(...reqs.map((r) => r.at)) : 0;
        const reqDoneAt = reqs.length ? Math.max(...reqs.map((r) => r.doneAt || 0)) : 0;
        traces.push({
          mount_nav_to_root_ms: Number(v.r.toFixed(2)),
          request_start_after_seed_ms: reqAt ? reqAt - sess.spawnAt : null,
          request_done_after_seed_ms: reqDoneAt ? reqDoneAt - sess.spawnAt : null,
          mount_before_request_done: !!(reqDoneAt && mountWall < reqDoneAt),
          mount_before_request_start: !!(reqAt && mountWall < reqAt),
          req_count: reqs.length,
          delay_ms: UPDATE_DELAY_MS,
        });
      } else {
        const url = pageUrl('user', 'update', `&updateDelay=${UPDATE_DELAY_MS}`);
        await sess.navigate(url);
        const v = await waitRoot(sess);
        const t0 = Date.now();
        let info = null;
        while (Date.now() - t0 < UPDATE_DELAY_MS + 4000) {
          info = await sess.evalJs('({ root: __bench.rootMountedAt, reqAt: __bench.updateReqAt, reqDoneAt: __bench.updateReqDoneAt, origin: __bench.navStartEpoch, reqCount: __bench.updateReqCount })');
          if (info && info.reqDoneAt > 0) break;
          await sleep(20);
        }
        traces.push({
          mount_nav_to_root_ms: Number(v.r.toFixed(2)),
          request_start_after_nav_ms: info && info.reqAt ? info.reqAt - info.origin : null,
          request_done_after_nav_ms: info && info.reqDoneAt ? info.reqDoneAt - info.origin : null,
          mount_before_request_done: !!(info && info.reqDoneAt && info.root < info.reqDoneAt),
          mount_before_request_start: !!(info && info.reqAt && info.root < info.reqAt),
          req_count: info ? info.reqCount : 0,
          delay_ms: UPDATE_DELAY_MS,
        });
      }
    } finally {
      sess.kill();
      await sleep(120);
      try { fs.rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (e) { /* ignore */ }
    }
  }
  ghDelayMs = 0;
  return traces;
}

/* ------------------------- 主流程 ------------------------- */
const browserPath = findBrowserPath();
if (!browserPath) { console.error('找不到可用浏览器（可设置 DSV_BROWSER）'); process.exit(2); }
console.log(`[bench] env=${ENV_LABEL} browser=${browserPath}`);
console.log(`[bench] samples: warm=${N_WARM} interact=${N_INTERACT} cold=${N_COLD} autosend=${N_AUTOSEND} update=${N_UPDATE}`);

const extDir = (ONLY === 'user') ? null : buildTestExtension();
const backends = ONLY ? [ONLY] : ['ext', 'user'];
const results = {
  meta: {
    envLabel: ENV_LABEL,
    platform: process.platform,
    node: process.version,
    browserPath,
    startedAt: new Date().toISOString(),
    httpPort: HTTP_PORT,
    sampleConfig: { warm: N_WARM, interact: N_INTERACT, cold: N_COLD, autosend: N_AUTOSEND, update: N_UPDATE, updateDelayMs: UPDATE_DELAY_MS },
    note: 'mock 讯飞链路（本机回环 + 固定 80ms/60ms 结果节奏）；真实讯飞链路未包含，由主代理/用户另行执行。',
  },
  backends: {},
};

for (const backend of backends) {
  console.log(`\n[bench] ===== ${backend} =====`);
  const r = { warm: null, cold: null, interactions: [], autosend: [], updateBlocking: [] };
  try {
    // 抓一次 UA 记录浏览器版本
    const uaProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'dsv-bench-ua-'));
    const uaSess = new Session({ backend, extDir, profileDir: uaProfile });
    try {
      await uaSess.launch();
      await uaSess.navigate(pageUrl(backend, 'ok'));
      await waitRoot(uaSess);
      r.userAgent = await uaSess.evalJs('navigator.userAgent');
    } finally {
      uaSess.kill();
      setTimeout(() => { try { fs.rmSync(uaProfile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (e) { /* ignore */ } }, 300);
    }

    console.log('[bench] cold...');
    r.cold = await measureCold(backend, extDir, N_COLD);
    console.log('[bench] warm reload...');
    r.warm = await measureWarm(backend, extDir, N_WARM);
    console.log('[bench] interactions...');
    const interRes = await measureInteractions(backend, extDir, N_INTERACT);
    r.interactions = interRes.records;
    r.interactionWarmup = interRes.warmup;
    console.log('[bench] autosend...');
    const autoRes = await measureAutosend(backend, extDir, N_AUTOSEND);
    r.autosend = autoRes.samples;
    r.autosendWarmup = autoRes.warmup;
    console.log('[bench] update blocking trace...');
    r.updateBlocking = await measureUpdateBlocking(backend, extDir, N_UPDATE);

    const metricStats = (key) => stats(r.interactions.map((x) => x[key]));
    r.summary = {
      cold_nav_to_mount: stats(r.cold.nav_to_mount),
      cold_launch_to_mount: stats(r.cold.launch_to_mount),
      warm_reload_to_mount: stats(r.warm),
      key_to_first_audio: metricStats('key_to_first_audio_ms'),
      key_to_first_text: metricStats('key_to_first_text_ms'),
      first_interim_send_to_input: metricStats('first_interim_send_to_input_ms'),
      stop_to_firstchar: metricStats('stop_to_firstchar_ms'),
      stop_firstchar_send_to_input: metricStats('stop_firstchar_send_to_input_ms'),
      finish_to_final_text: metricStats('finish_to_final_text_ms'),
      finish_idle: metricStats('finish_idle_ms'),
      panel_open: metricStats('panel_open_ms'),
      autosend: stats(r.autosend),
      update_mount_before_request_done: r.updateBlocking.filter((x) => x.mount_before_request_done).length,
      update_samples: r.updateBlocking.length,
    };
    results.backends[backend] = r;
    console.log(`[bench] ${backend} summary:`);
    for (const [k, v] of Object.entries(r.summary)) {
      if (v && typeof v === 'object' && 'p50' in v) console.log(`  ${k}: n=${v.n} p50=${v.p50} p95=${v.p95} (min=${v.min} max=${v.max})`);
      else console.log(`  ${k}: ${v}`);
    }
  } catch (e) {
    console.error(`[bench] ${backend} 失败:`, e && e.stack || e);
    results.backends[backend] = Object.assign(r, { error: String(e && e.message || e) });
    process.exitCode = 1;
  }
}

console.log('\n[bench] JSON_BEGIN');
console.log(JSON.stringify(results, null, 2));
console.log('[bench] JSON_END');
if (JSON_OUT) {
  const outPath = path.isAbsolute(JSON_OUT) ? JSON_OUT : path.join(repoRoot, JSON_OUT);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(results, null, 2), 'utf8');
  console.log('[bench] saved ' + outPath);
}

server.close();
if (extDir) {
  try { fs.rmSync(extDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (e) { /* ignore */ }
}
process.exit(process.exitCode || 0);
