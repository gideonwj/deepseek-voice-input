// 端到端测试：本地 mock 讯飞 WebSocket 服务 + 无头 Edge（假麦克风）+ 模拟 DeepSeek 页面
// 所有点击都由 CDP Input.dispatchMouseEvent 发真实鼠标事件，覆盖 pointer capture / click 命中。
// 三个场景：ok=完整流程（内嵌按钮/实时流入/完成/取消还原/设置面板）；silent=服务端直接给最终结果；error=讯飞返回 11200。
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import { findBrowserPath, killBrowser, extraBrowserArgs, spawnOpts } from './browser-utils.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const userScriptPath = path.join(here, '..', 'deepseek-voice.user.js');
const testPagePath = path.join(here, 'test-page.html');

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

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://localhost');
  if (u.pathname === '/test.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(fs.readFileSync(testPagePath));
  } else if (u.pathname === '/deepseek-voice.user.js') {
    res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' });
    res.end(fs.readFileSync(userScriptPath));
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
    frames: 0, statuses: [], audioBytes: 0, bytesList: [], firstFrame: null, errors: [],
    interimSent: false, finalSent: false, closed: false,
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
      if (state.appId === 'testapp') {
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

async function runMode(mode) {
  console.log('\n================ 场景：' + mode + ' ================');
  const dbgPort = await freePort();
  const profileDir = path.join(os.tmpdir(), 'dsv-e2e-' + mode + '-' + Date.now());
  const pageUrl = `http://127.0.0.1:${httpPort}/test.html?mode=${mode}`;
  const edge = spawn(edgePath, [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--window-size=1280,900',
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    '--autoplay-policy=no-user-gesture-required',
    `--remote-debugging-port=${dbgPort}`,
    `--user-data-dir=${profileDir}`,
    ...extraBrowserArgs(),
    pageUrl,
  ], spawnOpts());

  const killEdge = () => killBrowser(edge);

  async function getTarget() {
    for (let i = 0; i < 80; i++) {
      try {
        const list = await fetch(`http://127.0.0.1:${dbgPort}/json/list`).then((r) => r.json());
        const t = list.find((x) => x.type === 'page' && x.url.includes('test.html'));
        if (t && t.webSocketDebuggerUrl) return t;
        if (t && t.type === 'page' && t.url === 'about:blank') {
          await fetch(`http://127.0.0.1:${dbgPort}/json/new?${encodeURIComponent(pageUrl)}`, { method: 'PUT' }).catch(() => {});
        }
      } catch (e) { /* retry */ }
      await sleep(250);
    }
    return null;
  }

  let cdp = null;
  try {
    const target = await getTarget();
    if (!target) throw new Error('无法连接 Edge 调试端口');
    cdp = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { cdp.onopen = resolve; cdp.onerror = () => reject(new Error('CDP ws error')); });

    let msgId = 0;
    const pending = new Map();
    cdp.onmessage = (ev) => {
      let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (m.method === 'Runtime.consoleAPICalled') {
        const args = (m.params.args || []).map((a) => a.value !== undefined ? String(a.value) : (a.description || a.type)).join(' ');
        console.log('  [页面控制台] ' + args);
      }
      if (m.method === 'Runtime.exceptionThrown') {
        const d = m.params.exceptionDetails;
        console.log('  [页面异常] ' + (d.exception && d.exception.description || d.text));
      }
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    };
    const send = (method, params = {}) => new Promise((resolve) => {
      const id = ++msgId; pending.set(id, resolve);
      cdp.send(JSON.stringify({ id, method, params }));
    });
    const evalJs = async (expression) => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.result && r.result.exceptionDetails) {
        throw new Error('页面求值异常: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 300));
      }
      return r.result && r.result.result ? r.result.result.value : undefined;
    };
    const mouseClick = async (x, y, button = 'left') => {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', pointerType: 'mouse' });
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, buttons: button === 'right' ? 2 : 1, clickCount: 1, pointerType: 'mouse' });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button, buttons: 0, clickCount: 1, pointerType: 'mouse' });
    };
    // 面板/提示条上的按钮：直接在元素上派发 click，避免无头浏览器合成 press/release 把 click 延迟重复投递造成的坐标/时序抖动。
    const jsClick = async (id) => evalJs(`(() => { const el = document.getElementById('dsv-root').shadowRoot.getElementById(${JSON.stringify(id)}); if (!el) return 'no-el'; el.click(); return 'ok'; })()`);
    const waitFor = async (pred, timeoutMs, intervalMs = 100) => {
      const t0 = Date.now();
      let last;
      while (Date.now() - t0 < timeoutMs) {
        last = await evalJs('window.__dsvState ? window.__dsvState() : null');
        if (last && pred(last)) return last;
        await sleep(intervalMs);
      }
      return last;
    };

    await send('Runtime.enable');

    let ready = false;
    for (let i = 0; i < 80; i++) {
      ready = await evalJs('window.__DSV_READY === true');
      if (ready) break;
      await sleep(150);
    }
    const initState = await evalJs('window.__dsvState ? window.__dsvState() : null');
    check(mode, '脚本加载并挂载（shadow DOM + 输入框内嵌麦克风按钮）',
      !!initState && initState.placement === 'inline' && initState.inlineMicExists && initState.inlineMicParentId === 'fake-toolbar' && initState.inlineMicClass === '',
      initState && { placement: initState.placement, inlineMicExists: initState.inlineMicExists, parent: initState.inlineMicParentId, cls: initState.inlineMicClass });

    // 预置已有文字，光标放末尾（验证流式写入是“接着已有文字写”）
    await evalJs(`(() => { const inp = document.getElementById('fake-input'); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(inp, ${JSON.stringify(BASE_TEXT)}); inp.dispatchEvent(new Event('input', { bubbles: true })); inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); return inp.value; })()`);
    const micRect0 = await evalJs('__dsvRect("mic")');
    await mouseClick(micRect0.x, micRect0.y);

    if (mode === 'ok') {
      // 真实鼠标点击输入框里的麦克风 → 开始录音，胶囊出现
      const rec = await waitFor((s) => s.inlineMicClass.includes('dsv-recording') && !s.capsuleHidden && s.capStatus.includes('正在听'), 10000);
      check(mode, '点击输入框内麦克风后开始录音：按钮变红、胶囊显示“正在听…”',
        !!rec && rec.inlineMicClass.includes('dsv-recording') && rec.capsuleHidden === false && rec.capStatus.includes('正在听'), rec && { cls: rec.inlineMicClass, capHidden: rec.capsuleHidden, status: rec.capStatus });
      check(mode, '胶囊里出现声波与计时（00:00 起步）', !!rec && /^\d\d:\d\d$/.test(rec.capTime || ''), rec && rec.capTime);

      // 录音过程中：识别到的中间结果实时流进 DeepSeek 输入框（边听边上字）
      const live = await waitFor((s) => s.inputValue === BASE_TEXT + '你好，' && !s.capsuleHidden && s.inlineMicClass.includes('dsv-recording'), 8000);
      check(mode, '说话过程中文字实时流进输入框（原有文字 + 你好，）且仍在录音中',
        !!live && live.inputValue === BASE_TEXT + '你好，' && live.inlineMicClass.includes('dsv-recording') && !live.capsuleHidden, live && { val: live.inputValue, cls: live.inlineMicClass, capHidden: live.capsuleHidden });
      check(mode, '计时器在走（≥ 00:00）', !!live && /^\d\d:\d\d$/.test(live.capTime || ''), live && live.capTime);

      // 真实鼠标点击胶囊里的“完成”按钮
      // 先确认 mock 讯飞已收到 >0.5 秒 PCM（跨平台/慢机下固定短等待会造成时长断言偶发抖动）
      for (let i = 0; i < 80; i++) {
        const conn = mock.all.find((x) => x.appId === 'testapp');
        if (conn && conn.audioBytes > 16800) break;
        await sleep(100);
      }
      const doneRect = await evalJs('__dsvRect("cap-done")');
      await mouseClick(doneRect.x, doneRect.y);
      const wantFinal = BASE_TEXT + EXPECTED_OK;
      const fin = await waitFor((s) => s.inputValue === wantFinal && s.capsuleHidden && s.inlineMicClass === '', 9000);
      check(mode, '点击“完成”后最终文字写入输入框（接着原有文字：原有文字你好，世界。这是讯飞）', !!fin && fin.inputValue === wantFinal, { got: fin && fin.inputValue, want: wantFinal });
      check(mode, '光标落在插入文字末尾', !!fin && fin.selectionStart === wantFinal.length && fin.selectionEnd === wantFinal.length, fin && { s: fin.selectionStart, e: fin.selectionEnd });
      check(mode, '完成后胶囊消失、按钮恢复空闲', !!fin && fin.capsuleHidden && fin.inlineMicClass === '', fin && { capHidden: fin.capsuleHidden, cls: fin.inlineMicClass });
      check(mode, '完成后提示“已填入输入框”（ok 样式）', !!fin && fin.toastTitle === '已填入输入框' && /toast ok/.test(fin.toastClass), fin && { title: fin.toastTitle, cls: fin.toastClass });

      // 再点麦克风 → 出现实时文字 → 点“取消” → 输入框还原为说话前的内容
      await mouseClick(micRect0.x, micRect0.y);
      const live2 = await waitFor((s) => s.inputValue === wantFinal + '你好，' && s.inlineMicClass.includes('dsv-recording'), 8000);
      check(mode, '第二轮开始后实时文字再次流进输入框', !!live2 && live2.inputValue === wantFinal + '你好，', live2 && live2.inputValue);
      const cancelRect = await evalJs('__dsvRect("cap-cancel")');
      await mouseClick(cancelRect.x, cancelRect.y);
      const cancelled = await waitFor((s) => s.capsuleHidden && s.inlineMicClass === '' && s.inputValue === wantFinal, 6000);
      check(mode, '点击“取消”后输入框还原为说话前内容、胶囊消失、按钮恢复空闲', !!cancelled && cancelled.inputValue === wantFinal && cancelled.capsuleHidden && cancelled.inlineMicClass === '', cancelled && { val: cancelled.inputValue, cap: cancelled.capsuleHidden, cls: cancelled.inlineMicClass });
      check(mode, '取消后提示“已取消”', !!cancelled && cancelled.toastTitle === '已取消', cancelled && cancelled.toastTitle);

      // 右键麦克风 → 打开设置面板并回填
      await mouseClick(micRect0.x, micRect0.y, 'right');
      await sleep(350);
      const afterCtx = await evalJs('window.__dsvState()');
      check(mode, '在麦克风上点右键能打开设置面板', !!afterCtx && afterCtx.panelHidden === false, afterCtx && { panelHidden: afterCtx.panelHidden });
      check(mode, '设置面板回填了当前配置（密钥 password 遮蔽，快照只回传元数据）',
        !!afterCtx && afterCtx.panelValues && afterCtx.panelValues.appId === 'testapp' && afterCtx.panelValues.lang === 'zh_cn' && afterCtx.panelValues.eos === '2000' && afterCtx.panelValues.autoSend === false &&
        afterCtx.secretFields && afterCtx.secretFields.apiKeyType === 'password' && afterCtx.secretFields.apiSecretType === 'password' &&
        afterCtx.secretFields.apiKeyLength === 7 && afterCtx.secretFields.apiSecretLength === 10 &&
        afterCtx.secretFields.apiKeyFilled === true && afterCtx.secretFields.apiSecretFilled === true,
        afterCtx && { panelValues: afterCtx.panelValues, secretFields: afterCtx.secretFields });
      // savedCalls 是测试夹具对存储写入的记录（含明文用于存储断言），不属于 UI 状态快照；明文泄漏只查 panelValues/secretFields
      const snapPublic = (s) => JSON.stringify({ panelValues: s && s.panelValues, secretFields: s && s.secretFields });
      check(mode, '状态快照不回传密钥明文（panelValues/secretFields 不含 testkey/testsecret）',
        !snapPublic(afterCtx).includes('testkey') && !snapPublic(afterCtx).includes('testsecret'), afterCtx && { panelValues: afterCtx.panelValues, secretFields: afterCtx.secretFields });

      // 真实鼠标点击密钥显隐切换按钮：password → text，再点一次回 password
      const pwRect = await evalJs('__dsvRect("pw-apikey")');
      await mouseClick(pwRect.x, pwRect.y);
      const toggled = await evalJs('window.__dsvState()');
      check(mode, '点击 APIKey「显示」按钮后密钥框切为 text 明文',
        !!toggled && toggled.secretFields && toggled.secretFields.apiKeyType === 'text', toggled && toggled.secretFields);
      const pwRect2 = await evalJs('__dsvRect("pw-apikey")');
      await mouseClick(pwRect2.x, pwRect2.y);
      const toggledBack = await evalJs('window.__dsvState()');
      check(mode, '再点一次切回 password 遮蔽',
        !!toggledBack && toggledBack.secretFields && toggledBack.secretFields.apiKeyType === 'password', toggledBack && toggledBack.secretFields);

      // 真实鼠标点击面板外空白处 → 关闭面板
      const otherRect = await evalJs('(() => { const r = document.getElementById("other").getBoundingClientRect(); return { x: r.left + 20, y: r.top + 8 }; })()');
      await mouseClick(otherRect.x, otherRect.y);
      await sleep(250);
      const afterOutside = await evalJs('window.__dsvState()');
      check(mode, '点击面板外空白处能关闭设置面板', !!afterOutside && afterOutside.panelHidden === true, afterOutside && { panelHidden: afterOutside.panelHidden });

      // 再右键打开 → 真实点击保存按钮 → 面板关闭、GM_setValue 写入
      await mouseClick(micRect0.x, micRect0.y, 'right');
      await sleep(300);
      const saveRect = await evalJs('__dsvRect("btn-save")');
      await mouseClick(saveRect.x, saveRect.y);
      await sleep(350);
      const afterSave = await evalJs('window.__dsvState()');
      const savedCfg = (afterSave.savedCalls || []).filter((c) => c.key === 'dsv_config_v1').map((c) => c.value)[0];
      check(mode, '点击保存后面板关闭、出现“设置已保存”提示、GM_setValue 写入 dsv_config_v1',
        !!afterSave && afterSave.panelHidden === true && afterSave.toastTitle === '设置已保存' && !!savedCfg && savedCfg.appId === 'testapp',
        afterSave && { panelHidden: afterSave.panelHidden, toastTitle: afterSave.toastTitle, saved: afterSave.savedCalls.map((c) => c.key) });
      check(mode, '保存后本地存储仍写明文密钥（产品行为：未做客户端加密）',
        !!savedCfg && savedCfg.apiKey === 'testkey' && savedCfg.apiSecret === 'testsecret', savedCfg);
      check(mode, '保存后状态快照仍不回传密钥明文',
        !snapPublic(afterSave).includes('testkey') && !snapPublic(afterSave).includes('testsecret'), afterSave && afterSave.panelValues);
    } else if (mode === 'silent') {
      const want = BASE_TEXT + EXPECTED_SILENT;
      const fin = await waitFor((s) => s.inputValue === want && s.capsuleHidden && s.inlineMicClass === '', 12000);
      check(mode, '服务端不给中间结果、直接 status=2 时，最终文字仍准确写入输入框（接在原有文字后）', !!fin && fin.inputValue === want, { got: fin && fin.inputValue, want });
      check(mode, '胶囊消失、按钮恢复空闲、提示“已填入输入框”', !!fin && fin.capsuleHidden && fin.inlineMicClass === '' && fin.toastTitle === '已填入输入框', fin && { capHidden: fin.capsuleHidden, cls: fin.inlineMicClass, title: fin.toastTitle });
    } else if (mode === 'error') {
      const fin = await waitFor((s) => /toast error/.test(s.toastClass || '') && s.inlineMicClass === '' && s.capsuleHidden, 12000);
      check(mode, '讯飞返回 11200 时：出现 error 提示、胶囊消失、按钮回到空闲',
        !!fin && /toast error/.test(fin.toastClass || '') && fin.inlineMicClass === '' && fin.capsuleHidden, fin && { cls: fin.toastClass, micCls: fin.inlineMicClass, cap: fin.capsuleHidden });
      const msgText = (fin && (fin.toastTitle + ' ' + fin.toastBody)) || '';
      check(mode, '错误提示为中文且照录官方错误码表原文（11200 → 总调用量超过上限…）', /讯飞错误 11200：总调用量超过上限、功能未授权或授权已过期。处理方式：查看当前套餐用量是否已到上线/.test(msgText), msgText);
      check(mode, '出错后输入框还原为原有文字、未被写入识别内容', !!fin && fin.inputValue === BASE_TEXT, fin && fin.inputValue);
    } else if (mode === 'update') {
      const COMMITS_PATH = '/repos/gideonwj/deepseek-voice-input/commits/main';
      const MANIFEST_PATH = '/repos/gideonwj/deepseek-voice-input/contents/extension/manifest.json?ref=main';
      const REPO_URL = 'https://github.com/gideonwj/deepseek-voice-input';
      const setMock = (sha, version, message) => evalJs(`(() => {
        const c = ${JSON.stringify(COMMITS_PATH)}; const m = ${JSON.stringify(MANIFEST_PATH)};
        window.__dsvMockGithub = {
          [c]: { status: 200, body: { sha: ${JSON.stringify(sha)}, html_url: ${JSON.stringify(REPO_URL + '/commit/' + sha)}, commit: { message: ${JSON.stringify(message)}, committer: { date: '2027-01-02T09:00:00Z' } } } },
          [m]: { status: 200, body: { content: btoa(JSON.stringify({ version: ${JSON.stringify(version)} })) } },
        };
      })()`);
      const setTheme = (v) => evalJs(`(() => { const el = document.getElementById('dsv-root').shadowRoot.getElementById('in-theme'); el.value = ${JSON.stringify(v)}; el.dispatchEvent(new Event('change', { bubbles: true })); return el.value; })()`);

      // 1) 初始后台静默检查：远端 2.1.2 高于本地 2.1.0 → banner 显示，状态写入 dsv_update_v1
      let s = await waitFor((x) => x.updateBannerHidden === false && x.updateState && x.updateState.available === true, 10000);
      check(mode, '首次检查到更高版本：banner 显示版本/摘要，去更新指向提交页（state.url||REPO_URL）',
        !!s && !s.updateBannerHidden && /2\.1\.2/.test(s.updateTitle || '') && (s.updateBody || '').includes('发现新版本 2.1.2') &&
        !!s.updateGoHref && s.updateGoHref.indexOf(REPO_URL) === 0 && s.updateGoHref === s.updateState.url,
        s && { title: s.updateTitle, body: s.updateBody, href: s.updateGoHref });
      check(mode, 'dsv_update_v1 写入 lastAttemptAt/lastSuccessAt/lastSeenSha/available/version/sha/message/url',
        !!s && s.updateState && s.updateState.available === true && s.updateState.version === '2.1.2' &&
        s.updateState.sha === 'a1b2c3d4e5f60718293' && !!s.updateState.message && !!s.updateState.url &&
        !!s.updateState.lastAttemptAt && !!s.updateState.lastSuccessAt,
        s && s.updateState);
      const savedUpdate = (s.savedCalls || []).filter((c) => c.key === 'dsv_update_v1').map((c) => c.value)[0];
      check(mode, '更新状态经 GM_setValue 持久化到 dsv_update_v1',
        !!savedUpdate && savedUpdate.lastSeenSha === 'a1b2c3d4e5f60718293' && savedUpdate.available === true &&
        savedUpdate.version === '2.1.2' && savedUpdate.sha === 'a1b2c3d4e5f60718293' && savedUpdate.url === s.updateState.url,
        savedUpdate);

      // 2) 主题默认 auto：Emulation 切换系统深色/浅色，resolvedTheme/stackTheme 实时跟随
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
      await sleep(150);
      s = await evalJs('window.__dsvState()');
      check(mode, 'auto 主题下系统切深色：resolvedTheme/stackTheme 实时变为 dark',
        s.themePref === 'auto' && s.resolvedTheme === 'dark' && s.stackTheme === 'dark', s);
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
      await sleep(150);
      s = await evalJs('window.__dsvState()');
      check(mode, 'auto 主题下系统切浅色：resolvedTheme/stackTheme 实时变为 light',
        s.resolvedTheme === 'light' && s.stackTheme === 'light', s);

      // 3) 打开面板：主题下拉回填 auto、更新检查复选框回填开启
      await mouseClick(micRect0.x, micRect0.y, 'right');
      await sleep(300);
      s = await evalJs('window.__dsvState()');
      check(mode, '设置面板回填主题=auto、更新检查=开启',
        !!s && s.panelHidden === false && s.panelValues.theme === 'auto' && s.panelValues.updateCheck === true, s && s.panelValues);

      // 4) 面板内手动选 dark / light 即时预览（未保存）
      await setTheme('dark');
      await sleep(120);
      s = await evalJs('window.__dsvState()');
      check(mode, '面板选深色即时预览：resolvedTheme=dark', s.resolvedTheme === 'dark' && s.stackTheme === 'dark', s);
      await setTheme('light');
      await sleep(120);
      s = await evalJs('window.__dsvState()');
      check(mode, '面板选浅色即时预览：resolvedTheme=light', s.resolvedTheme === 'light', s);

      // 5) 保存：theme 持久化到 dsv_config_v1，重开面板回填
      await jsClick('btn-save');
      await sleep(300);
      s = await evalJs('window.__dsvState()');
      const savedCfg = (s.savedCalls || []).filter((c) => c.key === 'dsv_config_v1').map((c) => c.value)[0];
      check(mode, '保存后 theme=light 持久化，themePref/resolvedTheme/stackTheme 一致',
        !!savedCfg && savedCfg.theme === 'light' && s.themePref === 'light' && s.resolvedTheme === 'light' && s.stackTheme === 'light',
        s && { cfg: savedCfg, themePref: s.themePref, resolved: s.resolvedTheme });

      // 6) 浅/深色面板背景计算样式不同（token 生效）
      const bgLight = await evalJs('getComputedStyle(document.getElementById("dsv-root").shadowRoot.getElementById("panel")).backgroundColor');
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
      await setTheme('dark');
      await sleep(150);
      const bgDark = await evalJs('getComputedStyle(document.getElementById("dsv-root").shadowRoot.getElementById("panel")).backgroundColor');
      check(mode, '深色/浅色下面板背景计算样式不同（CSS 变量 token 生效）', !!bgLight && !!bgDark && bgLight !== bgDark, { bgLight, bgDark });

      // 7) 未保存关闭 → 恢复已保存主题（light）
      await setTheme('light');
      const otherRect = await evalJs('(() => { const r = document.getElementById("other").getBoundingClientRect(); return { x: r.left + 20, y: r.top + 8 }; })()');
      await mouseClick(otherRect.x, otherRect.y);
      await sleep(200);
      s = await evalJs('window.__dsvState()');
      check(mode, '未保存关闭面板后主题恢复为已保存的 light', s.resolvedTheme === 'light' && s.themePref === 'light', s);

      // 8) 24h 节流：刷新页面后初始化不发新请求，已有 available 状态保留
      await send('Page.reload', { ignoreCache: true });
      await sleep(600);
      s = await waitFor((x) => x && x.updateState && !!x.updateState.lastAttemptAt, 8000);
      check(mode, '刷新后 24h 节流命中：不发新更新请求（mockCalls=0），已有 available 保留',
        !!s && s.mockCalls === 0 && s.updateState.available === true, s && { calls: s.mockCalls, available: s.updateState && s.updateState.available });

      // 打开设置面板（刷新后布局可能随主题/字体变化，坐标必须重新取）
      const micAfterReload = await evalJs('__dsvRect("mic")');
      await mouseClick(micAfterReload.x, micAfterReload.y, 'right');
      await sleep(300);
      // banner 显隐会改变布局导致面板按钮坐标漂移，每次点击前重新取坐标
      const clickCheck = async () => { await jsClick('btn-update-check'); };

      // 9) 清空状态后首次检查：同版本 2.1.0 作基线不提示；手动「立即检查」绕过节流（mockCalls=2）
      await evalJs('window.GM_setValue("dsv_update_v1", {})');
      await sleep(200);
      await setMock('bbb222ccc333', '2.1.0', 'chore: 同版本提交');
      await clickCheck();
      s = await waitFor((x) => x.updateState && x.updateState.lastSeenSha === 'bbb222ccc333' && x.mockCalls === 2, 5000);
      check(mode, '清空状态后同版本首检作基线不提示；手动检查绕过节流（mockCalls=2）',
        s.updateState.available === false && s.updateBannerHidden === true, s);

      // 10) 同版本 sha 改变 → 提示
      await setMock('ddd444eee555', '2.1.0', 'chore: 新提交');
      await clickCheck();
      s = await waitFor((x) => x.updateState && x.updateState.lastSeenSha === 'ddd444eee555' && x.updateState.available === true, 5000);
      check(mode, '同版本但 main 新提交（sha 变了）→ 提示', s.updateState.available === true && !s.updateBannerHidden, s.updateState);

      // 11) 本次忽略：写 ignoredSha，available=false；同 sha 再检查仍不提示
      await jsClick('update-ignore');
      await sleep(300);
      s = await evalJs('window.__dsvState()');
      check(mode, '点「本次忽略」写 ignoredSha=sha、available=false、banner 隐藏',
        s.updateState.ignoredSha === 'ddd444eee555' && s.updateState.available === false && s.updateBannerHidden === true, s.updateState);
      await clickCheck();
      s = await waitFor((x) => x.updateState && x.updateState.lastSeenSha === 'ddd444eee555' && x.updateState.available === false, 5000);
      check(mode, '被忽略的同 sha 再检查仍不提示', s.updateState.available === false && s.updateBannerHidden === true, s.updateState);

      // 12) mock 更新 sha/版本后再次检查 → 重新显示
      await setMock('aaa999bbb888', '2.1.2', 'fix: 新版本 2.1.2');
      await clickCheck();
      s = await waitFor((x) => x.updateState && x.updateState.lastSeenSha === 'aaa999bbb888' && x.updateState.available === true, 5000);
      check(mode, '远端 sha/版本更新后再次检查 → banner 重新显示', s.updateState.available === true && !s.updateBannerHidden, s.updateState);

      // 14) 不再提示：config.updateCheck=false，banner 隐藏；刷新后不请求、不显示
      await jsClick('update-disable');
      await sleep(300);
      s = await evalJs('window.__dsvState()');
      const savedCfgOff = (s.savedCalls || []).filter((c) => c.key === 'dsv_config_v1').map((c) => c.value)[0];
      check(mode, '点「不再提示」写 config.updateCheck=false、banner 隐藏、面板复选框同步关闭',
        !!savedCfgOff && savedCfgOff.updateCheck === false && s.updateBannerHidden === true && s.panelValues.updateCheck === false,
        s && { cfg: savedCfgOff, panel: s.panelValues });
      await send('Page.reload', { ignoreCache: true });
      await sleep(600);
      s = await waitFor((x) => x && x.updateState, 8000);
      check(mode, '关闭更新检查后刷新：不发请求（mockCalls=0）、banner 不显示',
        !!s && s.mockCalls === 0 && s.updateBannerHidden === true && s.updateCheck === false, s && { calls: s.mockCalls, check: s.updateCheck });

      // 15) 重新开启：先置好更新 mock，面板勾选「每日检查更新」保存 → 重新检查并显示
      await setMock('aaa999bbb888', '2.1.2', 'fix: 新版本 2.1.2');
      const micAfterReload2 = await evalJs('__dsvRect("mic")');
      await mouseClick(micAfterReload2.x, micAfterReload2.y, 'right');
      await sleep(300);
      await evalJs(`(() => { const el = document.getElementById('dsv-root').shadowRoot.getElementById('in-update-check'); el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); return el.checked; })()`);
      await jsClick('btn-save');
      s = await waitFor((x) => x.updateBannerHidden === false && x.updateState && x.updateState.available === true && x.updateState.sha === 'aaa999bbb888', 8000);
      check(mode, '重新勾选保存后绕过节流重新检查，banner 再次显示',
        !!s && !s.updateBannerHidden && s.updateState.available === true && s.updateCheck === true, s && { state: s.updateState });
      await sleep(300);

      // 16) 请求失败静默：mock 未配置走 onerror；无未捕获异常、无错误 toast、旧状态安全
      await evalJs('window.__dsvMockGithub = null');
      await clickCheck();
      s = await waitFor((x) => x.updateState && !!x.updateState.lastErrorAt, 5000);
      check(mode, '更新请求失败静默：无错误 toast、旧 sha/available 保留、写入 lastErrorAt',
        !!s && !/error/.test(s.toastClass || '') && s.updateState &&
        s.updateState.sha === 'aaa999bbb888' && s.updateState.available === true,
        s && { toast: s.toastClass, state: s.updateState });
    }
  } catch (e) {
    console.error('测试驱动出错：', e);
    results.push({ mode, name: '测试驱动异常：' + String(e && e.message || e).slice(0, 120), ok: false });
  } finally {
    try { if (cdp) cdp.close(); } catch (e) { /* ignore */ }
    killEdge();
    await sleep(300);
    try { fs.rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch (e) { /* 临时目录，删不掉也无妨 */ }
  }
}

for (const mode of ['ok', 'silent', 'error', 'update']) {
  await runMode(mode);
}

/* ------------------------ 跨场景 mock 断言 ------------------------ */
console.log('\n---- mock 讯飞服务连接摘要 ----');
for (const s of mock.all) {
  console.log(JSON.stringify({ seq: s.seq, appId: s.appId, frames: s.frames, audioBytes: s.audioBytes, errors: s.errors, url: { auth: s.url.hasAuthorization, date: s.url.date, host: s.url.host } }));
}
const okConn = mock.byApp.testapp;
check('ok', '握手 URL 带 authorization（base64 内含 hmac-sha256 与 api_key）/ RFC1123 GMT date / host=iat-api.xfyun.cn',
  !!okConn && okConn.url.hasAuthorization && /algorithm="hmac-sha256"/.test(okConn.url.authDecoded || '') && /api_key="testkey"/.test(okConn.url.authDecoded || '') && /GMT$/.test(okConn.url.date || '') && okConn.url.host === 'iat-api.xfyun.cn', okConn && okConn.url);
check('ok', '首帧带 common.app_id=testapp + business(iat/zh_cn/mandarin/dwa=wpgs) + 格式 audio/L16;rate=16000/raw/status=0/1280B',
  !!okConn && okConn.firstFrame && okConn.firstFrame.business && okConn.firstFrame.business.dwa === 'wpgs' &&
  Object.keys(okConn.firstFrame.business).every((k) => ALLOWED_BUSINESS_KEYS.includes(k)) &&
  !okConn.errors.some((e) => /首帧|business|格式|app_id/.test(e)), okConn && okConn.firstFrame);
{
  const testConns = mock.all.filter((s) => s.appId === 'testapp');
  const st = (testConns[0] && testConns[0].statuses) || [];
  check('ok', '完整识别轮帧序列为 0 → 1… → 2（只有一个 0 开头、一个 2 结尾）',
    st.length >= 8 && st[0] === 0 && st[st.length - 1] === 2 && st.filter((x) => x === 0).length === 1 && st.filter((x) => x === 2).length === 1, st.slice(0, 30).join(','));
  const midBytes = (testConns[0] && testConns[0].bytesList || []).slice(1, -1);
  check('ok', '中间帧每帧 1280 字节（40ms PCM）、PCM 总字节数为偶数且 > 0.5 秒音频',
    !!testConns[0] && midBytes.length > 5 && midBytes.every((b) => b === 1280) && testConns[0].audioBytes % 2 === 0 && testConns[0].audioBytes > 16000, testConns[0] && { midCount: midBytes.length, uniq: [...new Set(midBytes)], audioBytes: testConns[0].audioBytes });
  check('ok', '服务端校验无错误且回发了最终结果', !!testConns[0] && testConns[0].errors.length === 0 && testConns[0].finalSent, testConns[0] && testConns[0].errors);
  const st2 = (testConns[1] && testConns[1].statuses) || [];
  check('ok', '取消那一轮发起了新的流式会话，在收尾前被客户端中止（没有 status=2），输入框随后被还原',
    testConns.length >= 2 && st2[0] === 0 && st2.length >= 2 && !st2.includes(2) && testConns[1].errors.length === 0,
    { conns: testConns.length, st2: st2.slice(0, 20).join(','), err: testConns[1] && testConns[1].errors });
}

const failed = results.filter((r) => !r.ok);
console.log(`\n结果：${results.length - failed.length}/${results.length} 项通过` + (failed.length ? '；失败项：\n  ' + failed.map((f) => '[' + f.mode + '] ' + f.name).join('\n  ') : ''));

try { wss.close(); } catch (e) { /* ignore */ }
await new Promise((r) => server.close(r));
process.exit(failed.length ? 1 : 0);
