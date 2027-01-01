/*
 * Copyright 2027 Gideon Wang (gideonwj)
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
/* =====================================================================
 * content script：只负责页面 UI / DOM / 输入框读写与消息转发。
 * 麦克风采集、音频重采样、WebSocket 鉴权收发全部在 offscreen 文档完成；
 * 本脚本通过 background service worker 中转消息，不直接调用 getUserMedia / WebSocket。
 * 配置读写 chrome.storage.local（键名 dsv_config_v1），不写日志、不回显密钥。
 * ===================================================================== */
'use strict';

const DSV = self.DSV;
const SEL = self.DSV_SELECTORS || null; // 选择器单一事实源：extension/shared/selectors.js（缺失时可降级，不抛错）
const LAY = self.DSV_LAYOUT || null; // 视口/形态适配纯函数：extension/shared/layout.js（缺失时可降级，不抛错）
const LOG = '[DeepSeek语音]';

/* =====================================================================
 * 把识别文字写进 DeepSeek 输入框（React 受控 textarea）
 * ===================================================================== */
/* 选择器规则已收敛到 shared/selectors.js（单一事实源）；此处只保留调用包装（模块缺失时返回 null）。 */
function findEditable() {
  return SEL ? SEL.findEditable(document, window) : null;
}

function insertIntoTextarea(el, text) {
  const start = typeof el.selectionStart === 'number' ? el.selectionStart : el.value.length;
  const end = typeof el.selectionEnd === 'number' ? el.selectionEnd : el.value.length;
  const before = el.value.slice(0, start);
  const after = el.value.slice(end);
  const next = before + text + after;

  el.focus();
  const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const desc = Object.getOwnPropertyDescriptor(proto, 'value');
  if (desc && desc.set) desc.set.call(el, next);
  else el.value = next;

  let ev;
  try {
    ev = new InputEvent('input', { bubbles: true, cancelable: false, inputType: 'insertText', data: text });
  } catch (e) {
    ev = new Event('input', { bubbles: true });
  }
  el.dispatchEvent(ev);
  try { el.setSelectionRange(start + text.length, start + text.length); } catch (e) { /* ignore */ }
  return el.value === next;
}

function insertIntoContentEditable(el, text) {
  el.focus();
  const sel = window.getSelection();
  if (sel) {
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
  }
  let ok = false;
  try { ok = document.execCommand('insertText', false, text); } catch (e) { ok = false; }
  if (!ok) {
    el.textContent = (el.textContent || '') + text;
    try {
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
    } catch (e) { /* ignore */ }
  }
}

function insertTextToPage(text) {
  const target = findEditable();
  if (!target) return { ok: false, target: null };
  try {
    let ok = true;
    if (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT') ok = insertIntoTextarea(target, text);
    else insertIntoContentEditable(target, text);
    if (!ok) return { ok: false, target };
    return { ok: true, target };
  } catch (err) {
    console.warn(LOG, '写入输入框失败', err);
    return { ok: false, target };
  }
}

/* =====================================================================
 * 界面样式（Shadow DOM 隔离，沿用 v2.0.0 内嵌式界面）
 * ===================================================================== */
const CSS = `
  :host { all: initial; }
  *, *::before, *::after { box-sizing: border-box; }
  button, input, select { font-family: inherit; }

  .stack[data-theme="dark"] {
    --bg: #17181b; --surface: #202124; --surface-2: #26282c; --surface-3: #2a2c2f;
    --border: #35373b; --border-strong: #3d4045; --text: #e5e7eb; --text-strong: #f3f4f6;
    --muted: #9ca3af; --faint: #7c818a; --accent: #4d6bfe; --accent-hover: #5d78ff;
    --accent-soft: rgba(77,107,254,.16); --accent-text: #a9b8ff; --focus: rgba(77,107,254,.35);
    --danger: #ef4444; --success: #22c55e; --warning: #f59e0b;
    --toast-bg: rgba(30,31,34,.97); --shadow: 0 18px 50px rgba(0,0,0,.6);
    --shadow-soft: 0 12px 36px rgba(0,0,0,.5);
    --ok-bg: rgba(20,40,29,.97); --ok-border: rgba(74,222,128,.3); --ok-text: #86efac;
    --err-bg: rgba(45,22,24,.97); --err-border: rgba(248,113,113,.35); --err-text: #fca5a5;
    --warn-bg: rgba(44,36,18,.97); --warn-border: rgba(251,191,36,.32); --warn-text: #fcd34d;
  }
  .stack[data-theme="light"] {
    --bg: #f4f6fb; --surface: #ffffff; --surface-2: #f7f8fc; --surface-3: #eef1f7;
    --border: #dfe3ec; --border-strong: #cbd2e1; --text: #1f2430; --text-strong: #111827;
    --muted: #64748b; --faint: #94a3b8; --accent: #4d6bfe; --accent-hover: #5d78ff;
    --accent-soft: rgba(77,107,254,.10); --accent-text: #3f55d6; --focus: rgba(77,107,254,.35);
    --danger: #ef4444; --success: #22c55e; --warning: #f59e0b;
    --toast-bg: rgba(255,255,255,.98); --shadow: 0 18px 50px rgba(30,41,90,.14);
    --shadow-soft: 0 12px 36px rgba(30,41,90,.10);
    --ok-bg: #ecfdf3; --ok-border: rgba(22,163,74,.35); --ok-text: #15803d;
    --err-bg: #fef2f2; --err-border: rgba(220,38,38,.3); --err-text: #b91c1c;
    --warn-bg: #fffbeb; --warn-border: rgba(217,119,6,.35); --warn-text: #b45309;
  }
  .stack { position: fixed; left: 50%; bottom: 180px; transform: translateX(-50%); display: flex; flex-direction: column; align-items: center; gap: 10px; width: max-content; max-width: 92vw; pointer-events: none; font-family: system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", "PingFang SC", sans-serif; font-size: 13px; line-height: 1.45; color: var(--text); }
  .stack > * { pointer-events: auto; }

  .capsule { display: flex; align-items: center; gap: 12px; height: 52px; padding: 0 10px 0 16px; border-radius: 999px; background: var(--toast-bg); border: 1px solid var(--border); box-shadow: var(--shadow-soft); color: var(--text); backdrop-filter: blur(20px); -webkit-backdrop-filter: blur(20px); animation: dsv-pop .18s ease-out; }
  .capsule[hidden] { display: none; }
  @keyframes dsv-pop { from { opacity: 0; transform: translateY(8px) scale(.96); } to { opacity: 1; transform: none; } }
  .wave { display: flex; align-items: center; gap: 2.5px; height: 24px; flex: none; }
  .wave i { display: block; width: 3px; border-radius: 2px; background: linear-gradient(180deg, var(--accent), var(--accent-text)); transform-origin: center; animation: dsv-wave var(--dur, .9s) ease-in-out var(--delay, 0s) infinite; }
  @keyframes dsv-wave { 0%, 100% { transform: scaleY(.28); } 50% { transform: scaleY(1); } }
  .capsule.connecting .wave i, .capsule.stopping .wave i { animation-duration: 1.9s; opacity: .45; }
  .cap-info { display: flex; align-items: baseline; gap: 8px; min-width: 112px; white-space: nowrap; }
  .cap-status { font-size: 13.5px; font-weight: 500; color: var(--text-strong); letter-spacing: .2px; }
  .cap-time { font-size: 12.5px; color: var(--muted); font-variant-numeric: tabular-nums; }
  .cap-actions { display: flex; align-items: center; gap: 6px; }
  .cap-btn { border: none; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 4px; height: 32px; border-radius: 16px; font-size: 13px; transition: background .15s, opacity .15s; outline: none; }
  .cap-btn svg { width: 16px; height: 16px; fill: currentColor; pointer-events: none; }
  .cap-cancel { width: 32px; padding: 0; background: var(--surface-3); color: var(--text); }
  .cap-cancel:hover { background: var(--border-strong); color: var(--text-strong); }
  .cap-done { padding: 0 13px 0 10px; background: var(--accent); color: #fff; font-weight: 500; }
  .cap-done:hover { background: var(--accent-hover); }
  .cap-btn:disabled { opacity: .45; cursor: default; }
  .cap-gear { width: 28px; height: 28px; border-radius: 50%; border: none; background: transparent; color: var(--faint); cursor: pointer; display: inline-flex; align-items: center; justify-content: center; padding: 0; outline: none; }
  .cap-gear:hover { background: var(--surface-3); color: var(--text); }
  .cap-gear svg { width: 15px; height: 15px; fill: currentColor; pointer-events: none; }

  .toast { width: 320px; max-width: 88vw; background: var(--toast-bg); color: var(--text); border-radius: 14px; padding: 10px 13px; box-shadow: var(--shadow-soft); border: 1px solid var(--border); font-size: 13px; backdrop-filter: blur(18px); -webkit-backdrop-filter: blur(18px); animation: dsv-pop .16s ease-out; }
  .toast[hidden] { display: none; }
  .toast-head { display: flex; align-items: center; gap: 6px; font-weight: 600; }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--faint); flex: none; }
  .toast.recording .dot { background: var(--danger); animation: dsv-blink 1s infinite; }
  .toast.working .dot { background: var(--warning); animation: dsv-blink 1s infinite; }
  @keyframes dsv-blink { 50% { opacity: .25; } }
  .toast.error { border-color: var(--err-border); background: var(--err-bg); color: var(--err-text); }
  .toast.error .dot { background: var(--danger); }
  .toast.ok { border-color: var(--ok-border); background: var(--ok-bg); color: var(--ok-text); }
  .toast.ok .dot { background: var(--success); }
  .toast.warn { border-color: var(--warn-border); background: var(--warn-bg); color: var(--warn-text); }
  .toast.warn .dot { background: var(--warning); }
  .toast-time { margin-left: auto; font-weight: 400; color: var(--muted); font-variant-numeric: tabular-nums; }
  .toast-body { margin-top: 5px; color: var(--text); max-height: 110px; overflow-y: auto; white-space: pre-wrap; word-break: break-word; font-weight: 400; }
  .toast.error .toast-body { color: var(--err-text); }
  .toast.ok .toast-body { color: var(--ok-text); }
  .toast.warn .toast-body { color: var(--warn-text); }
  .toast-body:empty { display: none; }

  .panel { width: 340px; max-width: 92vw; max-height: 76vh; overflow-y: auto; background: var(--surface); color: var(--text); border-radius: 16px; padding: 15px; box-shadow: var(--shadow); border: 1px solid var(--border); font-size: 13px; animation: dsv-pop .16s ease-out; }
  .panel[hidden] { display: none; }
  .panel-title { font-weight: 700; font-size: 14px; margin-bottom: 11px; display: flex; justify-content: space-between; align-items: center; color: var(--text-strong); }
  .panel-title small { font-weight: 400; color: var(--faint); font-size: 11px; }
  .perm-row { display: flex; align-items: center; gap: 6px; margin-bottom: 10px; padding: 7px 9px; border-radius: 9px; background: var(--surface-3); border: 1px solid var(--border-strong); font-size: 12px; color: var(--text); line-height: 1.4; }
  .perm-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--faint); flex: none; }
  .perm-row.granted { border-color: rgba(34,197,94,.35); }
  .perm-row.granted .perm-dot { background: var(--success); }
  .perm-row.warn { border-color: rgba(245,158,11,.35); }
  .perm-row.warn .perm-dot { background: var(--warning); }
  .perm-row.denied { border-color: rgba(239,68,68,.35); }
  .perm-row.denied .perm-dot { background: var(--danger); }
  .perm-text { flex: 1; min-width: 0; }
  .perm-btn { flex: none; height: 24px; padding: 0 10px; border-radius: 12px; border: 1px solid var(--accent); background: var(--accent-soft); color: var(--accent-text); font-size: 12px; cursor: pointer; }
  .perm-btn:hover { background: var(--accent-soft); color: var(--text-strong); }
  .field { display: flex; flex-direction: column; gap: 4px; margin-bottom: 9px; }
  .field > span { color: var(--muted); font-size: 12px; }
  .field input, .field select { width: 100%; height: 33px; border: 1px solid var(--border-strong); border-radius: 8px; padding: 0 9px; font-size: 13px; color: var(--text-strong); background: var(--surface-3); outline: none; }
  .field input::placeholder { color: var(--faint); }
  .field input:focus, .field select:focus { border-color: var(--accent); box-shadow: 0 0 0 2px var(--focus); }
  .input-wrap { position: relative; display: flex; align-items: center; }
  .input-wrap input { width: 100%; height: 33px; border: 1px solid var(--border-strong); border-radius: 8px; padding: 0 58px 0 9px; font-size: 13px; color: var(--text-strong); background: var(--surface-3); outline: none; }
  .pw-toggle { position: absolute; right: 6px; border: none; background: transparent; color: var(--faint); font-size: 12px; cursor: pointer; padding: 4px 8px; border-radius: 6px; outline: none; touch-action: manipulation; -webkit-tap-highlight-color: transparent; }
  .pw-toggle:hover { background: var(--surface-3); color: var(--text); }
  .pw-toggle:focus-visible { box-shadow: 0 0 0 2px var(--focus); }
  .row { display: flex; gap: 8px; }
  .row .half { flex: 1; min-width: 0; }
  .check { display: flex; align-items: center; gap: 6px; margin: 4px 0 9px; color: var(--text); cursor: pointer; }
  .check input { margin: 0; accent-color: var(--accent); }
  .note { color: var(--faint); font-size: 12px; line-height: 1.55; margin-bottom: 11px; }
  .note a { color: var(--accent-text); text-decoration: none; }
  .note a:hover { text-decoration: underline; }
  .note code { background: var(--surface-3); padding: 0 4px; border-radius: 4px; font-size: 11px; color: var(--text); }
  .actions { display: flex; gap: 8px; justify-content: flex-end; }
  .actions button { height: 33px; padding: 0 14px; border-radius: 9px; font-size: 13px; cursor: pointer; border: 1px solid transparent; }
  .ghost { background: transparent; border-color: var(--border-strong); color: var(--text); }
  .ghost:hover { background: var(--surface-3); }
  .primary { background: var(--accent); color: #fff; }
  .primary:hover { background: var(--accent-hover); }
  .actions button:disabled { opacity: .55; cursor: default; }
  .test-result { margin-top: 8px; font-size: 12px; line-height: 1.5; padding: 8px 9px; border-radius: 8px; background: var(--surface-3); color: var(--text); word-break: break-word; white-space: pre-wrap; }
  .test-result[hidden] { display: none; }
  .test-result.ok { background: var(--ok-bg); color: var(--ok-text); }
  .test-result.error { background: var(--err-bg); color: var(--err-text); }

  .update-banner { width: 340px; max-width: 92vw; background: var(--surface); border: 1px solid var(--border); border-radius: 14px; padding: 11px 12px; box-shadow: var(--shadow-soft); font-size: 12.5px; color: var(--text); }
  .update-banner[hidden] { display: none; }
  .update-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 4px; }
  .update-title { font-weight: 600; color: var(--text-strong); }
  .update-go { color: var(--accent-text); text-decoration: none; flex: none; }
  .update-go:hover { text-decoration: underline; }
  .update-body { color: var(--muted); line-height: 1.5; margin-bottom: 8px; word-break: break-word; }
  .update-actions { display: flex; gap: 6px; justify-content: flex-end; }
  .update-actions button { height: 26px; padding: 0 11px; border-radius: 13px; border: 1px solid var(--border-strong); background: var(--surface-3); color: var(--text); font-size: 12px; cursor: pointer; }
  .update-actions button:hover { background: var(--surface-2); }

  .fallback-bar { display: flex; align-items: center; gap: 6px; }
  .fallback-bar[hidden] { display: none; }
  .btn { border: none; cursor: pointer; display: flex; align-items: center; justify-content: center; padding: 0; outline: none; }
  .mic { width: 46px; height: 46px; border-radius: 50%; background: var(--accent); color: #fff; box-shadow: 0 4px 14px rgba(77,107,254,.42); transition: background .15s, transform .1s, box-shadow .2s; user-select: none; -webkit-user-select: none; }
  .mic:hover { transform: translateY(-1px); }
  .mic svg { width: 24px; height: 24px; fill: currentColor; pointer-events: none; }
  .mic.connecting { background: var(--warning); box-shadow: 0 4px 14px rgba(245,158,11,.45); animation: dsv-pulse-amber 1.1s infinite; }
  .mic.recording { background: var(--danger); box-shadow: 0 4px 14px rgba(239,68,68,.5); animation: dsv-pulse-red 1.1s infinite; }
  @keyframes dsv-pulse-red { 0% { box-shadow: 0 0 0 0 rgba(239,68,68,.55); } 70% { box-shadow: 0 0 0 12px rgba(239,68,68,0); } 100% { box-shadow: 0 0 0 0 rgba(239,68,68,0); } }
  @keyframes dsv-pulse-amber { 0% { box-shadow: 0 0 0 0 rgba(245,158,11,.55); } 70% { box-shadow: 0 0 0 12px rgba(245,158,11,0); } 100% { box-shadow: 0 0 0 0 rgba(245,158,11,0); } }
  .gear { width: 28px; height: 28px; border-radius: 50%; background: var(--surface-3); color: var(--muted); border: 1px solid var(--border-strong); box-shadow: 0 2px 8px rgba(0,0,0,.25); }
  .gear:hover { color: var(--text-strong); }
  .gear svg { width: 16px; height: 16px; fill: currentColor; pointer-events: none; }

  /* ---------- 移动端 / 平板 / 折叠屏 / 桌面 响应式适配 ---------- */
  .btn, .cap-btn, .cap-gear, .perm-btn, .actions button, .gear, .check { touch-action: manipulation; -webkit-tap-highlight-color: transparent; }

  @media (max-width: 599px) {
    .stack { bottom: calc(84px + env(safe-area-inset-bottom, 0px)); max-width: calc(100vw - 12px); }
    .panel { width: calc(100vw - 20px); max-width: calc(100vw - 20px); max-height: 70vh; max-height: 70dvh; padding: 14px 14px calc(14px + env(safe-area-inset-bottom, 0px)); }
    .toast { width: calc(100vw - 24px); max-width: calc(100vw - 24px); }
    .capsule { max-width: calc(100vw - 12px); gap: 8px; padding: 0 8px 0 12px; height: 48px; }
    .cap-info { min-width: 82px; }
    .cap-status { font-size: 13px; }
  }

  @media (max-height: 480px) {
    .panel { max-height: 86vh; max-height: 86dvh; }
  }

  @media (pointer: coarse) {
    .cap-btn { height: 40px; border-radius: 20px; font-size: 14px; }
    .cap-cancel { width: 40px; }
    .cap-done { padding: 0 15px 0 12px; }
    .cap-gear { width: 36px; height: 36px; }
    .cap-gear svg { width: 17px; height: 17px; }
    .cap-btn svg { width: 18px; height: 18px; }
    .capsule { height: 56px; }
    .perm-btn { height: 32px; border-radius: 16px; padding: 0 14px; font-size: 13px; }
    .field input, .field select { height: 42px; font-size: 16px; }
    .field > span { font-size: 13px; }
    .check { font-size: 14px; }
    .check input { width: 18px; height: 18px; }
    .actions button { height: 42px; padding: 0 18px; font-size: 14px; }
    .note { font-size: 13px; }
    .gear { width: 36px; height: 36px; }
    .gear svg { width: 18px; height: 18px; }
    .mic { width: 54px; height: 54px; }
    .mic svg { width: 26px; height: 26px; }
  }
`;

const MIC_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 14a3 3 0 0 0 3-3V6a3 3 0 1 0-6 0v5a3 3 0 0 0 3 3Zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-2Z"/></svg>';
const GEAR_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.14 12.94c.04-.31.06-.63.06-.94s-.02-.63-.06-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94L14.4 2.81c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41L9.25 5.35C8.66 5.59 8.12 5.92 7.63 6.29l-2.39-.97c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.22-.07.47.12.61l2.03 1.58c-.04.31-.06.63-.06.94s.02.63.06.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.03-1.58ZM12 15.6A3.6 3.6 0 1 1 15.6 12 3.6 3.6 0 0 1 12 15.6Z"/></svg>';
const CHECK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4L9 16.2Z"/></svg>';
const X_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18.3 5.71 12 12l6.3 6.29-1.41 1.42L10.59 13.4 4.3 19.71 2.89 18.3 9.17 12 2.89 5.7 4.3 4.29l6.29 6.29 6.3-6.29 1.41 1.42Z"/></svg>';

/* =====================================================================
 * 主初始化（先读配置再挂载 UI）
 * ===================================================================== */
let config = Object.assign({}, DSV.DEFAULT_CONFIG);

async function loadConfig() {
  try {
    const got = await chrome.storage.local.get(DSV.CFG_KEY);
    const stored = got && got[DSV.CFG_KEY];
    if (stored && typeof stored === 'object') config = Object.assign({}, DSV.DEFAULT_CONFIG, stored);
  } catch (e) {
    console.warn(LOG, '读取配置失败，使用默认值', e);
  }
}

function saveConfig(partial) {
  config = Object.assign({}, config, partial);
  return chrome.storage.local.set({ [DSV.CFG_KEY]: config });
}

/* ---------- 主题：auto 跟随系统实时解析，手动 light/dark 持久化在 config.theme ---------- */
let updateState = null;
let systemDark = false;
let darkMql = null;
// init() 闭包内的元素引用在挂载后填入，避免顶层函数跨闭包引用（注意：init 内另有状态对象 ui，勿重名）
const themeUI = {};

function systemDarkNow() {
  try { return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches); }
  catch (e) { return false; }
}

function resolvedTheme() {
  return DSV.resolveTheme(config.theme, systemDark);
}

function applyTheme() {
  const resolved = resolvedTheme();
  if (themeUI.stackEl) themeUI.stackEl.dataset.theme = resolved;
  if (themeUI.inlineBtn) {
    themeUI.inlineBtn.classList.remove('dsv-theme-light', 'dsv-theme-dark');
    themeUI.inlineBtn.classList.add(resolved === 'dark' ? 'dsv-theme-dark' : 'dsv-theme-light');
  }
}

function initThemeMedia() {
  systemDark = systemDarkNow();
  try {
    darkMql = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => { systemDark = !!darkMql.matches; applyTheme(); };
    if (darkMql.addEventListener) darkMql.addEventListener('change', onChange);
    else if (darkMql.addListener) darkMql.addListener(onChange);
  } catch (e) { /* 旧浏览器不支持时按当前结果固定 */ }
}

/* ---------- 更新提示横幅（非侵入式，不干扰录音；检查失败不显示错误） ---------- */
function renderUpdateBanner() {
  const st = updateState;
  const show = !!(config.updateCheck && st && st.available && st.sha && st.ignoredSha !== st.sha);
  if (!themeUI.updateBanner) return;
  themeUI.updateBanner.hidden = !show;
  if (show) {
    themeUI.updateTitle.textContent = st.version ? ('发现新版本 v' + st.version) : '发现新版本';
    themeUI.updateBody.textContent = st.message || '';
    themeUI.updateGo.href = st.url || DSV.REPO_URL;
  }
}

async function loadUpdateState() {
  try {
    const got = await chrome.storage.local.get(DSV.UPDATE_STATE_KEY);
    updateState = (got && got[DSV.UPDATE_STATE_KEY]) || null;
  } catch (e) { updateState = null; }
}

async function init() {
  if (!SEL || !LAY) {
    console.error(LOG, '共享模块未加载（shared/selectors.js / shared/layout.js），已停止初始化');
    return;
  }
  await loadConfig();

  if (document.getElementById('dsv-root')) return;

  const host = document.createElement('div');
  host.id = 'dsv-root';
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483640;pointer-events:none;';

  // closed 模式：页面脚本读不到面板 DOM 与用户在右键面板里输入的密钥（内部代码用闭包里的 shadow 引用）
  const shadow = host.attachShadow({ mode: 'closed' });
  shadow.innerHTML = `
    <style>${CSS}</style>
    <div class="stack" id="stack">
      <div class="panel" id="panel" hidden>
        <div class="panel-title"><span>DeepSeek 语音输入 · 设置</span><small>v${DSV.VERSION}</small></div>
        <div class="perm-row" id="perm-row">
          <span class="perm-dot"></span>
          <span class="perm-text" id="perm-text">麦克风权限：检测中…</span>
          <button class="perm-btn" id="btn-auth" type="button" title="打开扩展设置页授权麦克风">去授权</button>
        </div>
        <label class="field"><span>外观主题</span><select id="in-theme"><option value="auto">跟随系统</option><option value="light">浅色</option><option value="dark">深色</option></select></label>
        <label class="field"><span>AppID</span><div class="input-wrap"><input id="in-appid" type="password" autocomplete="off" spellcheck="false" placeholder="讯飞控制台 → 应用管理"><button type="button" class="pw-toggle" id="pw-appid" data-for="in-appid" aria-label="显示或隐藏">显示</button></div></label>
        <label class="field"><span>APIKey</span><div class="input-wrap"><input id="in-apikey" type="password" autocomplete="off" spellcheck="false" placeholder="32 位字符串"><button type="button" class="pw-toggle" id="pw-apikey" data-for="in-apikey" aria-label="显示或隐藏">显示</button></div></label>
        <label class="field"><span>APISecret</span><div class="input-wrap"><input id="in-apisecret" type="password" autocomplete="off" spellcheck="false" placeholder="32 位字符串"><button type="button" class="pw-toggle" id="pw-apisecret" data-for="in-apisecret" aria-label="显示或隐藏">显示</button></div></label>
        <div class="row">
          <label class="field half"><span>识别语言</span><select id="in-lang"><option value="zh_cn">中文普通话</option><option value="en_us">英文</option></select></label>
          <label class="field half"><span>静音自动结束</span><select id="in-eos"><option value="1500">1.5 秒</option><option value="2000">2 秒</option><option value="3000">3 秒</option><option value="5000">5 秒</option></select></label>
        </div>
        <label class="check"><input id="in-autosend" type="checkbox"><span>识别完成后自动发送（默认只填入输入框）</span></label>
        <label class="check"><input id="in-update-check" type="checkbox"><span>每日自动检查更新</span></label>
        <div class="note">密钥只保存在本机浏览器，音频与文字直连讯飞 <code>iat-api.xfyun.cn</code>，不经过任何第三方。<a id="lnk-console" href="${DSV.CONSOLE_URL}" target="_blank" rel="noopener noreferrer">去讯飞控制台获取 / 开通</a></div>
        <div class="actions">
          <button id="btn-test" class="ghost" type="button">测试连接</button>
          <button id="btn-save" class="primary" type="button">保存</button>
        </div>
        <div class="test-result" id="test-result" hidden></div>
      </div>
      <div class="update-banner" id="update-banner" hidden>
        <div class="update-head"><span class="update-title" id="update-title"></span><a class="update-go" id="update-go" target="_blank" rel="noopener noreferrer">去更新</a></div>
        <div class="update-body" id="update-body"></div>
        <div class="update-actions">
          <button id="update-ignore" type="button">本次忽略</button>
          <button id="update-disable" type="button">不再提示</button>
        </div>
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
        <button class="btn mic" id="mic" type="button" title="DeepSeek 语音输入（Alt+M 开始/结束，右键设置）" aria-label="DeepSeek 语音输入">${MIC_SVG}</button>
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
  const pwAppId = $('pw-appid');
  const pwApiKey = $('pw-apikey');
  const pwApiSecret = $('pw-apisecret');
  const inLang = $('in-lang');
  const inEos = $('in-eos');
  const inAutoSend = $('in-autosend');
  const btnTest = $('btn-test');
  const btnSave = $('btn-save');
  const testResult = $('test-result');
  const permRow = $('perm-row');
  const permText = $('perm-text');
  const btnAuth = $('btn-auth');
  const inTheme = $('in-theme');
  const inUpdateCheck = $('in-update-check');
  const updateBanner = $('update-banner');
  const updateTitle = $('update-title');
  const updateBody = $('update-body');
  const updateGo = $('update-go');
  const updateIgnore = $('update-ignore');
  const updateDisable = $('update-disable');

  // 声波条：24 根，高矮与节奏错开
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

  /* ---------- 输入框内嵌麦克风按钮 ---------- */
  const INLINE_ID = 'dsv-inline-mic';
  const inlineStyle = document.createElement('style');
  inlineStyle.id = 'dsv-inline-style';
  inlineStyle.textContent = `
    #${INLINE_ID} { position: relative; width: 34px; height: 34px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; flex: none; cursor: pointer; color: #9ca3af; background: transparent; transition: background .15s, color .15s, box-shadow .2s; user-select: none; -webkit-user-select: none; touch-action: manipulation; -webkit-tap-highlight-color: transparent; outline: none; }
    #${INLINE_ID}.dsv-theme-dark { color: #9ca3af; }
    #${INLINE_ID}.dsv-theme-dark:hover { background: rgba(128, 128, 128, .18); color: #e5e7eb; }
    #${INLINE_ID}.dsv-theme-light { color: #64748b; }
    #${INLINE_ID}.dsv-theme-light:hover { background: rgba(30, 41, 90, .08); color: #1f2430; }
    #${INLINE_ID}::after { content: ''; position: absolute; inset: -5px; border-radius: 50%; }
    #${INLINE_ID} svg { width: 20px; height: 20px; fill: currentColor; pointer-events: none; display: block; }
    #${INLINE_ID}.dsv-connecting { color: #f59e0b; animation: dsv-inline-amber 1.1s infinite; }
    #${INLINE_ID}.dsv-recording { color: #fff; background: #ef4444; box-shadow: 0 0 0 0 rgba(239, 68, 68, .55); animation: dsv-inline-red 1.2s infinite; }
    #${INLINE_ID}.dsv-recording:hover { background: #f05252; color: #fff; }
    @keyframes dsv-inline-red { 0% { box-shadow: 0 0 0 0 rgba(239, 68, 68, .55); } 70% { box-shadow: 0 0 0 9px rgba(239, 68, 68, 0); } 100% { box-shadow: 0 0 0 0 rgba(239, 68, 68, 0); } }
    @keyframes dsv-inline-amber { 0%, 100% { opacity: 1; } 50% { opacity: .45; } }
    @media (pointer: coarse) {
      #${INLINE_ID} { width: 40px; height: 40px; }
      #${INLINE_ID}::after { inset: -3px; }
      #${INLINE_ID} svg { width: 22px; height: 22px; }
    }
  `;
  (document.head || document.documentElement).appendChild(inlineStyle);

  const inlineBtn = document.createElement('div');
  inlineBtn.id = INLINE_ID;
  inlineBtn.setAttribute('role', 'button');
  inlineBtn.setAttribute('tabindex', '0');
  inlineBtn.setAttribute('aria-label', 'DeepSeek 语音输入');
  inlineBtn.title = 'DeepSeek 语音输入（Alt+M 开始/结束，右键设置）';
  inlineBtn.innerHTML = MIC_SVG;
  // 填充顶层主题/横幅函数所需的元素引用
  themeUI.stackEl = stackEl;
  themeUI.inlineBtn = inlineBtn;
  themeUI.updateBanner = updateBanner;
  themeUI.updateTitle = updateTitle;
  themeUI.updateBody = updateBody;
  themeUI.updateGo = updateGo;

  let micPlacement = 'none';
  let forceRemount = false; // 视口/形态变化时强制重挂内嵌按钮（由 onViewportChange 置位，ensureMicMounted 消费）

  function findInlineContainer() {
    return SEL ? SEL.findInlineContainerDetailed(document, window, { excludeEl: inlineBtn }).el : null;
  }

  function ensureMicMounted() {
    if (!document.documentElement.contains(host)) document.documentElement.appendChild(host);
    if (!document.head.contains(inlineStyle)) (document.head || document.documentElement).appendChild(inlineStyle);
    if (!forceRemount && micPlacement === 'inline' && inlineBtn.isConnected && inlineBtn.parentElement && inlineBtn.parentElement.id !== 'dsv-root') return;
    forceRemount = false;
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

  /* ---------- 视口 / 设备形态状态（手机 / 平板 / 折叠屏 / 桌面） ---------- */
  function mmMatches(query) {
    try { return !!(window.matchMedia && window.matchMedia(query).matches); }
    catch (e) { return false; } // 旧浏览器不支持某条媒体查询时按 false 处理
  }

  const viewState = {
    width: 0,
    height: 0,
    layout: 'expanded',
    formFactor: 'desktop',
    touch: false,
    orientation: 'landscape',
    foldableSeen: false,
  };

  function refreshLayoutState() {
    const prev = { width: viewState.width, height: viewState.height };
    const width = document.documentElement.clientWidth || window.innerWidth || 1;
    const height = document.documentElement.clientHeight || window.innerHeight || 1;
    const coarse = mmMatches('(pointer: coarse)');
    const anyFine = mmMatches('(any-pointer: fine)');
    const segments = (mmMatches('(horizontal-viewport-segments: 2)') || mmMatches('(vertical-viewport-segments: 2)')) ? 2 : 1;
    if (prev.width > 0 && LAY.isFoldTransition(prev, { width, height })) viewState.foldableSeen = true;
    const res = LAY.classifyFormFactor({
      width,
      height,
      coarse,
      anyFine,
      maxTouchPoints: navigator.maxTouchPoints || 0,
      segments,
      foldableSeen: viewState.foldableSeen,
    });
    viewState.width = width;
    viewState.height = height;
    viewState.layout = res.layout;
    viewState.formFactor = res.formFactor;
    viewState.touch = res.touch;
    viewState.orientation = res.orientation;
    try {
      host.dataset.form = res.formFactor;
      host.dataset.layout = res.layout;
      host.dataset.touch = res.touch ? '1' : '0';
    } catch (e) { /* ignore */ }
  }

  function currentMetrics() {
    return LAY.resolveMetrics({
      visualViewport: window.visualViewport || null,
      docWidth: document.documentElement.clientWidth || window.innerWidth || 1,
      docHeight: document.documentElement.clientHeight || window.innerHeight || 1,
    });
  }

  function updateAnchor() {
    refreshLayoutState();
    const ta = findEditable();
    const r = ta ? ta.getBoundingClientRect() : null;
    const m = currentMetrics();
    const stackW = stackEl.getBoundingClientRect().width || 300;
    const pos = LAY.computeStackAnchor({
      inputRect: r ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height } : null,
      layout: m.layout,
      view: m.view,
      stackWidth: stackW,
    });
    if (pos.mode === 'input') {
      stackEl.style.left = Math.round(pos.left) + 'px';
      stackEl.style.bottom = Math.round(pos.bottom) + 'px';
    } else {
      // 输入框不可用/未定位：清空内联锚点，交回 CSS 默认定位（断点 / safe-area 接管）
      stackEl.style.left = '';
      stackEl.style.bottom = '';
    }
  }

  /* ---------- 状态 & 工具 ---------- */
  const ui = {
    phase: 'idle',
    sessionActive: false,
    startedAt: 0,
    tickTimer: 0,
    toastTimer: 0,
    stream: null,
    liveText: '',
    lastPartialAt: 0,
    partialTimer: 0,
    startWatchdog: 0,
    slowTimer: 0,
    diagT0: 0,
    firstPartialLogged: false,
    authAutoOpened: false,
    prewarmAt: 0,
    composing: false,
    pendingLive: null,
  };

  // 时间线诊断日志：console 里搜 "[DeepSeek语音] diag" 可看 点击→各阶段→首字→收尾 的毫秒数（不含任何密钥）
  function diag(label, extra) {
    try {
      const ms = ui.diagT0 ? (Date.now() - ui.diagT0) + 'ms' : '';
      console.info(LOG + ' diag', label, ms, extra || '');
    } catch (e) { /* ignore */ }
  }

  // 预热：只叫醒 background SW 并创建 offscreen 文档（不碰麦克风、不录音）
  function prewarm() {
    const now = Date.now();
    if (now - ui.prewarmAt < 3000) return;
    ui.prewarmAt = now;
    try { chrome.runtime.sendMessage({ type: 'dsv:prewarm' }).catch(() => {}); } catch (e) { /* ignore */ }
  }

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

  const CAP_TEXT = {
    requesting: '正在听…',
    connecting: '正在听…',
    recording: '正在听…',
    stopping: '正在收尾识别…',
  };
  const CAP_SLOW_TEXT = {
    requesting: '正在启动麦克风…',
    connecting: '正在连接讯飞…',
  };

  function clearSlowHint() {
    clearTimeout(ui.slowTimer);
    ui.slowTimer = 0;
  }

  function showCapsule(phase) {
    updateAnchor();
    clearSlowHint();
    capEl.hidden = false;
    capEl.className = 'capsule' + (phase === 'requesting' || phase === 'connecting' ? ' connecting' : phase === 'recording' ? ' recording' : phase === 'stopping' ? ' stopping' : '');
    capStatus.textContent = CAP_TEXT[phase] || '';
    if (phase === 'requesting' || phase === 'connecting') capTime.textContent = '';
    capDone.disabled = phase !== 'recording';
    capDoneText.textContent = phase === 'stopping' ? '收尾中' : '完成';
    // 状态“正在听…”立刻显示；若启动/握手超过 900ms 还没进入录音，再换成具体阶段文案，避免只显示卡住不动
    if (phase === 'requesting' || phase === 'connecting') {
      ui.slowTimer = setTimeout(() => {
        ui.slowTimer = 0;
        if (capEl.hidden) return;
        if (ui.phase === 'requesting' || ui.phase === 'connecting') {
          capStatus.textContent = CAP_SLOW_TEXT[ui.phase] || CAP_TEXT[ui.phase] || '';
        }
      }, 900);
    }
  }

  function hideCapsule() {
    clearSlowHint();
    capEl.hidden = true;
    capEl.className = 'capsule';
  }

  function applyPhase(phase) {
    ui.phase = phase;
    for (const el of [micBtn, inlineBtn]) {
      el.classList.remove('recording', 'connecting', 'dsv-recording', 'dsv-connecting');
    }
    // 内嵌按钮用 dsv-* 类名（不依赖页面样式），兜底悬浮按钮用自身类名
    if (phase === 'requesting' || phase === 'connecting' || phase === 'stopping') {
      if (micPlacement === 'inline') inlineBtn.classList.add('dsv-connecting');
      else micBtn.classList.add('connecting');
    } else if (phase === 'recording') {
      if (micPlacement === 'inline') inlineBtn.classList.add('dsv-recording');
      else micBtn.classList.add('recording');
    }
    const tip = phase === 'recording'
      ? '正在听… 点击结束（Alt+M）'
      : (phase === 'requesting' || phase === 'connecting')
        ? '正在启动… 点击取消（Alt+M）'
        : phase === 'stopping'
          ? '正在收尾识别…'
          : 'DeepSeek 语音输入（Alt+M 开始/结束，右键设置）';
    inlineBtn.title = tip;
    micBtn.title = tip;
    if (phase === 'idle') stopTick();
  }

  /* ---------- 设置面板 ---------- */
  function renderMicPerm(state) {
    permRow.classList.remove('granted', 'warn', 'denied');
    if (state === 'granted') {
      permRow.classList.add('granted');
      permText.textContent = '麦克风已授权，可直接点麦克风使用';
      btnAuth.textContent = '设置页';
    } else if (state === 'denied') {
      permRow.classList.add('denied');
      permText.textContent = '麦克风权限已被拒绝：请到设置页重新授权';
      btnAuth.textContent = '去授权';
    } else if (state === 'prompt') {
      permRow.classList.add('warn');
      permText.textContent = '尚未授权麦克风：首次使用需到设置页点「授权麦克风」';
      btnAuth.textContent = '去授权';
    } else {
      permRow.classList.add('warn');
      permText.textContent = '麦克风权限未知：首次使用请先到设置页授权麦克风';
      btnAuth.textContent = '去授权';
    }
  }

  function refreshMicPermission() {
    permRow.classList.remove('granted', 'warn', 'denied');
    permText.textContent = '麦克风权限：检测中…';
    btnAuth.textContent = '去授权';
    try {
      chrome.runtime.sendMessage({ type: 'dsv:micStatus' })
        .then((r) => renderMicPerm(r && r.state ? r.state : 'unknown'))
        .catch(() => renderMicPerm('unknown'));
    } catch (e) { renderMicPerm('unknown'); }
  }

  /* ---------- 密钥框显示 / 隐藏切换（password ↔ text，关闭/保存/重开重置为遮蔽） ---------- */
  const secretToggles = [
    { btn: pwAppId, input: inAppId },
    { btn: pwApiKey, input: inApiKey },
    { btn: pwApiSecret, input: inApiSecret },
  ];

  function syncToggleBtn(pair) {
    const show = pair.input.type === 'text';
    pair.btn.textContent = show ? '隐藏' : '显示';
    pair.btn.setAttribute('aria-label', show ? '隐藏' : '显示');
  }

  function bindSecretToggles() {
    for (const pair of secretToggles) {
      pair.btn.addEventListener('click', () => {
        pair.input.type = pair.input.type === 'password' ? 'text' : 'password';
        syncToggleBtn(pair);
      });
    }
  }

  function resetSecretToggles() {
    for (const pair of secretToggles) {
      pair.input.type = 'password';
      syncToggleBtn(pair);
    }
  }

  function openSettings(focusFirst) {
    updateAnchor();
    panel.hidden = false;
    inAppId.value = config.appId || '';
    inApiKey.value = config.apiKey || '';
    inApiSecret.value = config.apiSecret || '';
    inLang.value = config.language || 'zh_cn';
    inEos.value = String(config.eos || 3000);
    inAutoSend.checked = !!config.autoSend;
    inTheme.value = DSV.normalizeTheme(config.theme);
    inUpdateCheck.checked = !!config.updateCheck;
    resetSecretToggles();
    testResult.hidden = true;
    testResult.className = 'test-result';
    refreshMicPermission();
    if (focusFirst) setTimeout(() => { try { inAppId.focus(); } catch (e) { /* ignore */ } }, 30);
  }

  function closeSettings() {
    resetSecretToggles();
    panel.hidden = true;
    // 未保存关闭面板：主题预览恢复为已保存的 config.theme
    applyTheme();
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
      theme: DSV.normalizeTheme(inTheme.value),
      updateCheck: !!inUpdateCheck.checked,
    };
  }

  /* ---------- 实时流写输入框 ---------- */
  function setTextareaValue(el, next, caret) {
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
      return { el, start: s, end: e, before: v.slice(0, s), after: v.slice(e), expected: v };
    }
    return { el, plain: true };
  }

  function writeStream(st, text) {
    const next = st.before + text + st.after;
    setTextareaValue(st.el, next, st.start + text.length);
    st.expected = next;
  }

  function applyLiveText(text) {
    let st = ui.stream;
    if (!st || st.plain) return;
    // 输入框被替换（如切换对话）/ 用户中途改过内容：以当前输入框与当前光标重新取基准，避免覆盖用户新输入、避免写到已脱离的旧节点
    if (!st.el.isConnected || st.el.value !== st.expected) {
      const next = captureStreamTarget();
      ui.stream = next;
      st = next;
      if (!st || st.plain) return;
    }
    try { writeStream(st, text); } catch (e) { console.warn(LOG, '实时写入输入框失败', e); }
  }

  function restoreStreamBase() {
    const st = ui.stream;
    ui.stream = null;
    if (!st || st.plain) return;
    if (!st.el.isConnected) return;
    if (st.el.value !== st.expected) return; // 用户已经改过内容：不还原，免得把用户新输入也抹掉
    try { setTextareaValue(st.el, st.before + st.after, st.start); } catch (e) { /* ignore */ }
  }

  function commitFinalText(text) {
    let st = ui.stream;
    ui.stream = null;
    if (st && !st.plain) {
      if (!st.el.isConnected || st.el.value !== st.expected) st = null; // 输入框变了：改走当前输入框 / 光标兜底
      else {
        try {
          st.el.focus();
          writeStream(st, text);
          if (st.el.value === st.expected) return { ok: true, target: st.el };
          return { ok: false, target: st.el };
        } catch (e) {
          console.warn(LOG, '写入输入框失败，走兜底', e);
        }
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

  /**
   * 自动发送：派发回车后检查输入框是否真的被页面清空/移除文字。
   * 只有确认已发送才提示“已填入并发送”；否则（例如页面忽略了非受信按键）如实降级为“请手动发送”。
   */
  function autoSendAndReport(target, text) {
    const fallback = () => showToast('已填入输入框', '未能确认自动发送，请手动按回车发送：' + shorten(text), 'warn', 5500);
    if (!target || !target.isConnected) { fallback(); return; }
    try {
      target.focus();
      const keyInit = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true, composed: true };
      target.dispatchEvent(new KeyboardEvent('keydown', keyInit));
      target.dispatchEvent(new KeyboardEvent('keypress', keyInit));
      target.dispatchEvent(new KeyboardEvent('keyup', keyInit));
    } catch (e) { console.warn(LOG, '自动发送失败', e); }
    const probe = text.slice(0, Math.min(8, text.length));
    setTimeout(() => {
      const sent = !target.isConnected || target.value.trim() === '' || (probe.length > 0 && !target.value.includes(probe));
      if (sent) showToast('已填入并发送', shorten(text), 'ok', 1800);
      else fallback();
    }, 350);
  }

  function clearWatchdog() {
    if (ui.startWatchdog) { clearTimeout(ui.startWatchdog); ui.startWatchdog = 0; }
  }

  // 分阶段看门狗：启动/握手阶段各自最多 10 秒没有推进就收尾提示（录音阶段不设总超时，由 55s 上限/用户操作控制）
  function armWatchdog(ms) {
    clearWatchdog();
    ui.startWatchdog = setTimeout(() => {
      ui.startWatchdog = 0;
      if (!ui.sessionActive) return;
      if (ui.phase === 'idle' || ui.phase === 'requesting' || ui.phase === 'connecting') {
        ui.sessionActive = false;
        try { chrome.runtime.sendMessage({ type: 'dsv:cancel' }).catch(() => {}); } catch (e) { /* ignore */ }
        restoreStreamBase(); hideCapsule(); stopTick(); applyPhase('idle');
        showToast('启动超时', '扩展后台没有响应，请刷新 DeepSeek 页面后重试', 'error', 6000);
      }
    }, ms);
  }

  /* ---------- 会话控制（消息中转到 offscreen） ---------- */
  function startSession() {
    if (ui.sessionActive) return; // 已在启动 / 录音 / 收尾中，忽略连点，避免重复开启会话
    if (!DSV.configReady(config)) {
      openSettings(true);
      showToast('还没填写讯飞密钥', '请先在设置里填入 AppID、APIKey、APISecret，再点麦克风', 'warn', 6000);
      return;
    }
    ui.liveText = '';
    ui.lastPartialAt = 0;
    ui.pendingLive = null;
    ui.firstPartialLogged = false;
    clearTimeout(ui.partialTimer);
    ui.partialTimer = 0;
    const st = captureStreamTarget();
    ui.stream = st;
    if (st && !st.plain) { try { st.el.focus(); } catch (e) { /* ignore */ } }

    ui.sessionActive = true;
    ui.diagT0 = Date.now();
    diag('click');
    // 点击立即进入“正在听…”状态并显示声波胶囊，不等后台/麦克风回调
    applyPhase('requesting');
    showCapsule('requesting');
    armWatchdog(10000);
    chrome.runtime.sendMessage({ type: 'dsv:start', config })
      .catch((e) => {
        console.warn(LOG, '通知后台失败', e);
        handleEvent('onError', { message: '扩展后台通信失败：' + (e && e.message || e) });
      });
  }

  function stopSession() {
    chrome.runtime.sendMessage({ type: 'dsv:stop' }).catch(() => {});
  }

  function cancelSession() {
    chrome.runtime.sendMessage({ type: 'dsv:cancel' }).catch(() => {});
  }

  function cleanupSessionRef() {
    if (ui.phase === 'idle') ui.sessionActive = false;
  }

  function handleEvent(event, payload) {
    payload = payload || {};
    const evtOff = (typeof payload.t === 'number' && ui.diagT0) ? ('offscreenAt=' + (payload.t - ui.diagT0) + 'ms') : '';
    switch (event) {
      case 'onState': {
        const phase = payload.phase;
        diag('onState:' + phase, evtOff);
        if (phase === 'requesting' || phase === 'connecting') armWatchdog(10000);
        else clearWatchdog();
        applyPhase(phase);
        if (phase === 'idle') ui.sessionActive = false;
        if (phase === 'recording') ui.authAutoOpened = false;
        if (phase === 'requesting' || phase === 'connecting') showCapsule(phase);
        else if (phase === 'recording') { showCapsule('recording'); startTick(); }
        else if (phase === 'stopping') { showCapsule('stopping'); stopTick(); }
        break;
      }
      case 'onPartial': {
        const text = payload.text || '';
        if (!ui.firstPartialLogged) { ui.firstPartialLogged = true; diag('onPartial(first)', evtOff); }
        ui.liveText = text;
        const now = Date.now();
        if (ui.partialTimer) { clearTimeout(ui.partialTimer); ui.partialTimer = 0; }
        const wait = Math.max(0, 80 - (now - ui.lastPartialAt));
        const flush = () => {
          ui.partialTimer = 0;
          ui.lastPartialAt = Date.now();
          if (ui.composing) { ui.pendingLive = ui.liveText; return; } // IME 组合输入期间先不写，等 compositionend
          applyLiveText(ui.liveText);
        };
        if (wait === 0) flush();
        else ui.partialTimer = setTimeout(flush, wait);
        break;
      }
      case 'onFinal': {
        clearTimeout(ui.partialTimer); ui.partialTimer = 0;
        clearWatchdog();
        ui.sessionActive = false;
        ui.pendingLive = null;
        diag('onFinal', evtOff);
        const text = payload.text || '';
        const inserted = commitFinalText(text);
        hideCapsule(); stopTick(); applyPhase('idle');
        if (inserted.ok) {
          if (config.autoSend) {
            // 不立刻谎报“已发送”：先派发回车，稍后检查输入框是否真的被清空，再决定提示文案
            setTimeout(() => autoSendAndReport(inserted.target, text), 200);
          } else {
            showToast('已填入输入框', shorten(text) + '（可修改后按回车发送）', 'ok', 1800);
          }
        } else {
          copyToClipboard(text).then((copied) => {
            if (copied) showToast('识别完成，已复制到剪贴板', '没定位到 DeepSeek 输入框，请按 Ctrl+V 粘贴：' + shorten(text), 'warn', 7000);
            else showToast('识别完成，但没能写入输入框', '请手动复制：' + text, 'warn', 10000);
          });
        }
        break;
      }
      case 'onEmpty': {
        clearTimeout(ui.partialTimer); ui.partialTimer = 0;
        clearWatchdog();
        ui.sessionActive = false;
        ui.pendingLive = null;
        diag('onEmpty', evtOff);
        restoreStreamBase(); hideCapsule(); stopTick(); applyPhase('idle');
        if (payload.reason === 'success') showToast('没有听到有效语音', '可能声音太小或还没开始说话，请再试一次', 'warn', 4000);
        else showToast('没有识别到文字', '请再说一次试试', 'warn', 4000);
        break;
      }
      case 'onError': {
        clearTimeout(ui.partialTimer); ui.partialTimer = 0;
        clearWatchdog();
        ui.sessionActive = false;
        ui.pendingLive = null;
        diag('onError', 'code=' + (payload.code || '') + ' ' + evtOff);
        restoreStreamBase(); hideCapsule(); stopTick(); applyPhase('idle');
        if (payload.code === 'mic-permission') {
          // 扩展源的麦克风权限只能先在可见的扩展设置页授权一次：给出专门引导，并自动打开设置页（每次加载只自动弹一次）
          if (!ui.authAutoOpened) {
            ui.authAutoOpened = true;
            try { chrome.runtime.sendMessage({ type: 'dsv:openOptions' }).catch(() => {}); } catch (e) { /* ignore */ }
            showToast('需要先授权麦克风', '已为你打开扩展设置页：请点页面顶部的「授权麦克风」并选择「允许」，然后回到本页再点麦克风（只需授权一次）。', 'error', 12000);
          } else {
            showToast('需要先授权麦克风', '请到扩展设置页（或右键麦克风 → 设置 → 去授权）点「授权麦克风」并选择「允许」，然后回来再点麦克风（只需授权一次）。', 'error', 10000);
          }
        } else {
          showToast('识别出错', payload.message || '未知错误', 'error', 9000);
        }
        if (!panel.hidden) refreshMicPermission();
        break;
      }
      case 'onCancelled': {
        clearTimeout(ui.partialTimer); ui.partialTimer = 0;
        clearWatchdog();
        ui.sessionActive = false;
        ui.pendingLive = null;
        diag('onCancelled', evtOff);
        restoreStreamBase(); hideCapsule(); stopTick(); applyPhase('idle');
        showToast('已取消', '', '', 1200);
        break;
      }
    }
  }

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === 'content:event') handleEvent(msg.event, msg.payload);
  });

  function onMicClick() {
    if (ui.phase === 'idle') startSession();
    else if (ui.phase === 'recording') stopSession();
    else if (ui.phase === 'requesting' || ui.phase === 'connecting') cancelSession();
    else if (ui.phase === 'stopping') showToast('正在收尾识别…', '马上就好', 'working', 1200);
    cleanupSessionRef();
  }

  /* ---------- 事件绑定 ---------- */
  let suppressClickUntil = 0;

  // 长按（触屏 / 触控笔）打开或收起设置；长按后短暂抑制合成 click，避免误触发麦克风
  function bindLongPress(el, fn) {
    let lpTimer = 0;
    let startX = 0;
    let startY = 0;
    const clear = () => { if (lpTimer) { clearTimeout(lpTimer); lpTimer = 0; } };
    el.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch' && e.pointerType !== 'pen') return;
      startX = e.clientX;
      startY = e.clientY;
      clear();
      lpTimer = setTimeout(() => {
        lpTimer = 0;
        suppressClickUntil = Date.now() + 700;
        try { fn(); } catch (err) { /* ignore */ }
      }, 550);
    });
    el.addEventListener('pointermove', (e) => {
      if (Math.abs(e.clientX - startX) > 10 || Math.abs(e.clientY - startY) > 10) clear();
    });
    el.addEventListener('pointerup', clear);
    el.addEventListener('pointercancel', clear);
    el.addEventListener('pointerleave', clear);
  }

  inlineBtn.addEventListener('click', (e) => {
    if (Date.now() < suppressClickUntil) { e.preventDefault(); e.stopPropagation(); return; }
    e.preventDefault();
    e.stopPropagation();
    onMicClick();
  });
  inlineBtn.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (panel.hidden) openSettings(!viewState.touch); else closeSettings();
  });
  inlineBtn.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); onMicClick(); }
  });
  micBtn.addEventListener('click', (e) => {
    if (Date.now() < suppressClickUntil) { e.preventDefault(); e.stopPropagation(); return; }
    e.preventDefault();
    onMicClick();
  });
  micBtn.addEventListener('contextmenu', (e) => { e.preventDefault(); if (panel.hidden) openSettings(!viewState.touch); else closeSettings(); });
  gearBtn.addEventListener('click', (e) => { e.stopPropagation(); if (panel.hidden) openSettings(!viewState.touch); else closeSettings(); });

  bindLongPress(inlineBtn, () => { if (panel.hidden) openSettings(false); else closeSettings(); });
  bindLongPress(micBtn, () => { if (panel.hidden) openSettings(false); else closeSettings(); });

  capCancel.addEventListener('click', (e) => {
    e.stopPropagation();
    cancelSession();
    cleanupSessionRef();
  });
  capDone.addEventListener('click', (e) => {
    e.stopPropagation();
    if (ui.phase !== 'recording') return;
    stopSession();
    cleanupSessionRef();
  });
  capGear.addEventListener('click', (e) => {
    e.stopPropagation();
    if (panel.hidden) openSettings(!viewState.touch); else closeSettings();
  });
  // 面板权限行的「去授权 / 设置页」：打开扩展设置页（可见页才能弹麦克风授权提示）
  btnAuth.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    try { chrome.runtime.sendMessage({ type: 'dsv:openOptions' }).catch(() => {}); } catch (err) { /* ignore */ }
  });

  bindSecretToggles();

  // 主题下拉：选择时实时预览（未保存关闭面板时由 closeSettings 恢复为已保存配置）
  inTheme.addEventListener('change', () => {
    const preview = DSV.resolveTheme(inTheme.value, systemDark);
    stackEl.dataset.theme = preview;
    inlineBtn.classList.remove('dsv-theme-light', 'dsv-theme-dark');
    inlineBtn.classList.add(preview === 'dark' ? 'dsv-theme-dark' : 'dsv-theme-light');
  });

  // 更新横幅：本次忽略（记下 ignoredSha）/ 不再提示（关闭每日检查）
  updateIgnore.addEventListener('click', () => {
    if (!updateState || !updateState.sha) return;
    const next = Object.assign({}, updateState, { available: false, ignoredSha: updateState.sha });
    updateState = next;
    chrome.storage.local.set({ [DSV.UPDATE_STATE_KEY]: next }).catch(() => {});
    renderUpdateBanner();
  });
  updateDisable.addEventListener('click', () => {
    saveConfig({ updateCheck: false }).catch(() => {});
    renderUpdateBanner();
  });

  // 预热：鼠标移到麦克风上 / 按下 / 输入框聚焦时提前叫醒后台与 offscreen（不碰麦克风）
  inlineBtn.addEventListener('pointerenter', prewarm);
  inlineBtn.addEventListener('pointerdown', prewarm);
  micBtn.addEventListener('pointerenter', prewarm);
  document.addEventListener('focusin', (e) => {
    const t = e.target;
    if (!t || !t.tagName) return;
    if (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT' || t.isContentEditable) prewarm();
  }, true);

  btnSave.addEventListener('click', () => {
    const draft = readPanelConfig();
    if (!DSV.configReady(draft)) {
      showToast('保存失败', 'AppID、APIKey、APISecret 三项都要填', 'error', 4500);
      return;
    }
    saveConfig(draft).then(() => {
      closeSettings();
      showToast('设置已保存', '现在点输入框里的麦克风就能说话了（Alt+M 也可以）', 'ok', 2600);
    }).catch((e) => {
      showToast('保存失败', '写入本地存储失败：' + (e && e.message || e), 'error', 4500);
    });
  });

  btnTest.addEventListener('click', async () => {
    const draft = readPanelConfig();
    if (!DSV.configReady(draft)) {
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
    try {
      const r = await chrome.runtime.sendMessage({ type: 'dsv:test', config: draft });
      testResult.className = 'test-result ' + (r && r.ok ? 'ok' : 'error');
      testResult.textContent = (r && r.text) || '测试失败';
    } catch (e) {
      testResult.className = 'test-result error';
      testResult.textContent = '测试请求失败：' + (e && e.message || e);
    }
    btnTest.disabled = false;
    btnTest.textContent = oldText;
  });

  document.addEventListener('mousedown', (e) => {
    if (panel.hidden) return;
    const path = e.composedPath ? e.composedPath() : [];
    if (!path.includes(host) && e.target !== inlineBtn) closeSettings();
  }, true);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!panel.hidden) { closeSettings(); return; }
      if (!capEl.hidden) { cancelSession(); cleanupSessionRef(); return; }
    }
    if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && (e.code === 'KeyM' || e.key === 'm' || e.key === 'M')) {
      e.preventDefault();
      e.stopPropagation();
      onMicClick();
    }
  }, true);

  /* ---------- 视口变化 / 横竖屏 / 软键盘 / 折叠屏重排 ---------- */
  let viewportRaf = 0;
  function onViewportChange() {
    if (viewportRaf) return;
    const run = () => {
      viewportRaf = 0;
      const prevKey = viewState.layout + '|' + viewState.formFactor;
      const prevWidth = viewState.width;
      refreshLayoutState();
      const nextKey = viewState.layout + '|' + viewState.formFactor;
      if (nextKey !== prevKey || Math.abs(viewState.width - prevWidth) >= 48) forceRemount = true;
      ensureMicMounted();
      updateAnchor();
    };
    if (typeof requestAnimationFrame === 'function') viewportRaf = requestAnimationFrame(run);
    else { viewportRaf = 1; setTimeout(run, 16); }
  }

  window.addEventListener('resize', onViewportChange);
  window.addEventListener('orientationchange', onViewportChange);
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', onViewportChange, { passive: true });
    window.visualViewport.addEventListener('scroll', onViewportChange, { passive: true });
  }
  try {
    if (typeof ResizeObserver !== 'undefined') {
      const vpObserver = new ResizeObserver(onViewportChange);
      vpObserver.observe(document.documentElement);
    }
  } catch (e) { /* ignore */ }

  // 页面被卸载/刷新/进入后台缓存（pagehide）时：若还在录音则立刻取消会话，释放麦克风与讯飞连接；
  // 同时清理兜底定时器与全部观察器，避免 bfcache 恢复后旧回调引用已脱离的节点
  window.addEventListener('pagehide', () => {
    if (ui.sessionActive || ui.phase !== 'idle') {
      try { chrome.runtime.sendMessage({ type: 'dsv:cancel' }).catch(() => {}); } catch (e) { /* ignore */ }
    }
    stopFallbackTimer();
    if (mo) { try { mo.disconnect(); } catch (e) { /* ignore */ } }
    detachEditableObservers();
    if (moDebounce) { clearTimeout(moDebounce); moDebounce = 0; }
    if (refreshRaf) {
      if (refreshRaf !== 1 && typeof cancelAnimationFrame === 'function') {
        try { cancelAnimationFrame(refreshRaf); } catch (e) { /* ignore */ }
      }
      refreshRaf = 0;
    }
  });

  // bfcache 恢复（pageshow persisted）或页面重新可见时：重新挂载、重绑观察目标并武装兜底定时器
  window.addEventListener('pageshow', (ev) => {
    if (ev.persisted || document.visibilityState === 'visible') {
      ensureMicMounted();
      bindEditableObservers();
      updateAnchor();
      armFallbackTimer();
    }
  });

  // IME 组合输入期间不写入实时文字，等 compositionend 再补写，避免打断中文输入法
  document.addEventListener('compositionstart', () => { ui.composing = true; }, true);
  document.addEventListener('compositionend', () => {
    ui.composing = false;
    if (ui.pendingLive !== null) {
      const t = ui.pendingLive;
      ui.pendingLive = null;
      if (ui.sessionActive || ui.phase !== 'idle') applyLiveText(t);
    }
  }, true);

  /* ---------- 配置 / 更新状态变化即时生效 ---------- */
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes[DSV.CFG_KEY]) {
      const next = changes[DSV.CFG_KEY].newValue;
      // 支持整个键被删除/重置（newValue === undefined）时回到默认配置
      config = Object.assign({}, DSV.DEFAULT_CONFIG, (next && typeof next === 'object') ? next : {});
      applyTheme();
      renderUpdateBanner();
      if (!panel.hidden) openSettings(false);
    }
    if (changes[DSV.UPDATE_STATE_KEY]) {
      updateState = changes[DSV.UPDATE_STATE_KEY].newValue || null;
      renderUpdateBanner();
    }
  });

  /* ---------- 位置跟随：事件驱动（MO / RO / IO / resize）+ 5s 低频兜底，rAF 合并 ---------- */
  let fallbackTimer = 0;
  let refreshRaf = 0;
  let moDebounce = 0;
  let editableNode = null;
  let editableRO = null;
  let editableIO = null;
  let inView = true;

  // rAF 合并刷新：回调内才做 ensureMicMounted / updateAnchor，避免每次 mutation 强制同步布局
  function scheduleRefresh() {
    if (refreshRaf) return;
    const run = () => {
      refreshRaf = 0;
      if (document.visibilityState === 'hidden') return;
      ensureMicMounted();
      updateAnchor();
    };
    if (typeof requestAnimationFrame === 'function') refreshRaf = requestAnimationFrame(run);
    else { refreshRaf = 1; setTimeout(run, 16); }
  }

  function detachEditableObservers() {
    if (editableRO) { try { editableRO.disconnect(); } catch (e) { /* ignore */ } editableRO = null; }
    if (editableIO) { try { editableIO.disconnect(); } catch (e) { /* ignore */ } editableIO = null; }
    editableNode = null;
  }

  // 输入框节点变化时 disconnect 旧目标、observe 新目标；节点未变不重复绑定
  function bindEditableObservers() {
    const ta = findEditable();
    if (ta === editableNode) return;
    detachEditableObservers();
    if (!ta) return;
    editableNode = ta;
    try {
      if (typeof ResizeObserver !== 'undefined') {
        editableRO = new ResizeObserver(() => scheduleRefresh());
        editableRO.observe(ta);
      }
    } catch (e) { /* ignore */ }
    try {
      if (typeof IntersectionObserver !== 'undefined') {
        editableIO = new IntersectionObserver((entries) => {
          for (const en of entries) { if (en.target === editableNode) inView = en.isIntersecting; }
          scheduleRefresh();
        }, {});
        editableIO.observe(ta);
      }
    } catch (e) { /* ignore */ }
  }

  // SPA 重挂载检查：#dsv-root 被移除、内嵌麦克风被移除、输入框被替换 → 重挂并重新绑定观察目标
  function structuralCheck() {
    if (!document.documentElement.contains(host)) ensureMicMounted();
    if (micPlacement === 'inline' && !inlineBtn.isConnected) ensureMicMounted();
    bindEditableObservers();
    scheduleRefresh();
  }

  function armFallbackTimer() {
    if (fallbackTimer || document.visibilityState === 'hidden') return;
    fallbackTimer = setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      ensureMicMounted();
      bindEditableObservers();
      updateAnchor();
    }, 5000);
  }

  function stopFallbackTimer() {
    if (fallbackTimer) { clearInterval(fallbackTimer); fallbackTimer = 0; }
  }

  // MutationObserver：document.body/documentElement 子树 childList 变更，120ms 防抖后轻量检查并调度 rAF；
  // mutation 回调本身不读布局、不直接跑探针
  let mo = null;
  try {
    mo = new MutationObserver(() => {
      if (moDebounce) return;
      moDebounce = setTimeout(() => { moDebounce = 0; structuralCheck(); }, 120);
    });
    mo.observe(document.documentElement, { childList: true, subtree: true });
  } catch (e) { /* ignore */ }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      stopFallbackTimer();
    } else {
      ensureMicMounted();
      bindEditableObservers();
      updateAnchor();
      armFallbackTimer();
    }
  });

  window.addEventListener('resize', () => scheduleRefresh(), { passive: true });

  /* ---------- 挂载 & 首次主动刷新（不等兜底定时器） ---------- */
  refreshLayoutState();
  document.documentElement.appendChild(host);
  ensureMicMounted();
  bindEditableObservers();
  updateAnchor();
  initThemeMedia();
  applyTheme();
  loadUpdateState().then(() => renderUpdateBanner()).catch(() => {});
  prewarm(); // 页面加载即预热 background SW 与 offscreen 文档（不碰麦克风）
  armFallbackTimer();

  // 仅本地测试页（127.0.0.1 / localhost）暴露只读测试钩子，便于 e2e 在 closed Shadow DOM 下读取 UI 状态；
  // 正式站点 chat.deepseek.com 永不挂载任何调试入口。
  if (location.hostname === '127.0.0.1' || location.hostname === 'localhost') {
    const hookState = () => {
      const inp = document.getElementById('fake-input') || findEditable();
      const fv = inp ? (inp.value !== undefined ? inp.value : inp.textContent) : '';
      const im = document.getElementById('dsv-inline-mic');
      return {
        placement: micPlacement,
        inlineMicExists: !!im && im.isConnected,
        inlineMicParentId: im && im.parentElement ? im.parentElement.id : '',
        inlineMicClass: im ? (im.className || '').split(/\s+/).filter((c) => c && !/^dsv-theme-/.test(c)).join(' ') : '',
        capsuleHidden: capEl.hidden,
        capsuleClass: capEl.className,
        capStatus: capStatus.textContent,
        capTime: capTime.textContent,
        capDoneDisabled: capDone.disabled,
        toastHidden: toastEl.hidden,
        toastClass: toastEl.className,
        toastTitle: toastTitle.textContent,
        toastBody: toastBody.textContent,
        panelHidden: panel.hidden,
        permText: permText.textContent,
        permBtnText: btnAuth.textContent,
        permClass: permRow.className,
        themePref: DSV.normalizeTheme(config.theme),
        resolvedTheme: resolvedTheme(),
        stackTheme: stackEl.dataset.theme || '',
        inlineThemeClass: (inlineBtn.className.match(/dsv-theme-(light|dark)/) || [])[1] || '',
        updateBannerHidden: updateBanner.hidden,
        updateBannerClass: updateBanner.className,
        updateTitle: updateTitle.textContent,
        updateBody: updateBody.textContent,
        updateGoHref: updateGo.href,
        updateCheck: !!config.updateCheck,
        // panelValues 只回传非敏感字段；密钥明文绝不进入测试桥回包，可还原信息仅留类型/长度/是否已填
        panelValues: {
          appId: inAppId.value,
          lang: inLang.value,
          eos: inEos.value,
          autoSend: inAutoSend.checked,
          theme: inTheme.value,
          updateCheck: inUpdateCheck.checked,
        },
        secretFields: {
          appIdType: inAppId.type,
          apiKeyType: inApiKey.type,
          apiSecretType: inApiSecret.type,
          apiKeyLength: inApiKey.value.length,
          apiSecretLength: inApiSecret.value.length,
          apiKeyFilled: inApiKey.value.length > 0,
          apiSecretFilled: inApiSecret.value.length > 0,
        },
        testResult: testResult.textContent,
        inputValue: fv,
        selectionStart: inp && typeof inp.selectionStart === 'number' ? inp.selectionStart : -1,
        selectionEnd: inp && typeof inp.selectionEnd === 'number' ? inp.selectionEnd : -1,
        phase: ui.phase,
        sessionActive: ui.sessionActive,
        layout: viewState.layout,
        formFactor: viewState.formFactor,
        touch: viewState.touch,
        orientation: viewState.orientation,
        foldableSeen: viewState.foldableSeen,
        stackLeft: stackEl.style.left || '',
        stackBottom: stackEl.style.bottom || '',
        viewport: (() => {
          const v = currentMetrics().view;
          return { left: v.left, top: v.top, width: v.width, height: v.height };
        })(),
        inlineMicRect: (() => {
          try {
            const q = inlineBtn.getBoundingClientRect();
            return { left: q.left, top: q.top, right: q.right, bottom: q.bottom, width: q.width, height: q.height };
          } catch (e) { return null; }
        })(),
        at: Date.now(),
      };
    };
    const hookRect = (id) => {
      let el = null;
      if (id === 'mic') {
        el = (inlineBtn.isConnected && inlineBtn.getBoundingClientRect().width > 0) ? inlineBtn : micBtn;
      } else el = shadow.getElementById ? shadow.getElementById(id) : shadow.querySelector('#' + id);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), left: r.left, top: r.top, w: r.width, h: r.height };
    };
    // content script 运行在隔离世界，页面读不到这里的 window 属性：用 window.postMessage 做只读查询桥
    window.addEventListener('message', (ev) => {
      if (ev.source !== window) return;
      const d = ev.data;
      if (!d || d.__dsvTestReq !== true || typeof d.id !== 'number') return;
      let result = null;
      let error = null;
      try {
        if (d.cmd === 'state') result = hookState();
        else if (d.cmd === 'rect') result = hookRect(d.arg);
        else if (d.cmd === 'q') {
          const el = shadow.querySelector(d.arg);
          result = el ? (d.prop ? el[d.prop] : el.textContent) : null;
        } else if (d.cmd === 'attr') {
          const el = shadow.querySelector(d.arg);
          result = el ? el.getAttribute(d.name) : null;
        } else if (d.cmd === 'set') {
          // 仅本地测试桥：设置非敏感控件（下拉/复选框）并派发 change；不涉及密钥字段
          const el = shadow.querySelector(d.arg.sel);
          if (el) {
            if (el.tagName === 'SELECT') { el.value = d.arg.value; el.dispatchEvent(new Event('change', { bubbles: true })); }
            else if (el.type === 'checkbox') { el.checked = !!d.arg.value; el.dispatchEvent(new Event('change', { bubbles: true })); }
            result = true;
          } else result = false;
        }
      } catch (e) { error = String((e && e.message) || e); }
      try { window.postMessage({ __dsvTestRes: true, id: d.id, result, error }, '*'); } catch (e) { /* ignore */ }
    });
    window.__dsvTestBridgeReady = true;
  }

  console.info(`${LOG} v${DSV.VERSION} 已加载（讯飞语音听写流式版 · 内嵌式输入界面）`);
}

init().catch((e) => console.error(LOG, '初始化失败', e));
