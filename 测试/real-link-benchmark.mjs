// 真实讯飞链路延时基准（只测链路与 UI 端到端，不打印、不落盘密钥）
// 用法：
//   $env:XFY_APPID=...; $env:XFY_APIKEY=...; $env:XFY_APISECRET=...
//   node 测试/real-link-benchmark.mjs --n 10 --backends ext,user --wav D:\Temp\real.wav --json-out 性能基准/real-link.json
// 说明：
// - 使用离线 WAV（例如系统 TTS 输出到文件，不经扬声器播放）作为无头 Edge 的假麦克风输入；
// - 扩展：临时复制当前 extension/，将 content script 匹配到本地 bench 页，通过 chrome.storage 注入真实凭据；
// - 油猴：bench-page.html 在页面脚本执行前注入 window.__DSV_BENCH_REAL_CFG；
// - 真实凭据只存在内存和临时浏览器 profile 中，会话结束后删除临时目录；日志和 JSON 不含凭据。
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';
import { findBrowserPath, killBrowser, extraBrowserArgs, spawnOpts } from './browser-utils.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(here, '..');
const benchPagePath = path.join(here, 'bench-page.html');
const DSV_KEY = 'dsv_config_v1';
const BASE_TEXT = '原有文字';
const ENDPOINT = 'wss://iat-api.xfyun.cn/v2/iat';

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
const N = Number(args.n || 10);
const BACKENDS = String(args.backends || 'ext,user').split(',').map((s) => s.trim()).filter(Boolean);
const ENV_LABEL = args['env-label'] || (process.platform === 'win32' ? 'Windows-local' : process.platform === 'linux' ? 'Linux-vm' : process.platform);
const WAV = path.resolve(args.wav || process.env.DSV_REAL_WAV || 'D:\\Temp\\dsv_real_test.wav');
const JSON_OUT = args['json-out'] || '';
const REPO_DIR = path.resolve(args.repo || repoRoot);
const TIMEOUT = Number(args.timeout || 15000);

const APPID = process.env.XFY_APPID;
const APIKEY = process.env.XFY_APIKEY;
const APISECRET = process.env.XFY_APISECRET;
if (!APPID || !APIKEY || !APISECRET) { console.error('缺少 XFY_APPID / XFY_APIKEY / XFY_APISECRET 环境变量'); process.exit(2); }
if (!fs.existsSync(WAV)) { console.error('找不到测试音频 WAV: ' + WAV); process.exit(2); }
if (!['ext', 'user'].includes(BACKENDS[0])) { console.error('--backends 仅支持 ext,user'); process.exit(2); }
const browserPath = findBrowserPath();
if (!browserPath) { console.error('找不到浏览器可执行文件'); process.exit(2); }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cfg = {
  appId: APPID, apiKey: APIKEY, apiSecret: APISECRET,
  language: 'zh_cn', eos: 3000, autoSend: false,
  endpoint: ENDPOINT, theme: 'auto', updateCheck: false, updateApiBase: '',
};

/* ------------------------- 本地静态页（无 mock 讯飞） ------------------------- */
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://localhost');
  if (u.pathname === '/bench.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(fs.readFileSync(benchPagePath));
    return;
  }
  if (u.pathname === '/deepseek-voice.user.js') {
    res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(fs.readFileSync(path.join(REPO_DIR, 'deepseek-voice.user.js')));
    return;
  }
  if (u.pathname === '/favicon.ico') { res.writeHead(204); res.end(); return; }
  res.writeHead(404); res.end('not found');
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const HTTP_PORT = server.address().port;
const PAGE_BASE = `http://127.0.0.1:${HTTP_PORT}`;

function freePort() {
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
  const buildDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsv-real-ext-'));
  copyDir(path.join(REPO_DIR, 'extension'), buildDir);
  const corePath = path.join(buildDir, 'shared', 'core.js');
  if (fs.existsSync(corePath)) {
    let coreSrc = fs.readFileSync(corePath, 'utf8');
    coreSrc = coreSrc.replace('updateCheck: true,', 'updateCheck: false,');
    fs.writeFileSync(corePath, coreSrc);
  }
  const manifestPath = path.join(buildDir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  manifest.content_scripts[0].matches = [`http://127.0.0.1:${HTTP_PORT}/*`];
  manifest.host_permissions = manifest.host_permissions.concat([`http://127.0.0.1:${HTTP_PORT}/*`]);
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  return buildDir;
}

class Session {
  constructor({ backend, extDir, profileDir, realCfg }) {
    this.backend = backend;
    this.extDir = extDir;
    this.profileDir = profileDir;
    this.realCfg = realCfg;
    this.conns = new Map();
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
      '--use-file-for-fake-audio-capture=' + WAV,
      '--autoplay-policy=no-user-gesture-required',
      `--remote-debugging-port=${this.dbgPort}`,
      `--user-data-dir=${this.profileDir}`,
      ...extraBrowserArgs(),
      'about:blank',
    ];
    if (this.backend === 'ext') args.push(`--load-extension=${this.extDir}`, `--disable-extensions-except=${this.extDir}`);
    else args.push('--disable-extensions');
    this.proc = spawn(browserPath, args, spawnOpts());
    let target = null;
    for (let i = 0; i < 120 && !target; i++) {
      try {
        const list = await fetch(`http://127.0.0.1:${this.dbgPort}/json/list`).then((r) => r.json());
        target = list.find((x) => x.type === 'page' && x.webSocketDebuggerUrl);
      } catch (e) { /* retry */ }
      if (!target) await sleep(50);
    }
    if (!target) throw new Error('无法发现浏览器 page target');
    await this.attach('page', target);
    await this.send('page', 'Runtime.enable');
    await this.send('page', 'Page.enable');
    return this;
  }
  async attach(key, target) {
    const cdp = new WebSocket(target.webSocketDebuggerUrl);
    const pending = new Map();
    const entry = { cdp, pending, msgId: 0 };
    await new Promise((resolve, reject) => { cdp.onopen = resolve; cdp.onerror = () => reject(new Error('CDP ws error')); });
    cdp.onmessage = (ev) => {
      let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    };
    this.conns.set(key, entry);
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
    if (r.result && r.result.exceptionDetails) throw new Error('页面脚本异常: ' + JSON.stringify(r.result.exceptionDetails.exception || r.result.exceptionDetails.text || r.result));
    return r.result && r.result.result ? r.result.result.value : undefined;
  }
  async addInitScript(source) {
    return this.send('page', 'Page.addScriptToEvaluateOnNewDocument', { source });
  }
  async ensureSw() {
    if (this.swReady) return;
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
              ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: 'chrome.runtime && chrome.runtime.getManifest && chrome.runtime.getManifest().name', returnByValue: true } }));
            });
            ws.close();
            if (name === 'DeepSeek 语音输入') { await this.attach('sw', t); await this.send('sw', 'Runtime.enable'); this.swReady = true; return; }
          } catch (e) { /* skip */ }
        }
      } catch (e) { /* retry */ }
      await sleep(80);
    }
    throw new Error('未发现扩展 service worker');
  }
  async seedStorage(c) { await this.ensureSw(); await this.evalJs(`chrome.storage.local.set({ ${JSON.stringify(DSV_KEY)}: ${JSON.stringify(c)} })`, 'sw'); }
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
    try { last = await sess.evalJs(expr); if (pred(last)) return { ok: true, value: last }; } catch (e) { /* retry */ }
    await sleep(interval);
  }
  return { ok: false, value: last };
}
async function waitReady(sess) {
  const res = await waitEval(sess, '(async () => { try { return await window.__benchState(); } catch (e) { return null; } })()',
    (s) => !!s && s.inlineMicExists === true, 12000, 20);
  if (!res.ok) throw new Error('等待测试页就绪超时');
  await sleep(80);
}
function readLastEvent(sess, name) {
  return sess.evalJs(`(() => { const a = window.__bench.events[${JSON.stringify(name)}]; return a.length ? a[a.length - 1] : 0; })()`);
}
async function waitLastEvent(sess, name, timeoutMs = 2500) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const v = await readLastEvent(sess, name);
    if (v) return v;
    await sleep(5);
  }
  throw new Error('等待页面事件超时: ' + name);
}

async function runInteractionOnce(sess, index) {
  await sess.evalJs('window.__benchReset()');
  await sleep(50);
  await sess.pressAltM();
  const altmT = await waitLastEvent(sess, 'altm', 2500);
  const first = await waitEval(
    sess,
    `(() => window.__bench.events.input.find((e) => e.t >= ${altmT} && typeof e.v === 'string' && e.v.length > ${BASE_TEXT.length} && e.v !== ${JSON.stringify(BASE_TEXT)}) || null)()`,
    (v) => !!v,
    TIMEOUT,
    10
  );
  if (!first.ok) {
    const snapshot = await sess.evalJs('({input: window.__bench.events.input.slice(-10), state: null})').catch(() => null);
    throw new Error(`第 ${index + 1} 次未收到真实讯飞首段文本；最近事件=` + JSON.stringify(snapshot));
  }
  const firstEv = first.value;
  await sleep(900);
  const rect = await sess.evalJs('window.__benchRect("cap-done")');
  if (!rect) throw new Error('找不到完成按钮坐标');
  await sess.evalJs('window.__benchArm("idle")');
  await sess.mouseClick(rect.x, rect.y, 'left');
  const doneClickT = await waitLastEvent(sess, 'click', 2500);
  const idle = await sess.evalJs('window.__benchGetWait()');
  if (!idle || !idle.ok) throw new Error('等待录音回到空闲超时');
  const inputEvents = await sess.evalJs('window.__bench.events.input');
  const afterDone = inputEvents.filter((e) => e.t >= doneClickT && typeof e.v === 'string');
  const finalEv = afterDone.length ? afterDone[afterDone.length - 1] : null;
  const state = await sess.evalJs('window.__benchState()');
  const finalText = finalEv ? finalEv.v : (state && state.inputValue) || '';
  if (!finalText || finalText === BASE_TEXT) throw new Error('未获得真实转写文本');
  return {
    key_to_first_text_ms: firstEv.t - altmT,
    finish_to_last_text_ms: finalEv ? finalEv.t - doneClickT : null,
    finish_idle_ms: idle.at - doneClickT,
    first_text: firstEv.v.slice(BASE_TEXT.length),
    final_text: finalText.slice(BASE_TEXT.length),
    first_text_len: firstEv.v.length - BASE_TEXT.length,
    final_text_len: finalText.length - BASE_TEXT.length,
  };
}

function pct(sorted, p) {
  if (!sorted.length) return null;
  const idx = Math.max(0, Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}
function stats(samples) {
  const arr = samples.filter((v) => typeof v === 'number' && Number.isFinite(v)).sort((a, b) => a - b);
  if (!arr.length) return { n: 0, p50: null, p95: null, min: null, max: null, mean: null };
  return {
    n: arr.length,
    p50: Number(pct(arr, 50).toFixed(1)),
    p95: Number(pct(arr, 95).toFixed(1)),
    min: Number(arr[0].toFixed(1)),
    max: Number(arr[arr.length - 1].toFixed(1)),
    mean: Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(1)),
  };
}

function gitHead(dir) {
  try {
    const r = spawnSync('git', ['-C', dir, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' });
    return r.status === 0 ? r.stdout.trim() : null;
  } catch (e) { return null; }
}

const results = {
  schema: 'dsv-real-link-benchmark-v1',
  date: new Date().toISOString(),
  envLabel: ENV_LABEL,
  repoCommit: gitHead(REPO_DIR),
  platform: process.platform,
  browserPath,
  endpoint: ENDPOINT,
  chain: 'real-xfyun',
  audio: 'offline TTS WAV via --use-file-for-fake-audio-capture (not played through speakers)',
  note: '真实讯飞密钥链路；凭据仅存在于内存与临时浏览器 profile，结束后删除；JSON/日志不含凭据。',
  sampleConfig: { warmup: 1, interact: N },
  backends: {},
};

for (const backend of BACKENDS) {
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), `dsv-real-profile-${backend}-`));
  let extDir = null;
  let sess = null;
  console.log(`[real-bench] backend=${backend} repo=${REPO_DIR} commit=${results.repoCommit || '?'} n=${N}`);
  try {
    if (backend === 'ext') extDir = buildTestExtension();
    sess = new Session({ backend, extDir, profileDir, realCfg: cfg });
    await sess.launch();
    if (backend === 'user') {
      await sess.addInitScript(`window.__DSV_BENCH_REAL_CFG = ${JSON.stringify(cfg)};`);
    }
    await sess.navigate(`${PAGE_BASE}/bench.html?backend=${backend}&mode=ok`);
    if (backend === 'ext') {
      await sess.ensureSw();
      await sess.seedStorage(cfg);
      await sess.navigate(`${PAGE_BASE}/bench.html?backend=${backend}&mode=ok`);
    }
    await waitReady(sess);
    const warmup = await runInteractionOnce(sess, -1);
    const records = [];
    for (let i = 0; i < N; i++) {
      records.push(await runInteractionOnce(sess, i));
      console.log(`[real-bench] ${backend} ${i + 1}/${N}: key→首字=${records[i].key_to_first_text_ms}ms 完成→末字=${records[i].finish_to_last_text_ms}ms 空闲=${records[i].finish_idle_ms}ms 文本=${JSON.stringify(records[i].final_text)}`);
    }
    const summary = {
      key_to_first_text: stats(records.map((x) => x.key_to_first_text_ms)),
      finish_to_last_text: stats(records.map((x) => x.finish_to_last_text_ms)),
      finish_idle: stats(records.map((x) => x.finish_idle_ms)),
      non_empty_final_texts: records.filter((x) => x.final_text_len > 0).length,
    };
    results.backends[backend] = { summary, warmup, records };
    console.log(`[real-bench] ${backend} summary: ` + JSON.stringify(summary));
  } catch (e) {
    results.backends[backend] = { error: String((e && e.message) || e) };
    console.error(`[real-bench] ${backend} 失败: ` + String((e && e.stack) || e));
    process.exitCode = 1;
  } finally {
    if (sess) sess.kill();
    await sleep(600);
    try { fs.rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (e) { /* ignore */ }
    if (extDir) { try { fs.rmSync(extDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (e) { /* ignore */ } }
  }
}

server.close();
if (JSON_OUT) {
  const outPath = path.isAbsolute(JSON_OUT) ? JSON_OUT : path.join(repoRoot, JSON_OUT);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(results, null, 2), 'utf8');
  console.log('[real-bench] saved ' + outPath);
}
process.exit(process.exitCode || 0);
