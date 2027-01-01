// 响应式设备矩阵 E2E：无头 Chromium/Edge + CDP 设备覆盖，逐档位验证手机 / 平板 / 折叠屏 / 桌面
// 形态分类、内嵌麦克风挂载与视口内定位、点击后 toast 锚定；另做折叠跃迁记忆与软键盘两项动态检查。
// 不依赖 mock 讯飞 WS：不点真实录音，未配置密钥时点麦克风应出现「还没填写讯飞密钥」提示 toast。
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';

const here = path.dirname(fileURLToPath(import.meta.url));
const extSrcDir = path.join(here, '..', 'extension');
const mobilePagePath = path.join(here, 'ext-test-mobile.html');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
function record(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  >>> ' + detail : ''}`);
}

/* ------------------------ 跨平台浏览器发现 ------------------------ */
function findBrowserPath() {
  if (process.env.DSV_BROWSER && fs.existsSync(process.env.DSV_BROWSER)) return process.env.DSV_BROWSER;
  if (process.platform === 'win32') {
    return ['C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe']
      .find((p) => fs.existsSync(p)) || null;
  }
  for (const name of ['chromium', 'chromium-browser', 'google-chrome', 'google-chrome-stable']) {
    const probe = spawnSync('which', [name], { stdio: ['ignore', 'pipe', 'ignore'] });
    if (probe.status === 0) return probe.stdout.toString().trim();
  }
  return null;
}

/* ------------------------ 本地静态服务 ------------------------ */
const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(fs.readFileSync(mobilePagePath));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const httpPort = server.address().port;
const pageUrl = `http://127.0.0.1:${httpPort}/ext-test-mobile.html`;
console.log('静态服务已启动：' + pageUrl);

/* ------------------------ 临时扩展构建 ------------------------ */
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
  const buildDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsv-responsive-build-'));
  copyDir(extSrcDir, buildDir);
  const manifestPath = path.join(buildDir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  manifest.content_scripts[0].matches = [`http://127.0.0.1:${httpPort}/*`];
  manifest.host_permissions = (manifest.host_permissions || []).concat([`http://127.0.0.1:${httpPort}/*`]);
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  return buildDir;
}

/* ------------------------ CDP 驱动 ------------------------ */
class Driver {
  constructor(buildDir) {
    this.buildDir = buildDir;
    this.browser = null;
    this.conn = null;
    this.msgId = 0;
  }

  async launch() {
    const dbgPort = await new Promise((resolve) => {
      const s = http.createServer();
      s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
    });
    this.dbgPort = dbgPort;
    this.profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsv-responsive-profile-'));
    const browserPath = findBrowserPath();
    if (!browserPath) {
      throw new Error('找不到可用浏览器：请安装 Edge/Chromium，或设置环境变量 DSV_BROWSER 指向浏览器可执行文件');
    }
    const args = [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--no-first-run',
      '--no-default-browser-check',
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--autoplay-policy=no-user-gesture-required',
      `--load-extension=${this.buildDir}`,
      `--disable-extensions-except=${this.buildDir}`,
      `--remote-debugging-port=${dbgPort}`,
      `--user-data-dir=${this.profileDir}`,
      'about:blank',
    ];
    this.browser = spawn(browserPath, args, { stdio: 'ignore' });

    // 30 秒内必须能连上 CDP
    const t0 = Date.now();
    let list = [];
    while (Date.now() - t0 < 30000) {
      try {
        list = await fetch(`http://127.0.0.1:${dbgPort}/json/list`).then((r) => r.json());
        if (Array.isArray(list) && list.length) break;
      } catch (e) { /* 重试 */ }
      await sleep(250);
    }
    if (!Array.isArray(list) || !list.length) {
      throw new Error('CDP 30 秒内未响应：浏览器可能未启动或远程调试端口不可用');
    }
    const target = list.find((x) => x.type === 'page');
    if (!target) throw new Error('找不到页面目标');
    await this.attach(target);
    await this.send('Runtime.enable');
  }

  async attach(target) {
    const cdp = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { cdp.onopen = resolve; cdp.onerror = () => reject(new Error('CDP ws error')); });
    const pending = new Map();
    cdp.onmessage = (ev) => {
      let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    };
    this.conn = { cdp, pending };
  }

  send(method, params = {}) {
    const c = this.conn;
    return new Promise((resolve) => {
      const id = ++this.msgId;
      c.pending.set(id, resolve);
      c.cdp.send(JSON.stringify({ id, method, params }));
    });
  }

  async evalJs(expression) {
    const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.result && r.result.exceptionDetails) {
      throw new Error('页面求值异常: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 300));
    }
    return r.result && r.result.result ? r.result.result.value : undefined;
  }

  async navigate(url) {
    await this.send('Page.enable');
    await this.send('Page.navigate', { url });
  }

  async state() {
    return this.evalJs('window.__dsvState ? window.__dsvState() : null');
  }

  async waitState(pred, timeoutMs = 8000, intervalMs = 120) {
    const t0 = Date.now();
    let last = null;
    while (Date.now() - t0 < timeoutMs) {
      last = await this.state();
      if (last && pred(last)) return last;
      await sleep(intervalMs);
    }
    return last;
  }

  async rectOf(id) {
    const r = await this.evalJs(`window.__dsvTest && window.__dsvTest.rect(${JSON.stringify(id)})`);
    if (!r) return null;
    return { left: r.left, top: r.top, width: r.w, height: r.h, right: r.left + r.w, bottom: r.top + r.h };
  }

  async inputRect() {
    return this.evalJs(`(() => { const e = document.getElementById('fake-input'); if (!e) return null; const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height, right: r.right, bottom: r.bottom }; })()`);
  }

  async applyOverride(p) {
    await this.send('Emulation.setTouchEmulationEnabled', { enabled: p.touch, configuration: 'mobile' });
    await this.send('Emulation.setDeviceMetricsOverride', {
      width: p.w, height: p.h, deviceScaleFactor: p.touch ? 2 : 1, mobile: p.touch,
    });
  }

  async clearOverride() {
    try { await this.send('Emulation.clearDeviceMetricsOverride'); } catch (e) { /* ignore */ }
    try { await this.send('Emulation.setTouchEmulationEnabled', { enabled: false }); } catch (e) { /* ignore */ }
  }

  async tap(x, y) {
    await this.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await sleep(80);
    await this.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }

  async click(x, y, button = 'left') {
    await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', pointerType: 'mouse' });
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, buttons: button === 'right' ? 2 : 1, clickCount: 1, pointerType: 'mouse' });
    await sleep(60);
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button, buttons: 0, clickCount: 1, pointerType: 'mouse' });
  }

  async clickBlank() {
    await this.click(16, 16);
  }

  kill() {
    try { this.conn && this.conn.cdp.close(); } catch (e) { /* ignore */ }
  }
}

/* ------------------------ 设备矩阵 ------------------------ */
const PROFILES = [
  { name: 'phone-portrait', w: 390, h: 844, touch: true, layout: 'compact', form: 'phone' },
  { name: 'phone-landscape', w: 844, h: 390, touch: true, layout: 'medium', form: 'phone' },
  { name: 'phone-small', w: 320, h: 568, touch: true, layout: 'compact', form: 'phone' },
  { name: 'fold-folded', w: 344, h: 882, touch: true, layout: 'compact', form: 'phone' },
  { name: 'fold-unfolded', w: 884, h: 1104, touch: true, layout: 'medium', form: 'tablet' },
  { name: 'fold-half', w: 884, h: 550, touch: true, layout: 'medium', form: 'phone' },
  { name: 'tablet-portrait', w: 768, h: 1024, touch: true, layout: 'medium', form: 'tablet' },
  { name: 'tablet-landscape', w: 1180, h: 820, touch: true, layout: 'expanded', form: 'tablet' },
  { name: 'desktop', w: 1280, h: 900, touch: false, layout: 'expanded', form: 'desktop' },
];

function rectInViewport(rect, w, h) {
  return !!rect && rect.left >= 0 && rect.top >= 0 && rect.right <= w + 1 && rect.bottom <= h + 1;
}

async function runProfile(driver, p) {
  await driver.applyOverride(p);
  await driver.navigate(pageUrl);
  const ready = await driver.waitState((s) => !!s, 8000);
  if (!ready) {
    record(`${p.name} 内容脚本就绪`, false, '8 秒内未读到 hookState（字段缺失或脚本未注入）');
    return;
  }
  const state = await driver.state();

  // ① 形态分类
  const formOk = state.layout === p.layout && state.formFactor === p.form && state.touch === p.touch;
  record(`${p.name} 形态分类`, formOk,
    `expect ${p.layout}/${p.form}/touch=${p.touch}；got ${state.layout}/${state.formFactor}/touch=${state.touch}`);

  // ② 内嵌麦克风挂载到 #fake-toolbar 且落在视口内
  const micRect = state.inlineMicRect || await driver.rectOf('mic');
  const mounted = state.placement === 'inline' && state.inlineMicParentId === 'fake-toolbar';
  record(`${p.name} 内嵌挂载`, mounted && !!micRect,
    `placement=${state.placement} parent=${state.inlineMicParentId} micRect=${JSON.stringify(micRect)}`);
  record(`${p.name} 麦克风在视口内`, mounted && rectInViewport(micRect, p.w, p.h),
    `viewport ${p.w}x${p.h}`);

  // ③ 触屏档位热区 ≥40×40
  if (p.touch) {
    const hotOk = !!micRect && micRect.width >= 40 && micRect.height >= 40;
    record(`${p.name} 触屏热区 ≥40×40`, hotOk, `size=${micRect && micRect.width}x${micRect && micRect.height}`);
  }

  // ④ 点击 / 触摸麦克风 → 未配置密钥应出现提示 toast
  if (!micRect) { record(`${p.name} toast 锚定`, false, '无麦克风矩形，无法点击'); return; }
  const cx = micRect.left + micRect.width / 2;
  const cy = micRect.top + micRect.height / 2;
  if (p.touch) await driver.tap(cx, cy); else await driver.click(cx, cy);
  const toast = await driver.waitState((s) => s.toastHidden === false, 6000);
  if (!toast) {
    record(`${p.name} 点击后出现提示 toast`, false, '6 秒内 toastHidden 不为 false');
    return;
  }
  const toastRect = await driver.rectOf('toast');
  record(`${p.name} toast 在视口内`, rectInViewport(toastRect, p.w, p.h), JSON.stringify(toastRect));
  const inputRect = await driver.inputRect();
  const noOverlap = !!toastRect && !!inputRect && toastRect.bottom <= inputRect.top + 2;
  record(`${p.name} toast 不压输入框`, noOverlap,
    `toast.bottom=${toastRect && toastRect.bottom} input.top=${inputRect && inputRect.top}`);
  await driver.clickBlank();
  await sleep(200);
}

/* ------------------------ ⑤ 折叠跃迁动态测试 ------------------------ */
async function runFoldTransition(driver) {
  await driver.applyOverride({ w: 344, h: 882, touch: true });
  await driver.navigate(pageUrl);
  await driver.waitState((s) => !!s, 8000);

  // 展开：不刷新页面，覆盖到 884×1104，应记住 foldableSeen 并判为 medium/foldable
  await driver.applyOverride({ w: 884, h: 1104, touch: true });
  await sleep(500);
  const opened = await driver.waitState((s) => s.formFactor === 'foldable' && s.layout === 'medium', 6000);
  const openedOk = !!opened && opened.formFactor === 'foldable' && opened.layout === 'medium';
  record('折叠跃迁→展开 medium/foldable', openedOk,
    `got ${opened && opened.layout}/${opened && opened.formFactor} foldableSeen=${opened && opened.foldableSeen}`);
  if (opened) {
    const stillMounted = opened.placement === 'inline' && opened.inlineMicParentId === 'fake-toolbar';
    record('展开后内嵌按钮仍挂载', stillMounted, `parent=${opened.inlineMicParentId}`);
  }

  // 折回 344×882：layout 回 compact，foldableSeen 记忆保留 → foldable
  await driver.applyOverride({ w: 344, h: 882, touch: true });
  await sleep(500);
  const folded = await driver.waitState((s) => s.layout === 'compact' && s.formFactor === 'foldable', 6000);
  const foldedOk = !!folded && folded.layout === 'compact' && folded.formFactor === 'foldable';
  record('折回 compact/foldable（记忆保留）', foldedOk,
    `got ${folded && folded.layout}/${folded && folded.formFactor} foldableSeen=${folded && folded.foldableSeen}`);
}

/* ------------------------ ⑥ 软键盘模拟 ------------------------ */
async function runKeyboard(driver) {
  await driver.applyOverride({ w: 390, h: 844, touch: true });
  await driver.navigate(pageUrl);
  await driver.waitState((s) => !!s, 8000);

  await driver.applyOverride({ w: 390, h: 420, touch: true });
  await sleep(500);
  const probe = await driver.evalJs('window.__layoutProbe && window.__layoutProbe()');
  const state = await driver.state();
  const vpH = state.viewport ? state.viewport.height : (probe && probe.vv ? probe.vv.h : probe.innerH);
  // 头less Chromium 的 visualViewport 在 setDeviceMetricsOverride 下不一定缩小；实测为准
  record('软键盘可视区高度 ≈420', Math.abs(vpH - 420) <= 4,
    `state.viewport=${JSON.stringify(state.viewport)} probe=${JSON.stringify(probe)}`);

  const micRect = state.inlineMicRect || await driver.rectOf('mic');
  if (micRect) {
    await driver.tap(micRect.left + micRect.width / 2, micRect.top + micRect.height / 2);
    const toast = await driver.waitState((s) => s.toastHidden === false, 6000);
    const toastRect = toast ? await driver.rectOf('toast') : null;
    const bound = 420 + 2;
    record('键盘弹出后 toast 仍在可视区', !!toastRect && toastRect.bottom <= bound,
      `toast.bottom=${toastRect && toastRect.bottom} bound=${bound} probe=${JSON.stringify(probe && probe.vv)}`);
  } else {
    record('键盘弹出后 toast 仍在可视区', false, '未读到麦克风矩形');
  }
}

/* ------------------------ 主流程 ------------------------ */
const buildDir = buildTestExtension();
const driver = new Driver(buildDir);
let fatal = null;
try {
  await driver.launch();
  for (const p of PROFILES) await runProfile(driver, p);
  await runFoldTransition(driver);
  await runKeyboard(driver);
} catch (e) {
  fatal = e;
  console.error('响应式驱动出错：', e);
} finally {
  await driver.clearOverride();
  driver.kill();
  await sleep(300);
  try { fs.rmSync(buildDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch (e) { /* ignore */ }
}

const failed = results.filter((r) => !r.ok);
console.log(`\nRESPONSIVE PASS ${results.length - failed.length}/${results.length}` +
  (failed.length ? `；失败项：\n  ${failed.map((f) => f.name).join('\n  ')}` : ''));

try { await new Promise((r) => server.close(r)); } catch (e) { /* ignore */ }
process.exit(fatal || failed.length ? 1 : 0);
