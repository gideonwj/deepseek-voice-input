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
 * options 设置页：读写 chrome.storage.local（键名 dsv_config_v1），
 * 测试连接经 background → offscreen 文档完成。密钥不写日志、不回显到页面之外。
 * ===================================================================== */
'use strict';

const DSV = self.DSV;

const $ = (id) => document.getElementById(id);
const inAppId = $('in-appid');
const inApiKey = $('in-apikey');
const inApiSecret = $('in-apisecret');
const inLang = $('in-lang');
const inEos = $('in-eos');
const inAutoSend = $('in-autosend');
const inTheme = $('in-theme');
const inUpdateCheck = $('in-update-check');
const btnTest = $('btn-test');
const btnSave = $('btn-save');
const btnUpdateCheck = $('btn-update-check');
const testResult = $('test-result');
const saveTip = $('save-tip');
const micStatusEl = $('mic-status');
const micDesc = $('mic-desc');
const micTip = $('mic-tip');
const btnMicAuth = $('btn-mic-auth');
const updateStatus = $('update-status');
const updateBanner = $('update-banner');
const updateTitle = $('update-title');
const updateBody = $('update-body');
const updateGo = $('update-go');
const updateIgnore = $('update-ignore');
const updateDisable = $('update-disable');

let config = Object.assign({}, DSV.DEFAULT_CONFIG);
let updateState = null;
let systemDark = false;
let darkMql = null;

function systemDarkNow() {
  try { return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches); }
  catch (e) { return false; }
}

function applyTheme() {
  const resolved = DSV.resolveTheme(config.theme, systemDark);
  document.documentElement.dataset.theme = resolved;
}

function renderUpdateBanner() {
  const st = updateState;
  const show = !!(config.updateCheck && st && st.available && st.sha && st.ignoredSha !== st.sha);
  updateBanner.hidden = !show;
  if (show) {
    updateTitle.textContent = st.version ? ('发现新版本 v' + st.version) : '发现新版本';
    updateBody.textContent = st.message || '';
    updateGo.href = st.url || DSV.REPO_URL;
  }
}

async function loadUpdateState() {
  try {
    const got = await chrome.storage.local.get(DSV.UPDATE_STATE_KEY);
    updateState = (got && got[DSV.UPDATE_STATE_KEY]) || null;
  } catch (e) { updateState = null; }
}

/* ---------- 第一步：授权麦克风 ----------
 * MV3 的 offscreen 文档不能弹出权限提示；只有在可见的扩展页面（本页）用一次 getUserMedia，
 * 浏览器才会弹出「允许使用麦克风」的提示。授权后本扩展源（chrome-extension://<id>）与 offscreen 共用该权限。 */
let micPermStatus = null;

async function queryMicState() {
  try {
    if (navigator.permissions && typeof navigator.permissions.query === 'function') {
      const st = await navigator.permissions.query({ name: 'microphone' });
      if (!micPermStatus) {
        micPermStatus = st;
        try { st.onchange = () => renderMicState(st.state); } catch (e) { /* ignore */ }
      }
      return (st && st.state) || 'unknown';
    }
  } catch (e) { /* 浏览器不支持查询麦克风权限时保持 unknown */ }
  return 'unknown';
}

function renderMicState(state) {
  micStatusEl.classList.remove('ok', 'warn', 'err');
  if (state === 'granted') {
    micStatusEl.textContent = '已授权';
    micStatusEl.classList.add('ok');
    micDesc.textContent = '麦克风已授权：回到 DeepSeek 页面，点击输入框里的麦克风就能说话（本页可以关闭）。如以后想撤销，可在 Edge 设置 → Cookie 和网站权限 → 麦克风（edge://settings/content/microphone）的“允许使用麦克风”里移除本扩展。';
    btnMicAuth.textContent = '重新授权';
  } else if (state === 'denied') {
    micStatusEl.textContent = '已被拒绝';
    micStatusEl.classList.add('err');
    micDesc.textContent = '麦克风权限被拒绝，浏览器不会再弹授权提示。请打开 Edge 设置 → Cookie 和网站权限 → 麦克风（地址栏输入 edge://settings/content/microphone），在“允许使用麦克风”里允许本扩展（或点地址栏左侧的站点图标 → 麦克风 → 允许），然后回到本页点「授权麦克风」重新检测。';
    btnMicAuth.textContent = '重新检测';
  } else if (state === 'prompt') {
    micStatusEl.textContent = '未授权';
    micStatusEl.classList.add('warn');
    micDesc.textContent = '尚未授权麦克风：点下面的「授权麦克风」，在浏览器弹出的提示里选择「允许」（只需一次）。授权后本页与 DeepSeek 页面共用，不用每次授权。';
    btnMicAuth.textContent = '授权麦克风';
  } else {
    micStatusEl.textContent = '未知';
    micStatusEl.classList.add('warn');
    micDesc.textContent = '无法读取当前麦克风权限状态：第一次使用请直接点下面的「授权麦克风」，在浏览器弹出的提示里选择「允许」。若没有弹出提示或点了没反应，请打开 edge://settings/content/microphone 在“允许使用麦克风”里允许本扩展后重试。';
    btnMicAuth.textContent = '授权麦克风';
  }
}

async function initMicPermission() {
  const state = await queryMicState();
  renderMicState(state);
  if (state === 'prompt' || state === 'unknown') {
    micTip.className = 'mic-tip';
    micTip.textContent = '首次使用请先点左侧按钮授权一次，否则在 DeepSeek 页面点麦克风会提示权限被拒绝。';
  }
}

btnMicAuth.addEventListener('click', async () => {
  if (btnMicAuth.disabled) return;
  btnMicAuth.disabled = true;
  const oldText = btnMicAuth.textContent;
  btnMicAuth.textContent = '授权中…请在弹出的提示里点「允许」';
  micTip.className = 'mic-tip';
  micTip.textContent = '';
  try {
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      const err = new Error('当前浏览器不支持 getUserMedia');
      err.name = 'NotSupportedError';
      throw err;
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: false,
    });
    // 只用于申请权限：拿到后立刻释放所有音轨，不占用麦克风
    try { stream.getTracks().forEach((t) => { try { t.stop(); } catch (e) { /* ignore */ } }); } catch (e) { /* ignore */ }
    await new Promise((r) => setTimeout(r, 60));
    const state = await queryMicState();
    renderMicState(state === 'granted' ? 'granted' : state);
    micTip.className = 'mic-tip ok';
    micTip.textContent = state === 'granted'
      ? '授权成功！回到 DeepSeek 页面，点击输入框里的麦克风即可开始说话（本页可以关闭）。'
      : '已获得麦克风访问，但权限状态暂未刷新为“已授权”：可直接回到 DeepSeek 页面点麦克风试一下。';
  } catch (e) {
    console.warn('授权麦克风失败', e && e.name);
    const state = await queryMicState();
    renderMicState(state === 'granted' ? 'granted' : state);
    micTip.className = 'mic-tip err';
    micTip.textContent = DSV.describeMicError(e);
  }
  btnMicAuth.disabled = false;
  const nowState = await queryMicState();
  if (nowState === 'granted') btnMicAuth.textContent = '重新授权';
  else if (btnMicAuth.textContent.startsWith('授权中')) btnMicAuth.textContent = oldText;
});

async function loadConfig() {
  try {
    const got = await chrome.storage.local.get(DSV.CFG_KEY);
    const stored = got && got[DSV.CFG_KEY];
    if (stored && typeof stored === 'object') config = Object.assign({}, DSV.DEFAULT_CONFIG, stored);
  } catch (e) {
    console.warn('读取配置失败', e);
  }
}

function fillForm() {
  inAppId.value = config.appId || '';
  inApiKey.value = config.apiKey || '';
  inApiSecret.value = config.apiSecret || '';
  inLang.value = config.language || 'zh_cn';
  inEos.value = String(config.eos || 3000);
  inAutoSend.checked = !!config.autoSend;
  inTheme.value = DSV.normalizeTheme(config.theme);
  inUpdateCheck.checked = !!config.updateCheck;
  applyTheme();
  renderUpdateBanner();
  renderUpdateStatus();
  resetSecretToggles();
}

function readForm() {
  return {
    appId: inAppId.value.trim(),
    apiKey: inApiKey.value.trim(),
    apiSecret: inApiSecret.value.trim(),
    language: inLang.value === 'en_us' ? 'en_us' : 'zh_cn',
    eos: parseInt(inEos.value, 10) || 3000,
    autoSend: !!inAutoSend.checked,
    endpoint: config.endpoint || '',
    updateApiBase: config.updateApiBase || '',
    theme: DSV.normalizeTheme(inTheme.value),
    updateCheck: !!inUpdateCheck.checked,
  };
}

// 密码显示 / 隐藏切换
function resetSecretToggles() {
  document.querySelectorAll('.toggle').forEach((btn) => {
    const input = $(btn.dataset.for);
    if (!input) return;
    input.type = 'password';
    btn.textContent = '显示';
    btn.setAttribute('aria-label', '显示或隐藏');
  });
}

document.querySelectorAll('.toggle').forEach((btn) => {
  btn.addEventListener('click', () => {
    const input = $(btn.dataset.for);
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    btn.textContent = show ? '隐藏' : '显示';
    btn.setAttribute('aria-label', show ? '隐藏' : '显示');
  });
});

/* ---------- 主题：下拉即时预览；auto 时跟随系统实时切换 ---------- */
inTheme.addEventListener('change', () => {
  document.documentElement.dataset.theme = DSV.resolveTheme(inTheme.value, systemDark);
});

function renderUpdateStatus() {
  if (!config.updateCheck) { updateStatus.textContent = '已关闭每日更新检查'; return; }
  if (updateState && updateState.lastSuccessAt) {
    updateStatus.textContent = '上次检查：' + new Date(updateState.lastSuccessAt).toLocaleString();
  } else {
    updateStatus.textContent = '';
  }
}

// 立即检查更新：经 background 向 GitHub 拉取；失败保持静默，不弹错误
btnUpdateCheck.addEventListener('click', async () => {
  updateStatus.textContent = '正在检查…';
  try {
    const r = await chrome.runtime.sendMessage({ type: 'dsv:checkUpdate', force: true });
    if (r && r.state) updateState = r.state;
    await loadUpdateState();
    renderUpdateBanner();
  } catch (e) { /* 静默：不提示网络/解析错误 */ }
  renderUpdateStatus();
});

// 本次忽略：记下 ignoredSha，同 sha 不再提示
updateIgnore.addEventListener('click', () => {
  if (!updateState || !updateState.sha) return;
  const next = Object.assign({}, updateState, { available: false, ignoredSha: updateState.sha });
  updateState = next;
  chrome.storage.local.set({ [DSV.UPDATE_STATE_KEY]: next }).catch(() => {});
  renderUpdateBanner();
});

// 不再提示：关闭每日更新检查（保存到配置），隐藏横幅
updateDisable.addEventListener('click', () => {
  config = Object.assign({}, config, { updateCheck: false });
  chrome.storage.local.set({ [DSV.CFG_KEY]: config }).catch(() => {});
  inUpdateCheck.checked = false;
  renderUpdateBanner();
  renderUpdateStatus();
});

btnSave.addEventListener('click', async () => {
  const draft = readForm();
  saveTip.hidden = true;
  if (!DSV.configReady(draft)) {
    testResult.hidden = false;
    testResult.className = 'test-result error';
    testResult.textContent = 'AppID、APIKey、APISecret 三项都要填。';
    return;
  }
  try {
    await chrome.storage.local.set({ [DSV.CFG_KEY]: draft });
    config = Object.assign({}, draft);
    resetSecretToggles();
    applyTheme();
    renderUpdateBanner();
    renderUpdateStatus();
    saveTip.hidden = false;
    saveTip.textContent = '设置已保存，回到 DeepSeek 页面即可直接使用麦克风（已打开的页面会即时生效，无需刷新）。';
    testResult.hidden = true;
  } catch (e) {
    testResult.hidden = false;
    testResult.className = 'test-result error';
    testResult.textContent = '保存失败：' + (e && e.message || e);
  }
});

btnTest.addEventListener('click', async () => {
  const draft = readForm();
  saveTip.hidden = true;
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

// 配置 / 更新状态在其他页面或后台变更时即时同步
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes[DSV.CFG_KEY]) {
    const next = changes[DSV.CFG_KEY].newValue;
    config = Object.assign({}, DSV.DEFAULT_CONFIG, (next && typeof next === 'object') ? next : {});
    inTheme.value = DSV.normalizeTheme(config.theme);
    inUpdateCheck.checked = !!config.updateCheck;
    applyTheme();
    renderUpdateBanner();
    renderUpdateStatus();
  }
  if (changes[DSV.UPDATE_STATE_KEY]) {
    updateState = changes[DSV.UPDATE_STATE_KEY].newValue || null;
    renderUpdateBanner();
  }
});

(async function init() {
  systemDark = systemDarkNow();
  try {
    darkMql = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      systemDark = !!darkMql.matches;
      if (DSV.normalizeTheme(config.theme) === 'auto') applyTheme();
    };
    if (darkMql.addEventListener) darkMql.addEventListener('change', onChange);
    else if (darkMql.addListener) darkMql.addListener(onChange);
  } catch (e) { /* 不支持时按当前结果固定 */ }
  await loadConfig();
  await loadUpdateState();
  fillForm();
  await initMicPermission();
})();
