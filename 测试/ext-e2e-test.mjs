// 扩展端到端测试：本地 mock 讯飞 WebSocket + 无头 Edge（假麦克风）+ 解压加载的 MV3 扩展。
// 覆盖：ok（内嵌按钮/实时流入/完成/取消还原/面板打开关闭/保存写入 storage）、
//       silent（服务端直接给最终结果）、error（11200 中文错误并还原原文）、
//       options 设置页（填表单/保存写入 storage/测试连接链路）。
// 内容脚本正式 manifest 只匹配 https://chat.deepseek.com/*；测试时由本脚本在临时目录
// 生成一份测试 manifest（matches/host_permissions 放行本地 127.0.0.1），不动正式 manifest。
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import { findBrowserPath, killBrowser, extraBrowserArgs, spawnOpts } from './browser-utils.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const extSrcDir = path.join(here, '..', 'extension');
const testPagePath = path.join(here, 'ext-test-page.html');
const EXPECTED_VERSION = JSON.parse(fs.readFileSync(path.join(extSrcDir, 'manifest.json'), 'utf8')).version;

const EXPECTED_OK = '你好，世界。这是讯飞';
const EXPECTED_SILENT = '静默测试，服务端自动结束';
const BASE_TEXT = '原有文字';

const results = [];
function check(mode, name, cond, extra) {
  results.push({ mode, name, ok: !!cond });
  console.log((cond ? 'PASS  ' : 'FAIL  ') + '[' + mode + '] ' + name + (cond ? '' : '  >>> ' + JSON.stringify(extra)));
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ------------------------ mock 讯飞服务 ------------------------ */
const mock = { byApp: {}, all: [] };

/* ------------------------ mock GitHub 更新检查端点 ------------------------
 * 测试构建里 updateApiBase 指向本机，background fetch 命中下列路由；
 * 命中次数用于验证 24h 节流 / force 刷新；status 可切换 500 验证失败静默。 */
const ghMock = {
  version: '2.1.1',
  sha: '0123456789abcdef01234567',
  message: 'feat: 远端测试更新',
  status: 200,
  hits: { commits: 0, manifest: 0 },
};

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://localhost');
  if (u.pathname === '/ext-test.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(fs.readFileSync(testPagePath));
    return;
  }
  if (u.pathname === '/repos/gideonwj/deepseek-voice-input/commits/main') {
    ghMock.hits.commits++;
    if (ghMock.status !== 200) { res.writeHead(ghMock.status); res.end('gh error'); return; }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      sha: ghMock.sha,
      html_url: 'https://github.com/gideonwj/deepseek-voice-input/commit/' + ghMock.sha,
      commit: { message: ghMock.message, committer: { date: '2027-01-02T00:00:00Z' } },
    }));
    return;
  }
  if (u.pathname === '/repos/gideonwj/deepseek-voice-input/contents/extension/manifest.json') {
    ghMock.hits.manifest++;
    if (ghMock.status !== 200) { res.writeHead(ghMock.status); res.end('gh error'); return; }
    const content = Buffer.from(JSON.stringify({ version: ghMock.version })).toString('base64');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ content }));
    return;
  }
  res.writeHead(404); res.end('not found');
});

const wss = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, socket, head) => {
  const u = new URL(req.url, 'http://localhost');
  if (u.pathname === '/v2/iat') {
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
    return;
  }
  if (u.pathname === '/v2/iat-slow') {
    // 延迟 2.5 秒完成握手：用于测试“正在连接讯飞…”阶段取消会话时是否立即清理（无残留定时器/无迟到报错）
    setTimeout(() => {
      try {
        if (socket.destroyed) { socket.destroy(); return; }
        wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
      } catch (e) { try { socket.destroy(); } catch (e2) { /* ignore */ } }
    }, 2500);
    return;
  }
  socket.destroy();
});

// 官方协议字段：sn=片段序号、pgs=apd(追加)/rpl(替换)、rg=替换区间、ls=最后一片；text 经 ws.cw.w 承载
function sendResult(ws, { status, sn, pgs, rg, ls, text }) {
  const result = { ws: [{ cw: [{ w: text }] }] };
  if (sn != null) result.sn = sn;
  if (pgs) result.pgs = pgs;
  if (rg) result.rg = rg;
  if (ls != null) result.ls = ls;
  ws.send(JSON.stringify({
    code: 0, message: 'success', sid: 'mock',
    data: { status, result },
  }));
}

// 讯飞 business 官方允许字段（dwa=wpgs 为开启流式动态修正）；出现其他键即视为自编字段
const ALLOWED_BUSINESS_KEYS = ['language', 'domain', 'accent', 'eos', 'ptt', 'rlang', 'nunum', 'dwa'];

let connSeq = 0;
wss.on('connection', (ws, req) => {
  const u = new URL(req.url, 'http://localhost');
  connSeq++;
  const state = {
    seq: connSeq,
    appId: null,
    url: {
      hasAuthorization: !!u.searchParams.get('authorization'),
      authDecoded: (() => { try { return Buffer.from(u.searchParams.get('authorization') || '', 'base64').toString('utf8'); } catch (e) { return ''; } })(),
      date: u.searchParams.get('date'),
      host: u.searchParams.get('host'),
    },
    frames: 0, statuses: [], audioBytes: 0, bytesList: [], firstFrame: null, errors: [], interimSent: false, finalSent: false, closed: false,
  };
  mock.all.push(state);

  ws.on('message', (buf) => {
    let msg;
    try { msg = JSON.parse(buf.toString('utf8')); }
    catch (e) { state.errors.push('非 JSON 帧'); return; }
    const d = msg.data || {};
    const audioBuf = Buffer.from(d.audio || '', 'base64');
    state.frames++;

    if (state.frames === 1) {
      state.appId = msg.common && msg.common.app_id;
      if (!mock.byApp[state.appId]) mock.byApp[state.appId] = state;
      state.firstFrame = {
        appId: state.appId,
        business: msg.business || null,
        status: d.status, format: d.format, encoding: d.encoding, audioLen: audioBuf.length,
      };
      if (d.status !== 0) state.errors.push('首帧 status 应为 0，实际 ' + d.status);
      if (d.format !== 'audio/L16;rate=16000' || d.encoding !== 'raw') state.errors.push('音频格式参数不对');
      if (audioBuf.length !== 1280) state.errors.push('首帧音频应为 1280 字节，实际 ' + audioBuf.length);
      if (state.appId === 'testapp' || state.appId === 'optionapp') {
        const b = msg.business;
        if (!b || b.domain !== 'iat' || b.language !== 'zh_cn' || b.accent !== 'mandarin') state.errors.push('business 参数不对');
        if (!b || b.dwa !== 'wpgs') state.errors.push('business 未开启 dwa=wpgs 动态修正');
        const unknownKeys = Object.keys(b || {}).filter((k) => !ALLOWED_BUSINESS_KEYS.includes(k));
        if (unknownKeys.length) state.errors.push('business 出现自编字段：' + unknownKeys.join(','));
      }
      if (state.appId === 'badapp') {
        setTimeout(() => {
          try {
            ws.send(JSON.stringify({ code: 11200, message: 'HMAC signature cannot be verified', sid: 'mock' }));
            ws.close();
          } catch (e) { /* ignore */ }
        }, 120);
        return;
      }
      if (state.appId === 'silentapp') {
        setTimeout(() => {
          try { sendResult(ws, { status: 2, sn: 1, pgs: 'apd', text: EXPECTED_SILENT }); } catch (e) { /* ignore */ }
          state.finalSent = true;
          setTimeout(() => { try { ws.close(); } catch (e) { /* ignore */ } }, 120);
        }, 500);
        return;
      }
    } else if (d.status === 0) {
      state.errors.push('出现了多个 status=0 帧');
    }
    if (audioBuf.length % 2 !== 0) state.errors.push('PCM 字节数不是偶数');
    if (audioBuf.length > 1280) state.errors.push('单帧音频超过 1280 字节: ' + audioBuf.length);
    state.audioBytes += audioBuf.length;
    state.bytesList.push(audioBuf.length);
    state.statuses.push(d.status);

    if (state.appId === 'testapp') {
      if (d.status === 1 && !state.interimSent && state.frames >= 3) {
        state.interimSent = true;
        sendResult(ws, { status: 1, sn: 1, pgs: 'apd', text: '你好，' });
      }
      if (d.status === 2) {
        if (state.statuses.filter((s) => s === 2).length > 1) state.errors.push('出现多个 status=2 帧');
        setTimeout(() => {
          sendResult(ws, { status: 1, sn: 2, pgs: 'apd', text: '世界。' });
          setTimeout(() => {
            sendResult(ws, { status: 2, sn: 3, pgs: 'rpl', rg: [2, 3], text: '世界。这是讯飞' });
            state.finalSent = true;
          }, 60);
        }, 80);
      }
    }
  });
  ws.on('close', () => { state.closed = true; });
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const httpPort = server.address().port;
console.log('mock 服务已启动：http://127.0.0.1:' + httpPort);

const edgePath = findBrowserPath();
if (!edgePath) { console.error('找不到可用浏览器（可设置环境变量 DSV_BROWSER 指定浏览器可执行文件）'); process.exit(2); }

async function freePort() {
  return new Promise((resolve) => {
    const s = http.createServer();
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
}

/* ------------------------ 测试用临时扩展构建 ------------------------ */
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
  const buildDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsv-ext-build-'));
  copyDir(extSrcDir, buildDir);
  // 测试构建：临时把 DEFAULT_CONFIG.updateCheck 默认置 false，避免 onInstalled/onStartup
  // 触发对真实 api.github.com 的请求；更新检查场景再显式写入 updateApiBase 并开启。
  const corePath = path.join(buildDir, 'shared', 'core.js');
  let coreSrc = fs.readFileSync(corePath, 'utf8');
  coreSrc = coreSrc.replace('updateCheck: true,', 'updateCheck: false,');
  fs.writeFileSync(corePath, coreSrc);
  const manifestPath = path.join(buildDir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  // 测试放行本地 mock 页面与 WS（正式 manifest 不含这些）
  manifest.content_scripts[0].matches = [`http://127.0.0.1:${httpPort}/*`];
  manifest.host_permissions = manifest.host_permissions.concat([
    `http://127.0.0.1:${httpPort}/*`,
    `ws://127.0.0.1:${httpPort}/*`,
  ]);
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  return buildDir;
}

/* ------------------------ Edge / CDP 驱动 ------------------------ */
class EdgeDriver {
  constructor(buildDir) {
    this.buildDir = buildDir;
    this.edge = null;
    this.cdp = null;
    this.conns = new Map(); // key -> { cdp, pending, msgId, target }
    this.msgId = 0;
    this.targetsCache = [];
  }

  conn(key) {
    const c = this.conns.get(key);
    if (!c) throw new Error('CDP 连接不存在：' + key);
    return c;
  }

  async launch(pageUrl) {
    const dbgPort = await freePort();
    this.dbgPort = dbgPort;
    const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsv-ext-profile-'));
    const args = [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--window-size=1280,900',
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--autoplay-policy=no-user-gesture-required',
      `--load-extension=${this.buildDir}`,
      `--disable-extensions-except=${this.buildDir}`,
      `--remote-debugging-port=${dbgPort}`,
      `--user-data-dir=${profileDir}`,
      ...extraBrowserArgs(),
      'about:blank',
    ];
    this.edge = spawn(edgePath, args, spawnOpts());
    this.profileDir = profileDir;
    if (pageUrl) this.startPageUrl = pageUrl;
  }

  async listTargets() {
    for (let i = 0; i < 40; i++) {
      try {
        const list = await fetch(`http://127.0.0.1:${this.dbgPort}/json/list`).then((r) => r.json());
        this.targetsCache = list;
        return list;
      } catch (e) { /* retry */ }
      await sleep(200);
    }
    return this.targetsCache;
  }

  async findTarget(pred, timeoutMs = 15000) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
      const list = await this.listTargets();
      const t = list.find(pred);
      if (t) return t;
      await sleep(250);
    }
    return null;
  }

  async attach(key, target) {
    const cdp = new WebSocket(target.webSocketDebuggerUrl);
    const pending = new Map();
    const entry = { cdp, pending, msgId: 0, target, exceptions: [] };
    await new Promise((resolve, reject) => { cdp.onopen = resolve; cdp.onerror = () => reject(new Error('CDP ws error')); });
    cdp.onmessage = (ev) => {
      let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (m.method === 'Runtime.consoleAPICalled') {
        const args = (m.params.args || []).map((a) => a.value !== undefined ? String(a.value) : (a.description || a.type)).join(' ');
        console.log('  [' + (target.type || key) + ' 控制台] ' + args);
      }
      if (m.method === 'Runtime.exceptionThrown') {
        const d = m.params.exceptionDetails;
        const txt = (d.exception && d.exception.description) || d.text;
        entry.exceptions.push(txt);
        console.log('  [' + (target.type || key) + ' 异常] ' + txt);
      }
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    };
    this.conns.set(key, entry);
    this.cdp = cdp;
    return entry;
  }

  send(key, method, params = {}) {
    const c = this.conn(key);
    return new Promise((resolve) => {
      const id = ++c.msgId; c.pending.set(id, resolve);
      c.cdp.send(JSON.stringify({ id, method, params }));
    });
  }

  async evalJs(expression, key = 'page', awaitPromise = true) {
    const r = await this.send(key, 'Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
    if (r.result && r.result.exceptionDetails) {
      throw new Error('页面求值异常: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 300));
    }
    return r.result && r.result.result ? r.result.result.value : undefined;
  }

  async mouseClick(x, y, button = 'left') {
    await this.send('page', 'Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', pointerType: 'mouse' });
    await this.send('page', 'Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, buttons: button === 'right' ? 2 : 1, clickCount: 1, pointerType: 'mouse' });
    await this.send('page', 'Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button, buttons: 0, clickCount: 1, pointerType: 'mouse' });
  }

  async waitFor(pred, timeoutMs, intervalMs = 100) {
    const t0 = Date.now();
    let last;
    while (Date.now() - t0 < timeoutMs) {
      last = await this.evalJs('window.__dsvState ? window.__dsvState() : null');
      if (last && pred(last)) return last;
      await sleep(intervalMs);
    }
    return last;
  }

  async openPage(url) {
    await fetch(`http://127.0.0.1:${this.dbgPort}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' }).catch(() => {});
    const t = await this.findTarget((x) => x.type === 'page' && x.url.includes('ext-test.html'));
    if (!t) throw new Error('找不到测试页目标');
    await this.attach('page', t);
    await this.send('page', 'Runtime.enable');
  }

  // 从一批 service_worker 目标里按 manifest 名称认出本扩展（temp profile 里可能有 Edge 自带扩展 SW）
  async findOurSw() {
    const t0 = Date.now();
    while (Date.now() - t0 < 15000) {
      const list = await this.listTargets();
      const sws = list.filter((x) => x.type === 'service_worker');
      for (const t of sws) {
        try {
          const ws = new WebSocket(t.webSocketDebuggerUrl);
          await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
          const id = 1;
          const name = await new Promise((resolve) => {
            ws.onmessage = (ev) => {
              const m = JSON.parse(ev.data);
              if (m.id === id) resolve(m.result && m.result.result ? m.result.result.value : null);
            };
            ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: 'chrome.runtime.getManifest().name', returnByValue: true } }));
          });
          ws.close();
          if (name === 'DeepSeek 语音输入') return t;
        } catch (e) { /* 跳过不可达的 SW */ }
      }
      await sleep(300);
    }
    return null;
  }

  async seedStorage(config) {
    const sw = await this.findOurSw();
    if (!sw) throw new Error(swMissingMsg());
    this.swTarget = sw;
    await this.attach('sw', sw);
    await this.send('sw', 'Runtime.enable');
    await this.evalJs(`chrome.storage.local.set(${JSON.stringify({ [DSV_KEY]: config })})`, 'sw');
  }

  async readStorage() {
    const v = await this.evalJs(`chrome.storage.local.get('${DSV_KEY}').then(r => r.${DSV_KEY})`, 'sw');
    return v;
  }

  kill() {
    for (const c of this.conns.values()) { try { c.cdp.close(); } catch (e) { /* ignore */ } }
    killBrowser(this.edge);
    setTimeout(() => {
      for (const d of [this.profileDir]) {
        try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch (e) { /* ignore */ }
      }
    }, 1200);
  }
}

const DSV_KEY = 'dsv_config_v1';
// 品牌版 Google Chrome 137+ 已禁用 --load-extension，扩展不会被加载、自然找不到 Service Worker；报错时带上浏览器路径方便定位。
const swMissingMsg = () => '找不到本扩展 service worker（若浏览器是品牌版 Google Chrome 137+，--load-extension 已被禁用，请改用 Chrome for Testing / Chromium / Edge；当前浏览器：' + edgePath + '）';

function modeConfig(mode) {
  const appId = mode === 'error' ? 'badapp' : (mode === 'silent' ? 'silentapp' : 'testapp');
  const autoSend = mode === 'autosendok' || mode === 'autosendfail';
  const pathName = mode === 'slowhs' ? '/v2/iat-slow' : '/v2/iat';
  return {
    appId,
    apiKey: 'testkey',
    apiSecret: 'testsecret',
    language: 'zh_cn',
    eos: 2000,
    autoSend,
    endpoint: `ws://127.0.0.1:${httpPort}${pathName}`,
  };
}

/* ------------------------ 场景运行 ------------------------ */
async function runPageMode(mode) {
  console.log('\n================ 场景：' + mode + ' ================');
  const buildDir = buildTestExtension();
  const driver = new EdgeDriver(buildDir);
  let ok = true;
  try {
    await driver.launch();
    await driver.seedStorage(modeConfig(mode));
    await driver.openPage(`http://127.0.0.1:${httpPort}/ext-test.html?mode=${mode}`);

    let ready = false;
    for (let i = 0; i < 60; i++) {
      ready = await driver.evalJs('window.__DSV_READY === true');
      if (ready) break;
      await sleep(150);
    }
    const initState = await driver.evalJs('window.__dsvState ? window.__dsvState() : null');
    check(mode, '扩展内容脚本加载并挂载（shadow DOM + 输入框内嵌麦克风按钮）',
      !!initState && initState.placement === 'inline' && initState.inlineMicExists && initState.inlineMicParentId === 'fake-toolbar' && initState.inlineMicClass === '',
      initState && { placement: initState.placement, parent: initState.inlineMicParentId, cls: initState.inlineMicClass });

    // 预置已有文字，光标放末尾
    await driver.evalJs(`(() => { const inp = document.getElementById('fake-input'); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(inp, ${JSON.stringify(BASE_TEXT)}); inp.dispatchEvent(new Event('input', { bubbles: true })); inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); return inp.value; })()`);
    const micRect0 = await driver.evalJs('__dsvRect("mic")');
    const clickAt = Date.now();
    await driver.mouseClick(micRect0.x, micRect0.y);

    if (mode === 'ok') {
      // v1.1.0：点击即进入“正在听…”（不再等 background/offscreen/gUM 回调）
      const immediate = await driver.waitFor((s) => !s.capsuleHidden && s.capStatus.includes('正在听'), 1500, 50);
      check(mode, '点击麦克风后立即显示声波胶囊与“正在听…”（不等待后台/麦克风回调）',
        !!immediate && immediate.capsuleHidden === false && immediate.capStatus.includes('正在听') && (Date.now() - clickAt) < 1500,
        immediate && { cap: immediate.capsuleHidden, status: immediate.capStatus, dt: Date.now() - clickAt });
      const shadowInfo = await driver.evalJs(`(async () => { const h = document.getElementById('dsv-root'); const st = await window.__dsvTest.state(); return { open: h ? h.shadowRoot !== null : null, hookOk: !!st, viaPage: typeof h.shadowRoot }; })()`);
      check(mode, '面板使用 closed Shadow DOM（页面读不到内部 DOM；仅本地测试页有只读查询桥）',
        !!shadowInfo && shadowInfo.open === false && shadowInfo.hookOk === true, shadowInfo);
      const rec = await driver.waitFor((s) => s.inlineMicClass.includes('dsv-recording') && !s.capsuleHidden && s.capStatus.includes('正在听'), 10000);
      check(mode, '点击输入框内麦克风后开始录音：按钮变红、胶囊显示“正在听…”',
        !!rec && rec.inlineMicClass.includes('dsv-recording') && rec.capsuleHidden === false && rec.capStatus.includes('正在听'),
        rec && { cls: rec.inlineMicClass, capHidden: rec.capsuleHidden, status: rec.capStatus });
      check(mode, '胶囊里出现声波与计时（00:00 起步）', !!rec && /^\d\d:\d\d$/.test(rec.capTime || ''), rec && rec.capTime);

      const live = await driver.waitFor((s) => s.inputValue === BASE_TEXT + '你好，' && !s.capsuleHidden && s.inlineMicClass.includes('dsv-recording'), 8000);
      check(mode, '说话过程中文字实时流进输入框（原有文字 + 你好，）且仍在录音中',
        !!live && live.inputValue === BASE_TEXT + '你好，' && live.inlineMicClass.includes('dsv-recording') && !live.capsuleHidden,
        live && { val: live.inputValue, cls: live.inlineMicClass });
      check(mode, '计时器在走（≥ 00:00）', !!live && /^\d\d:\d\d$/.test(live.capTime || ''), live && live.capTime);

      // 先确认 mock 讯飞已收到 >0.5 秒 PCM，避免跨平台/慢机下固定等待造成时长断言偶发抖动
      for (let i = 0; i < 80; i++) {
        const conn = mock.all.find((x) => x.appId === 'testapp');
        if (conn && conn.audioBytes > 16800) break;
        await sleep(100);
      }
      await sleep(150);
      const doneRect = await driver.evalJs('__dsvRect("cap-done")');
      await driver.mouseClick(doneRect.x, doneRect.y);
      const wantFinal = BASE_TEXT + EXPECTED_OK;
      const fin = await driver.waitFor((s) => s.inputValue === wantFinal && s.capsuleHidden && s.inlineMicClass === '', 9000);
      check(mode, '点击“完成”后最终文字写入输入框（接着原有文字）', !!fin && fin.inputValue === wantFinal, { got: fin && fin.inputValue, want: wantFinal });
      check(mode, '光标落在插入文字末尾', !!fin && fin.selectionStart === wantFinal.length && fin.selectionEnd === wantFinal.length, fin && { s: fin.selectionStart, e: fin.selectionEnd });
      check(mode, '完成后胶囊消失、按钮恢复空闲', !!fin && fin.capsuleHidden && fin.inlineMicClass === '', fin && { capHidden: fin.capsuleHidden, cls: fin.inlineMicClass });
      check(mode, '完成后提示“已填入输入框”（ok 样式）', !!fin && fin.toastTitle === '已填入输入框' && /toast ok/.test(fin.toastClass), fin && { title: fin.toastTitle, cls: fin.toastClass });

      // 第二轮：实时文字 → 取消 → 还原
      await driver.mouseClick(micRect0.x, micRect0.y);
      const live2 = await driver.waitFor((s) => s.inputValue === wantFinal + '你好，' && s.inlineMicClass.includes('dsv-recording'), 8000);
      check(mode, '第二轮开始后实时文字再次流进输入框', !!live2 && live2.inputValue === wantFinal + '你好，', live2 && live2.inputValue);
      const cancelRect = await driver.evalJs('__dsvRect("cap-cancel")');
      await driver.mouseClick(cancelRect.x, cancelRect.y);
      const cancelled = await driver.waitFor((s) => s.capsuleHidden && s.inlineMicClass === '' && s.inputValue === wantFinal, 6000);
      check(mode, '点击“取消”后输入框还原为说话前内容、胶囊消失、按钮恢复空闲',
        !!cancelled && cancelled.inputValue === wantFinal && cancelled.capsuleHidden && cancelled.inlineMicClass === '',
        cancelled && { val: cancelled.inputValue, cap: cancelled.capsuleHidden, cls: cancelled.inlineMicClass });
      check(mode, '取消后提示“已取消”', !!cancelled && cancelled.toastTitle === '已取消', cancelled && cancelled.toastTitle);

      // 右键麦克风 → 打开设置面板并回填
      await driver.mouseClick(micRect0.x, micRect0.y, 'right');
      await sleep(350);
      const afterCtx = await driver.evalJs('window.__dsvState()');
      check(mode, '在麦克风上点右键能打开设置面板', !!afterCtx && afterCtx.panelHidden === false, afterCtx && { panelHidden: afterCtx.panelHidden });
      const dsvTitles = await driver.evalJs(`(async () => {
        const t = window.__dsvTest;
        const mic = document.getElementById('dsv-inline-mic');
        const p = await t.q('#panel .panel-title span');
        return { panel: p, micTitle: mic && mic.title, micAria: mic && mic.getAttribute('aria-label') };
      })()`);
      check(mode, '设置面板标题与麦克风提示统一为「DeepSeek 语音输入」',
        !!dsvTitles && dsvTitles.panel === 'DeepSeek 语音输入 · 设置' && /^DeepSeek 语音输入/.test(dsvTitles.micTitle || '') && dsvTitles.micAria === 'DeepSeek 语音输入',
        dsvTitles);
      check(mode, '设置面板回填了当前配置（密钥 password 遮蔽，快照只回传元数据）',
        !!afterCtx && afterCtx.panelValues && afterCtx.panelValues.appId === 'testapp' && afterCtx.panelValues.lang === 'zh_cn' && afterCtx.panelValues.eos === '2000' && afterCtx.panelValues.autoSend === false &&
        afterCtx.secretFields && afterCtx.secretFields.apiKeyType === 'password' && afterCtx.secretFields.apiSecretType === 'password' &&
        afterCtx.secretFields.apiKeyLength === 7 && afterCtx.secretFields.apiSecretLength === 10 &&
        afterCtx.secretFields.apiKeyFilled === true && afterCtx.secretFields.apiSecretFilled === true,
        afterCtx && { panelValues: afterCtx.panelValues, secretFields: afterCtx.secretFields });
      const snapPublic = (s) => JSON.stringify({ panelValues: s && s.panelValues, secretFields: s && s.secretFields });
      check(mode, '状态快照不回传密钥明文（panelValues/secretFields 不含 testkey/testsecret）',
        !snapPublic(afterCtx).includes('testkey') && !snapPublic(afterCtx).includes('testsecret'), afterCtx && { panelValues: afterCtx.panelValues, secretFields: afterCtx.secretFields });

      // 真实鼠标点击密钥显隐切换按钮：password → text，再点一次回 password
      const pwRect = await driver.evalJs('__dsvRect("pw-apikey")');
      await driver.mouseClick(pwRect.x, pwRect.y);
      const toggled = await driver.evalJs('window.__dsvState()');
      check(mode, '点击 APIKey「显示」按钮后密钥框切为 text 明文',
        !!toggled && toggled.secretFields && toggled.secretFields.apiKeyType === 'text', toggled && toggled.secretFields);
      const pwRect2 = await driver.evalJs('__dsvRect("pw-apikey")');
      await driver.mouseClick(pwRect2.x, pwRect2.y);
      const toggledBack = await driver.evalJs('window.__dsvState()');
      check(mode, '再点一次切回 password 遮蔽',
        !!toggledBack && toggledBack.secretFields && toggledBack.secretFields.apiKeyType === 'password', toggledBack && toggledBack.secretFields);
      // v1.1.0：右键设置面板里的麦克风权限状态行 + 去授权按钮
      const perm = await driver.waitFor((s) => s.permText && !s.permText.includes('检测中'), 4000);
      check(mode, '设置面板显示麦克风权限状态行与「去授权/设置页」按钮（状态已从后台查询返回）',
        !!perm && /麦克风已授权|尚未授权|麦克风权限未知|已被拒绝/.test(perm.permText) && ['去授权', '设置页'].includes(perm.permBtnText),
        perm && { permText: perm.permText, permBtnText: perm.permBtnText, permClass: perm.permClass });

      // 点面板外空白处关闭
      const otherRect = await driver.evalJs('(() => { const r = document.getElementById("other").getBoundingClientRect(); return { x: r.left + 20, y: r.top + 8 }; })()');
      await driver.mouseClick(otherRect.x, otherRect.y);
      await sleep(250);
      const afterOutside = await driver.evalJs('window.__dsvState()');
      check(mode, '点击面板外空白处能关闭设置面板', !!afterOutside && afterOutside.panelHidden === true, afterOutside && { panelHidden: afterOutside.panelHidden });

      // 再右键打开 → 点保存 → storage 写入
      // toast 与设置面板同处底部锚定的 .stack 列：上一步「已取消」toast 自动收起时面板会整体下移约 51px，
      // 若恰在收起瞬间先取按钮坐标再点击，点击会落空（Chrome for Testing 159 上可复现），故先等提示收起再取坐标。
      await driver.waitFor((s) => s.toastHidden === true, 3000);
      await driver.mouseClick(micRect0.x, micRect0.y, 'right');
      await sleep(300);
      const saveRect = await driver.evalJs('__dsvRect("btn-save")');
      await driver.mouseClick(saveRect.x, saveRect.y);
      await sleep(400);
      const afterSave = await driver.evalJs('window.__dsvState()');
      const stored = await driver.readStorage();
      check(mode, '点击保存后面板关闭、出现“设置已保存”提示、chrome.storage.local 写入 dsv_config_v1',
        !!afterSave && afterSave.panelHidden === true && afterSave.toastTitle === '设置已保存' &&
        stored && stored.appId === 'testapp',
        { panelHidden: afterSave && afterSave.panelHidden, toast: afterSave && afterSave.toastTitle, stored });
      check(mode, '保存后本地存储仍写明文密钥（产品行为：未做客户端加密）',
        !!stored && stored.apiKey === 'testkey' && stored.apiSecret === 'testsecret', stored);
      check(mode, '保存后状态快照仍不回传密钥明文',
        !snapPublic(afterSave).includes('testkey') && !snapPublic(afterSave).includes('testsecret'), afterSave && afterSave.panelValues);

      // 设置面板的「去授权 / 设置页」按钮 → 打开扩展设置页 options.html
      // 同理先等「设置已保存」toast 自动收起（否则面板位置随 toast 显隐变化），再等面板弹出动画结束后取坐标。
      await driver.waitFor((s) => s.toastHidden === true, 4000);
      await driver.mouseClick(micRect0.x, micRect0.y, 'right');
      const perm2 = await driver.waitFor((s) => s.panelHidden === false && s.permBtnText && !s.permText.includes('检测中'), 4000);
      await sleep(250);
      const authRect = await driver.evalJs('__dsvRect("btn-auth")');
      if (perm2 && authRect) await driver.mouseClick(authRect.x, authRect.y);
      const optTarget = await driver.findTarget((x) => x.type === 'page' && x.url.includes('options.html'), 5000);
      check(mode, '设置面板点「去授权/设置页」能打开扩展设置页 options.html', !!optTarget && !!authRect, { opened: !!optTarget, btn: perm2 && perm2.permBtnText });
    } else if (mode === 'robust') {
      const r1 = await driver.waitFor((s) => s.inputValue === BASE_TEXT + '你好，' && s.inlineMicClass.includes('dsv-recording'), 8000);
      check(mode, '第 1 轮：说话中文字实时流入（原有文字 + 你好，）', !!r1 && r1.inputValue === BASE_TEXT + '你好，', r1 && r1.inputValue);
      // 录音期间用户自己往输入框里打了字（模拟用户改内容）
      await driver.evalJs(`(() => { const inp = document.getElementById('fake-input'); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(inp, inp.value + '用户打字'); inp.dispatchEvent(new Event('input', { bubbles: true })); inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); return inp.value; })()`);
      await sleep(200);
      const doneRect = await driver.evalJs('__dsvRect("cap-done")');
      await driver.mouseClick(doneRect.x, doneRect.y);
      const want1 = BASE_TEXT + '你好，' + '用户打字' + EXPECTED_OK;
      const f1 = await driver.waitFor((s) => s.inputValue.includes(EXPECTED_OK) && s.capsuleHidden && s.inlineMicClass === '' && s.toastTitle === '已填入输入框', 9000);
      check(mode, '录音中用户手动改过输入框后，最终文字仍写入且不覆盖用户新输入（写在当前光标处）',
        !!f1 && f1.inputValue === want1, { got: f1 && f1.inputValue, want: want1 });

      // 第 2 轮：录音中页面替换了 textarea 节点（如路由切换重渲染）→ 自动改写到新的当前输入框
      await driver.mouseClick(micRect0.x, micRect0.y);
      const r2 = await driver.waitFor((s) => s.inputValue === want1 + '你好，' && s.inlineMicClass.includes('dsv-recording'), 8000);
      check(mode, '第 2 轮：实时文字再次流入（接在上轮结果后）', !!r2 && r2.inputValue === want1 + '你好，', r2 && r2.inputValue);
      await driver.evalJs(`(() => { const old = document.getElementById('fake-input'); const nw = old.cloneNode(false); nw.value = ''; old.replaceWith(nw); nw.focus(); return true; })()`);
      await sleep(150);
      const doneRect2 = await driver.evalJs('__dsvRect("cap-done")');
      await driver.mouseClick(doneRect2.x, doneRect2.y);
      const f2 = await driver.waitFor((s) => s.inputValue === EXPECTED_OK && s.capsuleHidden && s.inlineMicClass === '' && s.toastTitle === '已填入输入框', 9000);
      check(mode, '录音中原 textarea 被替换（脱离 DOM）后，最终文字写入新的当前输入框而非丢弃/报错',
        !!f2 && f2.inputValue === EXPECTED_OK, f2 && f2.inputValue);
    } else if (mode === 'silent') {
      const want = BASE_TEXT + EXPECTED_SILENT;
      const fin = await driver.waitFor((s) => s.inputValue === want && s.capsuleHidden && s.inlineMicClass === '', 12000);
      check(mode, '服务端不给中间结果、直接 status=2 时，最终文字仍准确写入输入框', !!fin && fin.inputValue === want, { got: fin && fin.inputValue, want });
      check(mode, '胶囊消失、按钮恢复空闲、提示“已填入输入框”', !!fin && fin.capsuleHidden && fin.inlineMicClass === '' && fin.toastTitle === '已填入输入框', fin && { capHidden: fin.capsuleHidden, cls: fin.inlineMicClass, title: fin.toastTitle });
    } else if (mode === 'error') {
      const fin = await driver.waitFor((s) => /toast error/.test(s.toastClass || '') && s.inlineMicClass === '' && s.capsuleHidden, 12000);
      check(mode, '讯飞返回 11200 时：出现 error 提示、胶囊消失、按钮回到空闲',
        !!fin && /toast error/.test(fin.toastClass || '') && fin.inlineMicClass === '' && fin.capsuleHidden,
        fin && { cls: fin.toastClass, micCls: fin.inlineMicClass, cap: fin.capsuleHidden });
      const msgText = (fin && (fin.toastTitle + ' ' + fin.toastBody)) || '';
      check(mode, '错误提示为中文且照录官方错误码表原文（11200 → 总调用量超过上限…）', /讯飞错误 11200：总调用量超过上限、功能未授权或授权已过期。处理方式：查看当前套餐用量是否已到上线/.test(msgText), msgText);
      check(mode, '出错后输入框还原为原有文字、未被写入识别内容', !!fin && fin.inputValue === BASE_TEXT, fin && fin.inputValue);
    } else if (mode === 'autosendok' || mode === 'autosendfail') {
      const live = await driver.waitFor((s) => s.inputValue === BASE_TEXT + '你好，' && s.inlineMicClass.includes('dsv-recording'), 8000);
      check(mode, '自动发送场景：先进入录音并收到中间文字', !!live && live.inputValue === BASE_TEXT + '你好，', live && live.inputValue);
      const doneRectA = await driver.evalJs('__dsvRect("cap-done")');
      await driver.mouseClick(doneRectA.x, doneRectA.y);
      const fin = await driver.waitFor((s) => s.capsuleHidden && s.inlineMicClass === '' && (s.toastTitle === '已填入并发送' || s.toastTitle === '已填入输入框'), 12000);
      if (mode === 'autosendok') {
        const sentFlag = await driver.evalJs('window.__dsvAutoSent === true');
        check(mode, '自动发送开启且页面响应回车：输入框被清空后提示“已填入并发送”（ok 样式）',
          !!fin && fin.toastTitle === '已填入并发送' && /toast ok/.test(fin.toastClass) && sentFlag === true, fin && { title: fin.toastTitle, cls: fin.toastClass, sentFlag });
      } else {
        check(mode, '自动发送开启但页面未响应回车：不谎报“已发送”，降级提示“已填入输入框，请手动发送”',
          !!fin && fin.toastTitle === '已填入输入框' && /toast warn/.test(fin.toastClass) && /未能确认自动发送|手动/.test(fin.toastBody) && fin.inputValue === BASE_TEXT + EXPECTED_OK,
          fin && { title: fin.toastTitle, cls: fin.toastClass, body: fin.toastBody, val: fin.inputValue });
      }
    } else if (mode === 'lifecycle') {
      const rec = await driver.waitFor((s) => s.inlineMicClass.includes('dsv-recording') && !s.capsuleHidden, 10000);
      check(mode, '开始录音成功（后续测试 pagehide / 关标签释放）', !!rec && rec.inlineMicClass.includes('dsv-recording'), rec && { cls: rec.inlineMicClass });
      const connsBeforeClose = mock.all.length;
      await driver.evalJs(`(() => { window.dispatchEvent(new Event('pagehide')); return true; })()`);
      const afterHide = await driver.waitFor((s) => s.capsuleHidden && s.inlineMicClass === '' && s.phase === 'idle', 5000);
      let hideClosed = false;
      for (let i = 0; i < 25 && !hideClosed; i++) { await sleep(100); const c = mock.all[mock.all.length - 1]; hideClosed = !!c && c.closed; }
      check(mode, 'pagehide 时取消会话：界面立即恢复空闲并提示“已取消”，讯飞连接被关闭（麦克风释放）',
        !!afterHide && afterHide.capsuleHidden && afterHide.inlineMicClass === '' && hideClosed && afterHide.toastTitle === '已取消',
        afterHide && { cap: afterHide.capsuleHidden, cls: afterHide.inlineMicClass, toast: afterHide.toastTitle, connClosed: hideClosed, connsBeforeClose });

      // 再开一轮录音 → 关闭标签页 → 后台 tabs.onRemoved 取消会话，WS 被关闭
      await driver.mouseClick(micRect0.x, micRect0.y);
      const rec2 = await driver.waitFor((s) => s.inlineMicClass.includes('dsv-recording') && !s.capsuleHidden, 10000);
      check(mode, '第 2 轮录音启动成功', !!rec2 && rec2.inlineMicClass.includes('dsv-recording'), rec2 && rec2.inlineMicClass);
      const conn2 = mock.all[mock.all.length - 1];
      const pageTargetId = driver.conn('page').target.id;
      await fetch(`http://127.0.0.1:${driver.dbgPort}/json/close/${pageTargetId}`).catch(() => {});
      let closeReleased = false;
      for (let i = 0; i < 40 && !closeReleased; i++) { await sleep(100); closeReleased = !!(conn2 && conn2.closed); }
      check(mode, '关闭标签页后会话立即取消：后台 tabs.onRemoved 释放会话，讯飞连接关闭', closeReleased, { connSeq: conn2 && conn2.seq, closed: closeReleased });
    } else if (mode === 'slowhs') {
      const connecting = await driver.waitFor((s) => s.inlineMicClass.includes('dsv-connecting') && !s.capsuleHidden, 4000);
      check(mode, '讯飞握手较慢时界面进入“正在连接讯飞…”阶段（connecting）', !!connecting && connecting.inlineMicClass.includes('dsv-connecting'), connecting && { cls: connecting.inlineMicClass, status: connecting.capStatus });
      // 握手中再点一次麦克风 = 取消
      const micR = await driver.evalJs('__dsvRect("mic")');
      await driver.mouseClick(micR.x, micR.y);
      const cancelled = await driver.waitFor((s) => s.capsuleHidden && s.inlineMicClass === '' && s.phase === 'idle' && s.toastTitle === '已取消', 4000);
      check(mode, '握手中取消：立即回到空闲并提示“已取消”', !!cancelled && cancelled.toastTitle === '已取消' && cancelled.capsuleHidden, cancelled && { title: cancelled.toastTitle, cap: cancelled.capsuleHidden });
      await sleep(3200); // 跨过延迟握手（2.5s），确认没有残留定时器/迟到报错
      const later = await driver.evalJs('window.__dsvState()');
      check(mode, '握手中取消后无残留定时器/迟到报错（3.2 秒后仍保持空闲、提示仍为“已取消”）',
        !!later && later.phase === 'idle' && later.toastTitle === '已取消' && later.capsuleHidden === true,
        later && { phase: later.phase, toast: later.toastTitle, cap: later.capsuleHidden });
    }
    const pageEx = (driver.conn('page') && driver.conn('page').exceptions) || [];
    check(mode, '页面/内容脚本全程无未捕获异常', pageEx.length === 0, pageEx);
  } catch (e) {
    ok = false;
    console.error('测试驱动出错：', e);
    results.push({ mode, name: '测试驱动异常：' + String(e && e.message || e).slice(0, 120), ok: false });
  } finally {
    driver.kill();
    await sleep(300);
    try { fs.rmSync(buildDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch (e) { /* ignore */ }
  }
  return ok;
}

/* ------------------------ options 设置页场景 ------------------------ */
async function runOptionsMode() {
  console.log('\n================ 场景：options 设置页 ================');
  const buildDir = buildTestExtension();
  const driver = new EdgeDriver(buildDir);
  try {
    await driver.launch();
    // 等 SW 起来（此时 storage 为空）
    const sw = await driver.findOurSw();
    if (!sw) throw new Error(swMissingMsg());
    await driver.attach('sw', sw);
    await driver.send('sw', 'Runtime.enable');
    // 预置测试用 endpoint（mock 讯飞地址），三项密钥留空；endpoint 是仅测试用的隐藏字段
    await driver.evalJs(`chrome.storage.local.set(${JSON.stringify({ [DSV_KEY]: {
      appId: '', apiKey: '', apiSecret: '', language: 'zh_cn', eos: 3000, autoSend: false,
      endpoint: `ws://127.0.0.1:${httpPort}/v2/iat`,
    } })})`, 'sw');
    const empty = await driver.readStorage();
    check('options', '全新扩展 storage.local 中三项密钥留空（仅预置测试 endpoint）',
      empty && !empty.appId && !empty.apiKey && !empty.apiSecret, empty);

    // 通过 SW 打开 options 页
    await driver.evalJs('chrome.tabs.create({ url: chrome.runtime.getURL("options.html") })', 'sw');
    const optTarget = await driver.findTarget((x) => x.type === 'page' && x.url.includes('options.html'), 10000);
    if (!optTarget) throw new Error('找不到 options 页目标');
    await driver.attach('page', optTarget);
    await driver.send('page', 'Runtime.enable');
    await sleep(300);

    const initialPw = await driver.evalJs('(() => ["in-appid", "in-apikey", "in-apisecret"].every((id) => document.getElementById(id).type === "password"))()');
    check('options', '三项密钥输入框默认是 password 类型（不回显）', initialPw === true, initialPw);
    const optTitle = await driver.evalJs('document.querySelector(".panel-title span").textContent');
    check('options', '设置页标题为「DeepSeek 语音输入 · 设置」', optTitle === 'DeepSeek 语音输入 · 设置', optTitle);
    const manName = await driver.evalJs('chrome.runtime.getManifest().name', 'sw');
    check('options', 'manifest name 为「DeepSeek 语音输入」', manName === 'DeepSeek 语音输入', manName);
    const man = await driver.evalJs('(() => { const m = chrome.runtime.getManifest(); return { version: m.version, short_name: m.short_name, minChrome: m.minimum_chrome_version, hasOptionsPage: !!m.options_page, hasOptionsUi: !!(m.options_ui && m.options_ui.page === "options.html") }; })()', 'sw');
    check('options', `manifest v${EXPECTED_VERSION}：version=${EXPECTED_VERSION}、short_name≤12 字符、minimum_chrome_version=109、仅保留 options_ui（无冗余 options_page）`,
      !!man && man.version === EXPECTED_VERSION && typeof man.short_name === 'string' && man.short_name.length > 0 && man.short_name.length <= 12 && man.minChrome === '109' && man.hasOptionsPage === false && man.hasOptionsUi === true,
      man);
    const verText = await driver.evalJs('document.getElementById("version").textContent');
    check('options', `设置页版本号显示 v${EXPECTED_VERSION}`, verText === 'v' + EXPECTED_VERSION, verText);

    // v1.1.0：首次打开设置页就有「第一步：授权麦克风」卡片、状态徽标、按钮；点按钮用可见页 getUserMedia 申请并立即释放音轨
    const micCard = await driver.evalJs(`(() => ({
      hasCard: !!document.getElementById('mic-auth'),
      title: (document.querySelector('.mic-auth-title') || {}).textContent || '',
      btn: (document.getElementById('btn-mic-auth') || {}).textContent || '',
      desc: (document.getElementById('mic-desc') || {}).textContent || '',
      status: (document.getElementById('mic-status') || {}).textContent || '',
    }))()`);
    check('options', '设置页顶部有「第一步：授权麦克风」卡片、状态徽标与授权按钮',
      !!micCard && micCard.hasCard && micCard.title.includes('授权麦克风') && /授权麦克风|重新授权|重新检测/.test(micCard.btn) && micCard.desc.includes('授权'),
      micCard);
    const micStatusSettled = await driver.evalJs(`new Promise((resolve) => {
      const el = document.getElementById('mic-status');
      const t0 = Date.now();
      const iv = setInterval(() => {
        if (!el.textContent.includes('检测中') || Date.now() - t0 > 5000) { clearInterval(iv); resolve({ status: el.textContent, cls: el.className, tip: (document.getElementById('mic-tip') || {}).textContent || '' }); }
      }, 100);
    })`);
    check('options', '设置页自动检测扩展源麦克风权限状态（非“检测中”）', !!micStatusSettled && !micStatusSettled.status.includes('检测中') && /已授权|未授权|已被拒绝|未知/.test(micStatusSettled.status), micStatusSettled);
    const authRect = await driver.evalJs('(() => { const r = document.getElementById("btn-mic-auth").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()');
    await driver.mouseClick(authRect.x, authRect.y);
    const authRes = await driver.evalJs(`new Promise((resolve) => {
      const tip = document.getElementById('mic-tip');
      const st = document.getElementById('mic-status');
      const t0 = Date.now();
      const iv = setInterval(() => {
        if (tip.textContent || Date.now() - t0 > 8000) { clearInterval(iv); resolve({ tip: tip.textContent, tipCls: tip.className, status: st.textContent, btn: document.getElementById('btn-mic-auth').textContent }); }
      }, 100);
    })`);
    check('options', '点「授权麦克风」在可见扩展页申请权限（假麦克风自动允许）：状态变为已授权并提示授权成功',
      !!authRes && authRes.status === '已授权' && /授权成功/.test(authRes.tip) && /ok/.test(authRes.tipCls), authRes);

    // 填表单（evaluate 赋值），真实鼠标点保存
    await driver.evalJs(`(() => {
      document.getElementById('in-appid').value = 'optionapp';
      document.getElementById('in-apikey').value = 'optionkey';
      document.getElementById('in-apisecret').value = 'optionsecret';
      document.getElementById('in-lang').value = 'zh_cn';
      document.getElementById('in-eos').value = '3000';
      document.getElementById('in-autosend').checked = false;
      return true;
    })()`);
    await driver.evalJs(`document.getElementById('btn-save').scrollIntoView({ block: 'center' })`);
    const saveRect = await driver.evalJs('(() => { const r = document.getElementById("btn-save").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()');
    await driver.mouseClick(saveRect.x, saveRect.y);
    await sleep(400);
    const stored = await driver.readStorage();
    check('options', 'options 页点保存后 chrome.storage.local 写入三项密钥与语言/静音/自动发送',
      stored && stored.appId === 'optionapp' && stored.apiKey === 'optionkey' && stored.apiSecret === 'optionsecret' &&
      stored.language === 'zh_cn' && String(stored.eos) === '3000' && stored.autoSend === false,
      stored);
    const saveTip = await driver.evalJs('document.getElementById("save-tip").hidden === false');
    check('options', '保存后出现“设置已保存”提示', saveTip, saveTip);

    // 测试连接：真实鼠标点按钮，经 background → offscreen → mock WS
    await driver.evalJs(`document.getElementById('btn-test').scrollIntoView({ block: 'center' })`);
    const testRect = await driver.evalJs('(() => { const r = document.getElementById("btn-test").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()');
    await driver.mouseClick(testRect.x, testRect.y);
    const testRes = await driver.evalJs(`new Promise((resolve) => {
      const t0 = Date.now();
      const iv = setInterval(() => {
        const el = document.getElementById('test-result');
        if (!el.hidden && /连接成功|失败|错误/.test(el.textContent || '')) { clearInterval(iv); resolve({ text: el.textContent, cls: el.className }); }
        else if (Date.now() - t0 > 12000) { clearInterval(iv); resolve({ text: el.textContent, cls: el.className }); }
      }, 150);
    })`);
    check('options', '测试连接链路（options → background → offscreen → mock WS）返回成功',
      !!testRes && /连接成功/.test(testRes.text || '') && /ok/.test(testRes.cls || ''), testRes);

    // 密码显示切换：优先新按钮 id pw-appid，兼容旧 data-for 选择器
    const toggled = await driver.evalJs('(() => { const btn = document.getElementById("pw-appid") || document.querySelector(\'[data-for="in-appid"]\'); if (!btn) return "no-btn"; btn.click(); return document.getElementById("in-appid").type; })()');
    check('options', '点“显示”可把密钥框切为明文', toggled === 'text', toggled);
  } catch (e) {
    console.error('options 场景驱动出错：', e);
    results.push({ mode: 'options', name: '测试驱动异常：' + String(e && e.message || e).slice(0, 120), ok: false });
  } finally {
    driver.kill();
    await sleep(300);
    try { fs.rmSync(buildDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch (e) { /* ignore */ }
  }
}

/* ------------------------ 主题场景（内容页） ------------------------ */
async function runThemeMode() {
  console.log('\n================ 场景：主题 ================');
  const buildDir = buildTestExtension();
  const driver = new EdgeDriver(buildDir);
  try {
    await driver.launch();
    await driver.seedStorage(modeConfig('theme'));
    await driver.openPage(`http://127.0.0.1:${httpPort}/ext-test.html?mode=theme`);
    let ready = false;
    for (let i = 0; i < 60; i++) {
      ready = await driver.evalJs('window.__DSV_READY === true');
      if (ready) break;
      await sleep(150);
    }
    let s = await driver.evalJs('window.__dsvState ? window.__dsvState() : null');
    check('theme', '内容脚本加载，面板默认主题 auto、更新检查关闭',
      !!s && s.panelValues.theme === 'auto' && s.updateCheck === false, s);

    const setScheme = (value) => driver.send('page', 'Emulation.setEmulatedMedia',
      { features: [{ name: 'prefers-color-scheme', value }] });

    await setScheme('light');
    await sleep(150);
    s = await driver.evalJs('window.__dsvState()');
    check('theme', 'auto 主题在系统浅色下解析为 light（stack/内嵌按钮类名一致）',
      !!s && s.resolvedTheme === 'light' && s.stackTheme === 'light' && s.inlineThemeClass === 'light', s);

    await setScheme('dark');
    await sleep(150);
    s = await driver.evalJs('window.__dsvState()');
    check('theme', '系统切深色后 auto 实时变为 dark',
      !!s && s.resolvedTheme === 'dark' && s.stackTheme === 'dark' && s.inlineThemeClass === 'dark', s);

    await setScheme('light');
    await sleep(150);

    // 右键打开面板
    const micRect = await driver.evalJs('__dsvRect("mic")');
    await driver.mouseClick(micRect.x, micRect.y, 'right');
    await sleep(300);

    await driver.evalJs(`__dsvTest.set('#in-theme', 'dark')`);
    await sleep(100);
    s = await driver.evalJs('window.__dsvState()');
    check('theme', '面板下拉选深色后 stackTheme 即时预览为 dark', !!s && s.stackTheme === 'dark', s);

    await driver.evalJs(`__dsvTest.set('#in-theme', 'light')`);
    await sleep(100);
    s = await driver.evalJs('window.__dsvState()');
    check('theme', '面板下拉选浅色后 stackTheme 即时预览为 light', !!s && s.stackTheme === 'light', s);

    await driver.evalJs(`__dsvTest.set('#in-theme', 'auto')`);
    await sleep(100);

    // 保存深色主题
    await driver.evalJs(`__dsvTest.set('#in-theme', 'dark')`);
    const saveRect = await driver.evalJs('__dsvRect("btn-save")');
    await driver.mouseClick(saveRect.x, saveRect.y);
    await sleep(400);
    const stored = await driver.readStorage();
    check('theme', '保存后 chrome.storage.local 写入 theme=dark', !!(stored && stored.theme === 'dark'), stored);
    s = await driver.evalJs('window.__dsvState()');
    check('theme', '保存后按已保存的 dark 应用（themePref/stackTheme 一致）',
      !!s && s.themePref === 'dark' && s.stackTheme === 'dark', s);

    // 重开面板回填一致
    await driver.mouseClick(micRect.x, micRect.y, 'right');
    await sleep(300);
    s = await driver.evalJs('window.__dsvState()');
    check('theme', '重开面板后 #in-theme 回填 dark', !!s && s.panelValues.theme === 'dark', s);

    const pageEx = (driver.conn('page') && driver.conn('page').exceptions) || [];
    check('theme', '页面/内容脚本全程无未捕获异常', pageEx.length === 0, pageEx);
  } catch (e) {
    console.error('主题场景驱动出错：', e);
    results.push({ mode: 'theme', name: '测试驱动异常：' + String(e && e.message || e).slice(0, 120), ok: false });
  } finally {
    driver.kill();
    await sleep(300);
    try { fs.rmSync(buildDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch (e) { /* ignore */ }
  }
}

/* ------------------------ 更新检查场景（options 页 + 内容页横幅） ------------------------ */
const UPDATE_STATE_KEY = 'dsv_update_v1';

async function readSwUpdateState(driver) {
  return driver.evalJs(`chrome.storage.local.get('${UPDATE_STATE_KEY}').then(r => r.${UPDATE_STATE_KEY})`, 'sw');
}

async function runUpdateMode() {
  console.log('\n================ 场景：更新检查 ================');
  const buildDir = buildTestExtension();
  const driver = new EdgeDriver(buildDir);
  try {
    await driver.launch();
    const sw = await driver.findOurSw();
    if (!sw) throw new Error(swMissingMsg());
    await driver.attach('sw', sw);
    await driver.send('sw', 'Runtime.enable');

    const man = await driver.evalJs('chrome.runtime.getManifest()', 'sw');
    check('update', 'manifest 权限含 storage / offscreen / alarms',
      ['storage', 'offscreen', 'alarms'].every((p) => man.permissions.includes(p)), man.permissions);
    check('update', 'manifest host_permissions 含 https://api.github.com/*',
      man.host_permissions.includes('https://api.github.com/*'), man.host_permissions);

    await driver.evalJs(`chrome.storage.local.set(${JSON.stringify({
      [DSV_KEY]: {
        appId: 'optionapp', apiKey: 'optionkey', apiSecret: 'optionsecret',
        language: 'zh_cn', eos: 3000, autoSend: false,
        endpoint: `ws://127.0.0.1:${httpPort}/v2/iat`,
        updateApiBase: `http://127.0.0.1:${httpPort}`,
        updateCheck: false,
      },
    })})`, 'sw');

    await driver.evalJs('chrome.tabs.create({ url: chrome.runtime.getURL("options.html") })', 'sw');
    const optTarget = await driver.findTarget((x) => x.type === 'page' && x.url.includes('options.html'), 10000);
    if (!optTarget) throw new Error('找不到 options 页目标');
    await driver.attach('page', optTarget);
    await driver.send('page', 'Runtime.enable');
    await sleep(300);

    const initial = await driver.evalJs(`(() => ({
      hasTheme: !!document.getElementById('in-theme'),
      checked: document.getElementById('in-update-check').checked,
      bannerHidden: document.getElementById('update-banner').hidden,
    }))()`);
    check('update', '设置页含主题选择 #in-theme，更新检查默认关闭、横幅隐藏',
      !!initial && initial.hasTheme && initial.checked === false && initial.bannerHidden === true, initial);

    // 开启每日更新检查并保存（背景 storage 监听 false→true 会触发 force 检查）
    await driver.evalJs(`document.getElementById('in-update-check').checked = true`);
    await driver.evalJs(`document.getElementById('btn-save').scrollIntoView({ block: 'center' })`);
    const saveRect = await driver.evalJs('(() => { const r = document.getElementById("btn-save").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()');
    await driver.mouseClick(saveRect.x, saveRect.y);

    // 等待背景完成检查并写入状态
    let up = null;
    for (let i = 0; i < 60; i++) {
      up = await readSwUpdateState(driver);
      if (up && up.available) break;
      await sleep(150);
    }
    check('update', '检查成功后 state  available=true，含 version/sha/message/lastAttemptAt/lastSeenSha',
      !!up && up.available === true && up.version === ghMock.version && up.sha === ghMock.sha &&
      !!up.message && !!up.lastAttemptAt && up.lastSeenSha === ghMock.sha, up);

    const optBanner = await driver.evalJs(`(() => ({
      hidden: document.getElementById('update-banner').hidden,
      title: document.getElementById('update-title').textContent,
      body: document.getElementById('update-body').textContent,
      href: document.getElementById('update-go').href,
    }))()`);
    check('update', 'options 横幅可见：标题含版本、正文含提交摘要、去更新链接指向仓库',
      !!optBanner && optBanner.hidden === false && optBanner.title.includes(ghMock.version) &&
      optBanner.body.includes(ghMock.message) && /github\.com\/gideonwj\/deepseek-voice-input/.test(optBanner.href), optBanner);

    // 内容页 shadow 横幅经 storage.onChanged 同步显示
    await fetch(`http://127.0.0.1:${driver.dbgPort}/json/new?${encodeURIComponent(`http://127.0.0.1:${httpPort}/ext-test.html?mode=update`)}`, { method: 'PUT' }).catch(() => {});
    const ctTarget = await driver.findTarget((x) => x.type === 'page' && x.url.includes('ext-test.html'), 10000);
    await driver.attach('content', ctTarget);
    await driver.send('content', 'Runtime.enable');
    let cState = null;
    for (let i = 0; i < 60; i++) {
      cState = await driver.evalJs('window.__dsvState ? window.__dsvState() : null', 'content');
      if (cState && cState.inlineMicExists) break;
      await sleep(150);
    }
    cState = await driver.evalJs('window.__dsvState()', 'content');
    check('update', '内容页 shadow 横幅同步显示（updateBannerHidden=false，标题/正文到位）',
      !!cState && cState.updateBannerHidden === false && cState.updateTitle.includes(ghMock.version) &&
      cState.updateBody.includes(ghMock.message), cState);

    // 24h 节流：force=false 不再新增 mock 命中；force:true 重新请求
    const hitsBefore = { ...ghMock.hits };
    await driver.evalJs(`chrome.runtime.sendMessage({ type: 'dsv:checkUpdate', force: false })`, 'page');
    await sleep(500);
    const afterThrottle = { ...ghMock.hits };
    check('update', '节流：force=false 未新增 GitHub 请求命中',
      afterThrottle.commits === hitsBefore.commits && afterThrottle.manifest === hitsBefore.manifest,
      { before: hitsBefore, after: afterThrottle });
    await driver.evalJs(`chrome.runtime.sendMessage({ type: 'dsv:checkUpdate', force: true })`, 'page');
    await sleep(600);
    const afterForce = { ...ghMock.hits };
    check('update', 'force:true 重新请求 GitHub（commits/manifest 命中增加）',
      afterForce.commits > hitsBefore.commits && afterForce.manifest > hitsBefore.manifest,
      { before: hitsBefore, after: afterForce });

    // 本次忽略：available=false、ignoredSha=sha、options 横幅隐藏
    await driver.evalJs(`document.getElementById('update-ignore').click()`);
    await sleep(300);
    up = await readSwUpdateState(driver);
    check('update', '点「本次忽略」后 available=false 且 ignoredSha=当前 sha',
      !!up && up.available === false && up.ignoredSha === ghMock.sha, up);
    const hiddenAfterIgnore = await driver.evalJs('document.getElementById("update-banner").hidden');
    check('update', '忽略后 options 横幅隐藏', hiddenAfterIgnore === true, hiddenAfterIgnore);

    // 同 sha 再次 force 检查仍不提示
    await driver.evalJs(`chrome.runtime.sendMessage({ type: 'dsv:checkUpdate', force: true })`, 'sw');
    await sleep(600);
    up = await readSwUpdateState(driver);
    check('update', '同 sha 重新检查后仍不提示（ignoredSha 生效）', !!up && up.available === false && up.ignoredSha === ghMock.sha, up);

    // 远端出现新提交（新 sha + 2.1.2）→ 横幅重新出现
    ghMock.sha = 'fedcba9876543210abcdef';
    ghMock.version = '2.1.2';
    await driver.evalJs(`chrome.runtime.sendMessage({ type: 'dsv:checkUpdate', force: true })`, 'page');
    await sleep(600);
    up = await readSwUpdateState(driver);
    check('update', '新 sha/新版本后重新 available=true', !!up && up.available === true && up.version === '2.1.2' && up.sha === ghMock.sha, up);
    const bannerAgain = await driver.evalJs('document.getElementById("update-banner").hidden');
    check('update', '新版本后 options 横幅重新显示', bannerAgain === false, bannerAgain);

    // 不再提示：关闭每日检查，横幅隐藏，闹钟清除
    await driver.evalJs(`document.getElementById('update-disable').click()`);
    await sleep(300);
    const disabledCfg = await driver.readStorage();
    check('update', '点「不再提示」后 config.updateCheck=false 且横幅隐藏',
      !!disabledCfg && disabledCfg.updateCheck === false &&
      (await driver.evalJs('document.getElementById("update-banner").hidden') === true), disabledCfg);
    const alarmDisabled = await driver.evalJs(`chrome.alarms.get('dsv-update-check')`);
    check('update', '关闭更新检查后闹钟已清除', !alarmDisabled, alarmDisabled);

    // 重新勾选并保存 → 恢复检查并显示横幅
    await driver.evalJs(`document.getElementById('in-update-check').checked = true`);
    await driver.evalJs(`document.getElementById('btn-save').scrollIntoView({ block: 'center' })`);
    const saveRect2 = await driver.evalJs('(() => { const r = document.getElementById("btn-save").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()');
    await driver.mouseClick(saveRect2.x, saveRect2.y);
    await sleep(800);
    up = await readSwUpdateState(driver);
    check('update', '重新开启检查后恢复 available=true', !!up && up.available === true, up);

    // 闹钟存在且周期 1440 分钟
    const alarm = await driver.evalJs(`chrome.alarms.get('dsv-update-check')`);
    check('update', '启用时闹钟 dsv-update-check 存在且 periodInMinutes=1440',
      !!alarm && alarm.periodInMinutes === 1440, alarm && { name: alarm.name, period: alarm.periodInMinutes });

    // mock 500：检查静默，不抛未捕获异常，原 available 安全保留
    ghMock.status = 500;
    await driver.evalJs(`chrome.runtime.sendMessage({ type: 'dsv:checkUpdate', force: true })`, 'page');
    await sleep(600);
    ghMock.status = 200;
    up = await readSwUpdateState(driver);
    const pageEx = (driver.conn('page') && driver.conn('page').exceptions) || [];
    const swEx = (driver.conn('sw') && driver.conn('sw').exceptions) || [];
    check('update', 'mock 500 时检查静默：页面/后台无未捕获异常，状态保留安全',
      pageEx.length === 0 && swEx.length === 0 && !!up, { pageEx, swEx, up });
  } catch (e) {
    console.error('更新检查场景驱动出错：', e);
    results.push({ mode: 'update', name: '测试驱动异常：' + String(e && e.message || e).slice(0, 120), ok: false });
  } finally {
    driver.kill();
    await sleep(300);
    try { fs.rmSync(buildDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch (e) { /* ignore */ }
  }
}

const ONLY = (process.env.DSV_ONLY || 'all').split(',');
if (ONLY.includes('all') || ONLY.includes('page')) {
  for (const mode of ['ok', 'silent', 'error', 'robust', 'autosendok', 'autosendfail', 'lifecycle', 'slowhs']) {
    await runPageMode(mode);
  }
}
if (ONLY.includes('all') || ONLY.includes('options')) await runOptionsMode();
if (ONLY.includes('all') || ONLY.includes('theme')) await runThemeMode();
if (ONLY.includes('all') || ONLY.includes('update')) await runUpdateMode();

/* ------------------------ 跨场景 mock 断言 ------------------------ */
console.log('\n---- mock 讯飞服务连接摘要 ----');
for (const s of mock.all) {
  console.log(JSON.stringify({ seq: s.seq, appId: s.appId, frames: s.frames, audioBytes: s.audioBytes, errors: s.errors, url: { auth: s.url.hasAuthorization, date: s.url.date, host: s.url.host } }));
}
const okConn = mock.byApp.testapp;
check('ok', '握手 URL 带 authorization（base64 内含 hmac-sha256 与 api_key）/ RFC1123 GMT date / host=iat-api.xfyun.cn',
  !!okConn && okConn.url.hasAuthorization && /algorithm="hmac-sha256"/.test(okConn.url.authDecoded || '') && /api_key="testkey"/.test(okConn.url.authDecoded || '') && /GMT$/.test(okConn.url.date || '') && okConn.url.host === 'iat-api.xfyun.cn',
  okConn && okConn.url);
check('ok', '首帧带 common.app_id=testapp + business(iat/zh_cn/mandarin/dwa=wpgs) + 格式 audio/L16;rate=16000/raw/status=0/1280B',
  !!okConn && okConn.firstFrame && okConn.firstFrame.business && okConn.firstFrame.business.dwa === 'wpgs' &&
  Object.keys(okConn.firstFrame.business).every((k) => ALLOWED_BUSINESS_KEYS.includes(k)) &&
  !okConn.errors.some((e) => /首帧|business|格式|app_id/.test(e)),
  okConn && okConn.firstFrame);
{
  const testConns = mock.all.filter((s) => s.appId === 'testapp');
  const st = (testConns[0] && testConns[0].statuses) || [];
  check('ok', '完整识别轮帧序列为 0 → 1… → 2（只有一个 0 开头、一个 2 结尾）',
    st.length >= 8 && st[0] === 0 && st[st.length - 1] === 2 && st.filter((x) => x === 0).length === 1 && st.filter((x) => x === 2).length === 1,
    st.slice(0, 30).join(','));
  const midBytes = (testConns[0] && testConns[0].bytesList || []).slice(1, -1);
  check('ok', '中间帧每帧 1280 字节（40ms PCM）、PCM 总字节数为偶数且 > 0.5 秒音频（麦克风采集链路贯通）',
    !!testConns[0] && midBytes.length > 5 && midBytes.every((b) => b === 1280) && testConns[0].audioBytes % 2 === 0 && testConns[0].audioBytes > 16000,
    testConns[0] && { midCount: midBytes.length, uniq: [...new Set(midBytes)], audioBytes: testConns[0].audioBytes });
  check('ok', '服务端校验无错误且回发了最终结果', !!testConns[0] && testConns[0].errors.length === 0 && testConns[0].finalSent, testConns[0] && testConns[0].errors);
  const st2 = (testConns[1] && testConns[1].statuses) || [];
  check('ok', '取消那一轮发起了新的流式会话，在收尾前被客户端中止（没有 status=2）',
    testConns.length >= 2 && st2[0] === 0 && st2.length >= 2 && !st2.includes(2) && testConns[1].errors.length === 0,
    { conns: testConns.length, st2: st2.slice(0, 20).join(','), err: testConns[1] && testConns[1].errors });
}
const optConn = mock.byApp.optionapp;
check('options', '测试连接到达 mock 讯飞服务（offscreen WebSocket 链路贯通，business 同样带 dwa=wpgs）',
  !!optConn && optConn.frames >= 1 && optConn.errors.length === 0 &&
  optConn.firstFrame && optConn.firstFrame.business && optConn.firstFrame.business.dwa === 'wpgs' &&
  Object.keys(optConn.firstFrame.business).every((k) => ALLOWED_BUSINESS_KEYS.includes(k)),
  optConn && { frames: optConn.frames, errors: optConn.errors, business: optConn.firstFrame && optConn.firstFrame.business });

const failed = results.filter((r) => !r.ok);
console.log(`\n结果：${results.length - failed.length}/${results.length} 项通过` + (failed.length ? '；失败项：\n  ' + failed.map((f) => '[' + f.mode + '] ' + f.name).join('\n  ') : ''));

try { wss.close(); } catch (e) { /* ignore */ }
await new Promise((r) => server.close(r));
process.exit(failed.length ? 1 : 0);
