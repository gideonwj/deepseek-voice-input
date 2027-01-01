  /* =====================================================================
   * 界面：仿豆包语音输入 —— 麦克风按钮在 DeepSeek 输入框右侧工具栏内
   * 录音时文字实时流进输入框；输入框上方悬浮一条紧凑胶囊（声波/计时/取消/完成）
   * Shadow DOM 隔离样式，不受 DeepSeek 页面 CSS 影响
   * ===================================================================== */
  const CSS = `
    :host { all: initial; }
    *, *::before, *::after { box-sizing: border-box; }
    button, input, select { font-family: inherit; }
    .stack { position: fixed; left: 50%; bottom: 180px; transform: translateX(-50%); display: flex; flex-direction: column; align-items: center; gap: 10px; width: max-content; max-width: 92vw; pointer-events: none; font-family: system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", "PingFang SC", sans-serif; font-size: 13px; line-height: 1.45; color: #e5e7eb; }
    .stack > * { pointer-events: auto; }

    /* ---------- 录音胶囊（仿豆包输入法底部语音条） ---------- */
    .capsule { display: flex; align-items: center; gap: 12px; height: 52px; padding: 0 10px 0 16px; border-radius: 999px; background: rgba(28, 29, 32, .96); border: 1px solid rgba(255, 255, 255, .09); box-shadow: 0 16px 48px rgba(0, 0, 0, .55), 0 2px 8px rgba(0, 0, 0, .35); color: #e5e7eb; backdrop-filter: blur(20px); -webkit-backdrop-filter: blur(20px); animation: dsv-pop .18s ease-out; }
    .capsule[hidden] { display: none; }
    @keyframes dsv-pop { from { opacity: 0; transform: translateY(8px) scale(.96); } to { opacity: 1; transform: none; } }
    .wave { display: flex; align-items: center; gap: 2.5px; height: 24px; flex: none; }
    .wave i { display: block; width: 3px; border-radius: 2px; background: linear-gradient(180deg, #60a5fa, #818cf8); transform-origin: center; animation: dsv-wave var(--dur, .9s) ease-in-out var(--delay, 0s) infinite; }
    @keyframes dsv-wave { 0%, 100% { transform: scaleY(.28); } 50% { transform: scaleY(1); } }
    .capsule.connecting .wave i, .capsule.stopping .wave i { animation-duration: 1.9s; opacity: .45; }
    .cap-info { display: flex; align-items: baseline; gap: 8px; min-width: 112px; white-space: nowrap; }
    .cap-status { font-size: 13.5px; font-weight: 500; color: #f3f4f6; letter-spacing: .2px; }
    .cap-time { font-size: 12.5px; color: #9ca3af; font-variant-numeric: tabular-nums; }
    .cap-actions { display: flex; align-items: center; gap: 6px; }
    .cap-btn { border: none; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 4px; height: 32px; border-radius: 16px; font-size: 13px; transition: background .15s, opacity .15s; outline: none; }
    .cap-btn svg { width: 16px; height: 16px; fill: currentColor; pointer-events: none; }
    .cap-cancel { width: 32px; padding: 0; background: rgba(255, 255, 255, .09); color: #d1d5db; }
    .cap-cancel:hover { background: rgba(255, 255, 255, .18); color: #fff; }
    .cap-done { padding: 0 13px 0 10px; background: #4d6bfe; color: #fff; font-weight: 500; }
    .cap-done:hover { background: #5d78ff; }
    .cap-btn:disabled { opacity: .45; cursor: default; }
    .cap-gear { width: 28px; height: 28px; border-radius: 50%; border: none; background: transparent; color: #8b909a; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; padding: 0; outline: none; }
    .cap-gear:hover { background: rgba(255, 255, 255, .09); color: #e5e7eb; }
    .cap-gear svg { width: 15px; height: 15px; fill: currentColor; pointer-events: none; }

    /* ---------- 提示条（暗色，贴合 DeepSeek） ---------- */
    .toast { width: 320px; max-width: 88vw; background: rgba(30, 31, 34, .97); color: #e5e7eb; border-radius: 14px; padding: 10px 13px; box-shadow: 0 12px 36px rgba(0, 0, 0, .5); border: 1px solid rgba(255, 255, 255, .09); font-size: 13px; backdrop-filter: blur(18px); -webkit-backdrop-filter: blur(18px); animation: dsv-pop .16s ease-out; }
    .toast[hidden] { display: none; }
    .toast-head { display: flex; align-items: center; gap: 6px; font-weight: 600; }
    .dot { width: 8px; height: 8px; border-radius: 50%; background: #94a3b8; flex: none; }
    .toast.recording .dot { background: #ef4444; animation: dsv-blink 1s infinite; }
    .toast.working .dot { background: #f59e0b; animation: dsv-blink 1s infinite; }
    @keyframes dsv-blink { 50% { opacity: .25; } }
    .toast.error { border-color: rgba(248, 113, 113, .35); background: rgba(45, 22, 24, .97); color: #fca5a5; }
    .toast.error .dot { background: #ef4444; }
    .toast.ok { border-color: rgba(74, 222, 128, .3); background: rgba(20, 40, 29, .97); color: #86efac; }
    .toast.ok .dot { background: #22c55e; }
    .toast.warn { border-color: rgba(251, 191, 36, .32); background: rgba(44, 36, 18, .97); color: #fcd34d; }
    .toast.warn .dot { background: #f59e0b; }
    .toast-time { margin-left: auto; font-weight: 400; color: #9ca3af; font-variant-numeric: tabular-nums; }
    .toast-body { margin-top: 5px; color: #cbd5e1; max-height: 110px; overflow-y: auto; white-space: pre-wrap; word-break: break-word; font-weight: 400; }
    .toast.error .toast-body { color: #fecaca; }
    .toast.ok .toast-body { color: #bbf7d0; }
    .toast.warn .toast-body { color: #fde68a; }
    .toast-body:empty { display: none; }

    /* ---------- 设置面板（暗色） ---------- */
    .panel { width: 340px; max-width: 92vw; max-height: 76vh; overflow-y: auto; background: #202124; color: #e5e7eb; border-radius: 16px; padding: 15px; box-shadow: 0 18px 50px rgba(0, 0, 0, .6); border: 1px solid #35373b; font-size: 13px; animation: dsv-pop .16s ease-out; }
    .panel[hidden] { display: none; }
    .panel-title { font-weight: 700; font-size: 14px; margin-bottom: 11px; display: flex; justify-content: space-between; align-items: center; color: #f3f4f6; }
    .panel-title small { font-weight: 400; color: #7c818a; font-size: 11px; }
    .field { display: flex; flex-direction: column; gap: 4px; margin-bottom: 9px; }
    .field > span { color: #9ca3af; font-size: 12px; }
    .field input, .field select { width: 100%; height: 33px; border: 1px solid #3d4045; border-radius: 8px; padding: 0 9px; font-size: 13px; color: #f3f4f6; background: #2a2c2f; outline: none; }
    .field input::placeholder { color: #6b7078; }
    .field input:focus, .field select:focus { border-color: #4d6bfe; box-shadow: 0 0 0 2px rgba(77, 107, 254, .22); }
    .row { display: flex; gap: 8px; }
    .row .half { flex: 1; min-width: 0; }
    .check { display: flex; align-items: center; gap: 6px; margin: 4px 0 9px; color: #cbd5e1; cursor: pointer; }
    .check input { margin: 0; accent-color: #4d6bfe; }
    .note { color: #8b909a; font-size: 12px; line-height: 1.55; margin-bottom: 11px; }
    .note a { color: #8ea2ff; text-decoration: none; }
    .note a:hover { text-decoration: underline; }
    .note code { background: #2d3034; padding: 0 4px; border-radius: 4px; font-size: 11px; color: #cbd5e1; }
    .actions { display: flex; gap: 8px; justify-content: flex-end; }
    .actions button { height: 33px; padding: 0 14px; border-radius: 9px; font-size: 13px; cursor: pointer; border: 1px solid transparent; }
    .ghost { background: transparent; border-color: #454950; color: #d1d5db; }
    .ghost:hover { background: #2a2c2f; }
    .primary { background: #4d6bfe; color: #fff; }
    .primary:hover { background: #5d78ff; }
    .actions button:disabled { opacity: .55; cursor: default; }
    .test-result { margin-top: 8px; font-size: 12px; line-height: 1.5; padding: 8px 9px; border-radius: 8px; background: #2a2c2f; color: #cbd5e1; word-break: break-word; white-space: pre-wrap; }
    .test-result[hidden] { display: none; }
    .test-result.ok { background: rgba(20, 40, 29, .9); color: #86efac; }
    .test-result.error { background: rgba(45, 22, 24, .9); color: #fca5a5; }

    /* ---------- 兜底悬浮按钮（找不到输入框工具栏时才显示） ---------- */
    .fallback-bar { display: flex; align-items: center; gap: 6px; }
    .fallback-bar[hidden] { display: none; }
    .btn { border: none; cursor: pointer; display: flex; align-items: center; justify-content: center; padding: 0; outline: none; }
    .mic { width: 46px; height: 46px; border-radius: 50%; background: #4d6bfe; color: #fff; box-shadow: 0 4px 14px rgba(77, 107, 254, .42); transition: background .15s, transform .1s, box-shadow .2s; user-select: none; -webkit-user-select: none; }
    .mic:hover { transform: translateY(-1px); }
    .mic svg { width: 24px; height: 24px; fill: currentColor; pointer-events: none; }
    .mic.connecting { background: #f59e0b; box-shadow: 0 4px 14px rgba(245, 158, 11, .45); animation: dsv-pulse-amber 1.1s infinite; }
    .mic.recording { background: #ef4444; box-shadow: 0 4px 14px rgba(239, 68, 68, .5); animation: dsv-pulse-red 1.1s infinite; }
    @keyframes dsv-pulse-red { 0% { box-shadow: 0 0 0 0 rgba(239, 68, 68, .55); } 70% { box-shadow: 0 0 0 12px rgba(239, 68, 68, 0); } 100% { box-shadow: 0 0 0 0 rgba(239, 68, 68, 0); } }
    @keyframes dsv-pulse-amber { 0% { box-shadow: 0 0 0 0 rgba(245, 158, 11, .55); } 70% { box-shadow: 0 0 0 12px rgba(245, 158, 11, 0); } 100% { box-shadow: 0 0 0 0 rgba(245, 158, 11, 0); } }
    .gear { width: 28px; height: 28px; border-radius: 50%; background: #2a2c2f; color: #9ca3af; border: 1px solid #3d4045; box-shadow: 0 2px 8px rgba(0, 0, 0, .25); }
    .gear:hover { color: #fff; }
    .gear svg { width: 16px; height: 16px; fill: currentColor; pointer-events: none; }
  `;

  const MIC_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 14a3 3 0 0 0 3-3V6a3 3 0 1 0-6 0v5a3 3 0 0 0 3 3Zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-2Z"/></svg>';
  const GEAR_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.14 12.94c.04-.31.06-.63.06-.94s-.02-.63-.06-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94L14.4 2.81c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41L9.25 5.35C8.66 5.59 8.12 5.92 7.63 6.29l-2.39-.97c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.22-.07.47.12.61l2.03 1.58c-.04.31-.06.63-.06.94s.02.63.06.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.03-1.58ZM12 15.6A3.6 3.6 0 1 1 15.6 12 3.6 3.6 0 0 1 12 15.6Z"/></svg>';
  const CHECK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4L9 16.2Z"/></svg>';
  const X_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18.3 5.71 12 12l6.3 6.29-1.41 1.42L10.59 13.4 4.3 19.71 2.89 18.3 9.17 12 2.89 5.7 4.3 4.29l6.29 6.29 6.3-6.29 1.41 1.42Z"/></svg>';

  const host = document.createElement('div');
  host.id = 'dsv-root';
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483640;pointer-events:none;';

  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = `
    <style>${CSS}</style>
    <div class="stack" id="stack">
      <div class="panel" id="panel" hidden>
        <div class="panel-title"><span>讯飞语音输入 · 设置</span><small>v${VERSION}</small></div>
        <label class="field"><span>AppID</span><input id="in-appid" type="text" autocomplete="off" spellcheck="false" placeholder="讯飞控制台 → 应用管理"></label>
        <label class="field"><span>APIKey</span><input id="in-apikey" type="text" autocomplete="off" spellcheck="false" placeholder="32 位字符串"></label>
        <label class="field"><span>APISecret</span><input id="in-apisecret" type="text" autocomplete="off" spellcheck="false" placeholder="32 位字符串"></label>
        <div class="row">
          <label class="field half"><span>识别语言</span><select id="in-lang"><option value="zh_cn">中文普通话</option><option value="en_us">英文</option></select></label>
          <label class="field half"><span>静音自动结束</span><select id="in-eos"><option value="1500">1.5 秒</option><option value="2000">2 秒</option><option value="3000">3 秒</option><option value="5000">5 秒</option></select></label>
        </div>
        <label class="check"><input id="in-autosend" type="checkbox"><span>识别完成后自动发送（默认只填入输入框）</span></label>
        <div class="note">密钥只保存在本机浏览器，音频与文字直连讯飞 <code>iat-api.xfyun.cn</code>，不经过任何第三方。<a id="lnk-console" href="${CONSOLE_URL}" target="_blank" rel="noopener noreferrer">去讯飞控制台获取 / 开通</a></div>
        <div class="actions">
          <button id="btn-test" class="ghost" type="button">测试连接</button>
          <button id="btn-save" class="primary" type="button">保存</button>
        </div>
        <div class="test-result" id="test-result" hidden></div>
      </div>
      <div class="toast" id="toast" hidden>
        <div class="toast-head"><span class="dot"></span><span id="toast-title"></span><span class="toast-time" id="toast-time"></span></div>
        <div class="toast-body" id="toast-body"></div>
      </div>
      <div class="capsule" id="capsule" hidden>
        <div class="wave" id="wave" aria-hidden="true"></div>
        <div class="cap-info"><span class="cap-status" id="cap-status">正在听…</span><span class="cap-time" id="cap-time"></span></div>
        <div class="cap-actions">
          <button class="cap-btn cap-cancel" id="cap-cancel" type="button" title="取消（不写入）" aria-label="取消">${X_SVG}</button>
          <button class="cap-btn cap-done" id="cap-done" type="button" title="结束并填入输入框">${CHECK_SVG}<span>完成</span></button>
          <button class="cap-gear" id="cap-gear" type="button" title="设置" aria-label="设置">${GEAR_SVG}</button>
        </div>
      </div>
      <div class="fallback-bar" id="fallback-bar" hidden>
        <button class="btn mic" id="mic" type="button" title="讯飞语音输入（Alt+M 开始/结束，右键设置）" aria-label="讯飞语音输入">${MIC_SVG}</button>
        <button class="btn gear" id="gear" type="button" title="设置" aria-label="设置">${GEAR_SVG}</button>
      </div>
    </div>
  `;

  const $ = (id) => shadow.getElementById(id);
  const stackEl = $('stack');
  const micBtn = $('mic');
  const gearBtn = $('gear');
  const fallbackBar = $('fallback-bar');
  const capEl = $('capsule');
  const capStatus = $('cap-status');
  const capTime = $('cap-time');
  const capCancel = $('cap-cancel');
  const capDone = $('cap-done');
  const capDoneText = capDone.querySelector('span');
  const capGear = $('cap-gear');
  const waveEl = $('wave');
  const toastEl = $('toast');
  const toastTitle = $('toast-title');
  const toastBody = $('toast-body');
  const toastTime = $('toast-time');
  const panel = $('panel');
  const inAppId = $('in-appid');
  const inApiKey = $('in-apikey');
  const inApiSecret = $('in-apisecret');
  const inLang = $('in-lang');
  const inEos = $('in-eos');
  const inAutoSend = $('in-autosend');
  const btnTest = $('btn-test');
  const btnSave = $('btn-save');
  const testResult = $('test-result');

  // 声波条：24 根，高矮与节奏错开，模仿豆包语音输入的蓝紫渐变声波
  (function buildWave() {
    const seq = [0.35, 0.55, 0.42, 0.78, 0.5, 0.92, 0.64, 1, 0.6, 0.82, 0.46, 0.72, 0.96, 0.56, 0.8, 0.5, 0.7, 0.4, 0.66, 0.86, 0.52, 0.76, 0.44, 0.6];
    let html = '';
    for (let i = 0; i < seq.length; i++) {
      const h = Math.round(6 + seq[i] * 16);
      const dur = (0.62 + ((i * 37) % 40) / 100).toFixed(2);
      const delay = (-((i * 53) % 90) / 100).toFixed(2);
      html += `<i style="height:${h}px;--dur:${dur}s;--delay:${delay}s"></i>`;
    }
    waveEl.innerHTML = html;
  })();

  /* =====================================================================
   * 输入框内嵌麦克风按钮（在 DeepSeek 右下角 附件/发送 按钮组里，和豆包一样）
   * ===================================================================== */
  const INLINE_ID = 'dsv-inline-mic';
  const inlineStyle = document.createElement('style');
  inlineStyle.id = 'dsv-inline-style';
  inlineStyle.textContent = `
    #${INLINE_ID} { width: 34px; height: 34px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; flex: none; cursor: pointer; color: #9ca3af; background: transparent; transition: background .15s, color .15s, box-shadow .2s; user-select: none; -webkit-user-select: none; outline: none; }
    #${INLINE_ID}:hover { background: rgba(128, 128, 128, .18); color: #e5e7eb; }
    #${INLINE_ID} svg { width: 20px; height: 20px; fill: currentColor; pointer-events: none; display: block; }
    #${INLINE_ID}.dsv-connecting { color: #f59e0b; animation: dsv-inline-amber 1.1s infinite; }
    #${INLINE_ID}.dsv-recording { color: #fff; background: #ef4444; box-shadow: 0 0 0 0 rgba(239, 68, 68, .55); animation: dsv-inline-red 1.2s infinite; }
    #${INLINE_ID}.dsv-recording:hover { background: #f05252; color: #fff; }
    @keyframes dsv-inline-red { 0% { box-shadow: 0 0 0 0 rgba(239, 68, 68, .55); } 70% { box-shadow: 0 0 0 9px rgba(239, 68, 68, 0); } 100% { box-shadow: 0 0 0 0 rgba(239, 68, 68, 0); } }
    @keyframes dsv-inline-amber { 0%, 100% { opacity: 1; } 50% { opacity: .45; } }
  `;
  (document.head || document.documentElement).appendChild(inlineStyle);

  const inlineBtn = document.createElement('div');
  inlineBtn.id = INLINE_ID;
  inlineBtn.setAttribute('role', 'button');
  inlineBtn.setAttribute('tabindex', '0');
  inlineBtn.setAttribute('aria-label', '讯飞语音输入');
  inlineBtn.title = '讯飞语音输入（Alt+M 开始/结束，右键设置）';
  inlineBtn.innerHTML = MIC_SVG;

  let micPlacement = 'none'; // 'inline' 输入框工具栏内 | 'floating' 兜底悬浮按钮

  function findInlineContainer() {
    const ta = findEditable();
    if (!ta) return null;
    const r = ta.getBoundingClientRect();
    if (r.width < 100) return null;
    const cands = Array.from(document.querySelectorAll('[role="button"], button')).filter((b) => {
      if (b === inlineBtn || b.closest('#dsv-root')) return false;
      if (!isVisible(b)) return false;
      const q = b.getBoundingClientRect();
      if (q.width < 20 || q.height < 20 || q.width > 90 || q.height > 90) return false;
      return q.left >= r.left + r.width * 0.45 && q.right <= r.right + 140 && q.top >= r.top - 16 && q.bottom <= r.bottom + 96;
    });
    for (const b of cands) {
      let p = b.parentElement;
      for (let depth = 0; depth < 3 && p && p !== document.body; depth++, p = p.parentElement) {
        const pr = p.getBoundingClientRect();
        if (pr.width > 280) break;
        const others = cands.filter((x) => x !== b && p.contains(x));
        if (others.length) return p;
      }
    }
    return null;
  }

  function ensureMicMounted() {
    if (!document.documentElement.contains(host)) document.documentElement.appendChild(host);
    if (!document.head.contains(inlineStyle)) (document.head || document.documentElement).appendChild(inlineStyle);
    if (micPlacement === 'inline' && inlineBtn.isConnected && inlineBtn.parentElement && inlineBtn.parentElement.id !== 'dsv-root') return;
    const container = findInlineContainer();
    if (container) {
      if (inlineBtn.parentElement !== container || container.firstElementChild !== inlineBtn) {
        container.insertBefore(inlineBtn, container.firstChild);
      }
      micPlacement = 'inline';
      fallbackBar.hidden = true;
    } else {
      micPlacement = 'floating';
      fallbackBar.hidden = false;
    }
  }

  function updateAnchor() {
    const ta = findEditable();
    const r = ta ? ta.getBoundingClientRect() : null;
    if (r && r.width > 100 && r.top < window.innerHeight - 8 && r.bottom > 60) {
      const cx = Math.min(Math.max(r.left + r.width / 2, 190), Math.max(190, window.innerWidth - 190));
      stackEl.style.left = cx + 'px';
      stackEl.style.bottom = Math.max(8, window.innerHeight - r.top + 12) + 'px';
    } else {
      stackEl.style.left = '50%';
      stackEl.style.bottom = '180px';
    }
  }

  /* =====================================================================
   * 状态 & 工具
   * ===================================================================== */
  const ui = {
    phase: 'idle',      // idle | requesting | connecting | recording | stopping
    session: null,
    startedAt: 0,
    tickTimer: 0,
    toastTimer: 0,
    stream: null,       // { el, start, end, before, after } 或 { el, plain: true }
    liveText: '',
    lastPartialAt: 0,
    partialTimer: 0,
    demo: false,
  };

  function fmtDuration(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    const mm = String(Math.floor(s / 60)).padStart(2, '0');
    const ss = String(s % 60).padStart(2, '0');
    return `${mm}:${ss}`;
  }

  function showToast(title, body, type, autoHideMs) {
    clearTimeout(ui.toastTimer);
    updateAnchor();
    toastEl.hidden = false;
    toastEl.className = 'toast' + (type ? ' ' + type : '');
    toastTitle.textContent = title || '';
    toastBody.textContent = body || '';
    if (type !== 'recording' && type !== 'working') toastTime.textContent = '';
    if (autoHideMs) {
      ui.toastTimer = setTimeout(() => { hideToast(); }, autoHideMs);
    }
  }

  function hideToast() {
    clearTimeout(ui.toastTimer);
    toastEl.hidden = true;
  }

  function startTick() {
    stopTick();
    ui.startedAt = Date.now();
    capTime.textContent = '00:00';
    ui.tickTimer = setInterval(() => {
      capTime.textContent = fmtDuration(Date.now() - ui.startedAt);
    }, 200);
  }

  function stopTick() {
    clearInterval(ui.tickTimer);
    ui.tickTimer = 0;
  }

  /* ---------- 胶囊 ---------- */
  const CAP_TEXT = {
    requesting: '正在启动麦克风…',
    connecting: '正在连接讯飞…',
    recording: '正在听…',
    stopping: '正在收尾识别…',
  };

  function showCapsule(phase) {
    updateAnchor();
    capEl.hidden = false;
    capEl.className = 'capsule' + (phase === 'requesting' || phase === 'connecting' ? ' connecting' : phase === 'recording' ? ' recording' : phase === 'stopping' ? ' stopping' : '');
    capStatus.textContent = CAP_TEXT[phase] || '';
    if (phase === 'requesting' || phase === 'connecting') capTime.textContent = '';
    capDone.disabled = phase !== 'recording';
    capDoneText.textContent = phase === 'stopping' ? '收尾中' : '完成';
    capCancel.disabled = phase === 'requesting' && false;
  }

  function hideCapsule() {
    capEl.hidden = true;
    capEl.className = 'capsule';
  }

  function applyPhase(phase) {
    ui.phase = phase;
    for (const el of [micBtn, inlineBtn]) {
      el.classList.remove('recording', 'connecting', 'dsv-recording', 'dsv-connecting');
    }
    let cls = '';
    if (phase === 'requesting' || phase === 'connecting') cls = micPlacement === 'inline' ? 'dsv-connecting' : 'connecting';
    else if (phase === 'recording') cls = micPlacement === 'inline' ? 'dsv-recording' : 'recording';
    else if (phase === 'stopping') cls = micPlacement === 'inline' ? 'dsv-connecting' : 'connecting';
    if (cls) {
      inlineBtn.classList.add(cls);
      micBtn.classList.add(cls);
    }
    const tip = phase === 'recording'
      ? '正在听… 点击结束（Alt+M）'
      : (phase === 'requesting' || phase === 'connecting')
        ? '正在启动… 点击取消（Alt+M）'
        : phase === 'stopping'
          ? '正在收尾识别…'
          : '讯飞语音输入（Alt+M 开始/结束，右键设置）';
    inlineBtn.title = tip;
    micBtn.title = tip;
    if (phase === 'idle') stopTick();
  }

  /* ---------- 设置面板 ---------- */
  function openSettings(focusFirst) {
    updateAnchor();
    panel.hidden = false;
    inAppId.value = config.appId || '';
    inApiKey.value = config.apiKey || '';
    inApiSecret.value = config.apiSecret || '';
    inLang.value = config.language || 'zh_cn';
    inEos.value = String(config.eos || 3000);
    inAutoSend.checked = !!config.autoSend;
    testResult.hidden = true;
    testResult.className = 'test-result';
    if (focusFirst) setTimeout(() => { try { inAppId.focus(); } catch (e) { /* ignore */ } }, 30);
  }

  function closeSettings() {
    panel.hidden = true;
  }

  function readPanelConfig() {
    return {
      appId: inAppId.value.trim(),
      apiKey: inApiKey.value.trim(),
      apiSecret: inApiSecret.value.trim(),
      language: inLang.value === 'en_us' ? 'en_us' : 'zh_cn',
      eos: parseInt(inEos.value, 10) || 3000,
      autoSend: !!inAutoSend.checked,
      endpoint: config.endpoint || '',
    };
  }

  function configReady(cfg) {
    return !!(cfg.appId && cfg.apiKey && cfg.apiSecret);
  }

  /* =====================================================================
   * 把识别文字实时流进 DeepSeek 输入框（React 受控 textarea）
   * ===================================================================== */
  function setTextareaValue(el, next, caret) {
    // React 受控组件：必须用原型上的原生 value setter 绕过 React 的 value tracker，再派发 input 事件
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, 'value');
    if (desc && desc.set) desc.set.call(el, next);
    else el.value = next;
    let ev;
    try {
      ev = new InputEvent('input', { bubbles: true, cancelable: false, inputType: 'insertText', data: null });
    } catch (e) {
      ev = new Event('input', { bubbles: true });
    }
    el.dispatchEvent(ev);
    if (typeof caret === 'number') {
      try { el.setSelectionRange(caret, caret); } catch (e) { /* ignore */ }
    }
  }

  function captureStreamTarget() {
    const el = findEditable();
    if (!el) return null;
    if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
      const v = el.value || '';
      let s = typeof el.selectionStart === 'number' ? el.selectionStart : v.length;
      let e = typeof el.selectionEnd === 'number' ? el.selectionEnd : v.length;
      if (s > e) s = e;
      return { el, start: s, end: e, before: v.slice(0, s), after: v.slice(e) };
    }
    return { el, plain: true };
  }

  function applyLiveText(text) {
    const st = ui.stream;
    if (!st || st.plain) return;
    try {
      setTextareaValue(st.el, st.before + text + st.after, st.start + text.length);
    } catch (e) { console.warn(LOG, '实时写入输入框失败', e); }
  }

  function restoreStreamBase() {
    const st = ui.stream;
    ui.stream = null;
    if (!st || st.plain) return;
    try { setTextareaValue(st.el, st.before + st.after, st.start); } catch (e) { /* ignore */ }
  }

  function commitFinalText(text) {
    const st = ui.stream;
    ui.stream = null;
    if (st) {
      if (st.plain) return insertTextToPage(text);
      try {
        st.el.focus();
        setTextareaValue(st.el, st.before + text + st.after, st.start + text.length);
        return { ok: true, target: st.el };
      } catch (e) {
        console.warn(LOG, '写入输入框失败，走兜底', e);
        return insertTextToPage(text);
      }
    }
    return insertTextToPage(text);
  }

  function shorten(text) {
    return text.length > 60 ? text.slice(0, 60) + '…' : text;
  }

  async function copyToClipboard(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (e) { /* ignore */ }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (e) { return false; }
  }

  /* ---------- 会话控制 ---------- */
  function startSession() {
    if (ui.session) return;
    if (!configReady(config)) {
      openSettings(true);
      showToast('还没填写讯飞密钥', '请先在设置里填入 AppID、APIKey、APISecret，再点麦克风', 'warn', 6000);
      return;
    }
    ui.liveText = '';
    ui.lastPartialAt = 0;
    clearTimeout(ui.partialTimer);
    ui.partialTimer = 0;
    const st = captureStreamTarget();
    ui.stream = st;
    if (st && !st.plain) { try { st.el.focus(); } catch (e) { /* ignore */ } }

    const session = new VoiceSession(config, {
      onState: (phase) => {
        applyPhase(phase);
        if (phase === 'requesting' || phase === 'connecting') showCapsule(phase);
        else if (phase === 'recording') { showCapsule('recording'); startTick(); }
        else if (phase === 'stopping') { showCapsule('stopping'); stopTick(); }
      },
      onPartial: (text) => {
        ui.liveText = text;
        const now = Date.now();
        if (ui.partialTimer) { clearTimeout(ui.partialTimer); ui.partialTimer = 0; }
        const wait = Math.max(0, 80 - (now - ui.lastPartialAt));
        if (wait === 0) {
          ui.lastPartialAt = now;
          applyLiveText(text);
        } else {
          ui.partialTimer = setTimeout(() => {
            ui.partialTimer = 0;
            ui.lastPartialAt = Date.now();
            applyLiveText(ui.liveText);
          }, wait);
        }
      },
      onFinal: (text, reason) => {
        clearTimeout(ui.partialTimer); ui.partialTimer = 0;
        const inserted = commitFinalText(text);
        hideCapsule(); stopTick(); applyPhase('idle');
        if (inserted.ok) {
          if (config.autoSend) {
            setTimeout(() => tryAutoSend(inserted.target), 200);
            showToast('已填入并发送', shorten(text), 'ok', 1800);
          } else {
            showToast('已填入输入框', shorten(text) + '（可修改后按回车发送）', 'ok', 1800);
          }
        } else {
          copyToClipboard(text).then((copied) => {
            if (copied) showToast('识别完成，已复制到剪贴板', '没定位到 DeepSeek 输入框，请按 Ctrl+V 粘贴：' + shorten(text), 'warn', 7000);
            else showToast('识别完成，但没能写入输入框', '请手动复制：' + text, 'warn', 10000);
          });
        }
        if (reason === 'timeout') console.info(LOG, '达到单次 55 秒上限，已自动结束');
      },
      onEmpty: (reason) => {
        clearTimeout(ui.partialTimer); ui.partialTimer = 0;
        restoreStreamBase(); hideCapsule(); stopTick(); applyPhase('idle');
        if (reason === 'success') showToast('没有听到有效语音', '可能声音太小或还没开始说话，请再试一次', 'warn', 4000);
        else showToast('没有识别到文字', '请再说一次试试', 'warn', 4000);
      },
      onError: (msg) => {
        clearTimeout(ui.partialTimer); ui.partialTimer = 0;
        restoreStreamBase(); hideCapsule(); stopTick(); applyPhase('idle');
        showToast('识别出错', msg, 'error', 9000);
      },
      onCancelled: () => {
        clearTimeout(ui.partialTimer); ui.partialTimer = 0;
        restoreStreamBase(); hideCapsule(); stopTick(); applyPhase('idle');
        showToast('已取消', '', '', 1200);
      },
    });
    ui.session = session;
    session.start();
  }

  function stopSession() {
    if (ui.session) ui.session.stop('user');
  }

  function cancelSession() {
    if (ui.session) ui.session.cancel();
  }

  function cleanupSessionRef() {
    if (ui.phase === 'idle') ui.session = null;
  }

  function onMicClick() {
    if (ui.demo) return;
    if (ui.phase === 'idle') {
      startSession();
    } else if (ui.phase === 'recording') {
      stopSession();
    } else if (ui.phase === 'requesting' || ui.phase === 'connecting') {
      cancelSession();
    } else if (ui.phase === 'stopping') {
      showToast('正在收尾识别…', '马上就好', 'working', 1200);
    }
    cleanupSessionRef();
  }

  /* =====================================================================
   * 事件绑定
   * ===================================================================== */
  inlineBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    onMicClick();
  });
  inlineBtn.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (panel.hidden) openSettings(true); else closeSettings();
  });
  inlineBtn.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); onMicClick(); }
  });
  micBtn.addEventListener('click', (e) => { e.preventDefault(); onMicClick(); });
  micBtn.addEventListener('contextmenu', (e) => { e.preventDefault(); if (panel.hidden) openSettings(true); else closeSettings(); });
  gearBtn.addEventListener('click', (e) => { e.stopPropagation(); if (panel.hidden) openSettings(true); else closeSettings(); });

  capCancel.addEventListener('click', (e) => {
    e.stopPropagation();
    if (ui.demo) return;
    cancelSession();
    cleanupSessionRef();
  });
  capDone.addEventListener('click', (e) => {
    e.stopPropagation();
    if (ui.demo || ui.phase !== 'recording') return;
    stopSession();
    cleanupSessionRef();
  });
  capGear.addEventListener('click', (e) => {
    e.stopPropagation();
    if (panel.hidden) openSettings(true); else closeSettings();
  });

  btnSave.addEventListener('click', () => {
    const draft = readPanelConfig();
    if (!configReady(draft)) {
      showToast('保存失败', 'AppID、APIKey、APISecret 三项都要填', 'error', 4500);
      return;
    }
    config = Object.assign({}, config, draft);
    store.set(CFG_KEY, config);
    closeSettings();
    showToast('设置已保存', '现在点输入框里的麦克风就能说话了（Alt+M 也可以）', 'ok', 2600);
  });

  btnTest.addEventListener('click', async () => {
    const draft = readPanelConfig();
    if (!configReady(draft)) {
      testResult.hidden = false;
      testResult.className = 'test-result error';
      testResult.textContent = '请先填好 AppID、APIKey、APISecret 三项，再点测试连接。';
      return;
    }
    btnTest.disabled = true;
    const oldText = btnTest.textContent;
    btnTest.textContent = '测试中…';
    testResult.hidden = false;
    testResult.className = 'test-result';
    testResult.textContent = '正在握手并发送一帧静音测试数据…';
    const r = await testIflytekConnection(draft);
    testResult.className = 'test-result ' + (r.ok ? 'ok' : 'error');
    testResult.textContent = r.text + (r.ok ? '' : '\n（测试只验证密钥和服务开通情况，正式识别请点麦克风说话）');
    btnTest.disabled = false;
    btnTest.textContent = oldText;
  });

  /* 点击面板外关闭设置面板 */
  document.addEventListener('mousedown', (e) => {
    if (panel.hidden) return;
    const path = e.composedPath ? e.composedPath() : [];
    if (!path.includes(host) && e.target !== inlineBtn) closeSettings();
  }, true);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!panel.hidden) { closeSettings(); return; }
      if (!capEl.hidden && !ui.demo) { cancelSession(); cleanupSessionRef(); return; }
    }
    // 快捷键 Alt+M：开始 / 结束语音输入
    if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && (e.code === 'KeyM' || e.key === 'm' || e.key === 'M')) {
      e.preventDefault();
      e.stopPropagation();
      onMicClick();
    }
  }, true);

  window.addEventListener('resize', updateAnchor);

  /* =====================================================================
   * 挂载 & 防止被 DeepSeek 路由重渲染移除
   * ===================================================================== */
  document.documentElement.appendChild(host);
  ensureMicMounted();
  updateAnchor();
  setInterval(() => { ensureMicMounted(); updateAnchor(); }, 800);

  let remountTimer = 0;
  try {
    const mo = new MutationObserver(() => {
      if (micPlacement === 'inline' && !inlineBtn.isConnected && !remountTimer) {
        remountTimer = setTimeout(() => { remountTimer = 0; ensureMicMounted(); }, 120);
      }
    });
    mo.observe(document.documentElement, { childList: true, subtree: true });
  } catch (e) { /* ignore */ }

  try {
    if (typeof GM_registerMenuCommand === 'function') {
      GM_registerMenuCommand('设置讯飞语音密钥', () => { openSettings(true); });
    }
  } catch (e) { /* ignore */ }

  // 调试/自检入口：在页面控制台调用 __dsvInsertText('你好') 验证“写入输入框”；__dsvDemo(true/false) 预览录音胶囊
  try {
    const pageWin = (typeof unsafeWindow !== 'undefined') ? unsafeWindow : window;
    pageWin.__dsvInsertText = insertTextToPage;
    pageWin.__dsvVersion = VERSION;
    pageWin.__dsvUiState = () => ({
      placement: micPlacement,
      phase: ui.phase,
      capsuleHidden: capEl.hidden,
      capsuleClass: capEl.className,
      capStatus: capStatus.textContent,
      capTime: capTime.textContent,
      panelHidden: panel.hidden,
      toastHidden: toastEl.hidden,
      toastClass: toastEl.className,
      toastTitle: toastTitle.textContent,
      toastBody: toastBody.textContent,
    });
    pageWin.__dsvDemo = (on) => {
      if (on) {
        ui.demo = true;
        showCapsule('recording');
        startTick();
        applyPhase('recording');
      } else {
        ui.demo = false;
        hideCapsule();
        stopTick();
        applyPhase('idle');
      }
    };
  } catch (e) { /* ignore */ }

  console.info(`${LOG} v${VERSION} 已加载（讯飞语音听写流式版 · 豆包风格输入界面）`);
})();
