/*
 * Copyright 2027 Gideon Wang (gideonwj)
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     https://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
/* =====================================================================
 * background service worker：消息中转 + 离屏文档生命周期管理。
 * - content script（页面 UI/DOM） ↔ background ↔ offscreen 文档（麦克风/音频/WebSocket）
 * - 工具栏图标点击 → 打开 options 设置页
 * 不存储密钥；配置只读写 chrome.storage.local（键名 dsv_config_v1）。
 * ===================================================================== */
importScripts('shared/core.js');
'use strict';

const DSV = self.DSV;
const OFFSCREEN_URL = 'offscreen.html';
const UPDATE_ALARM_NAME = 'dsv-update-check';

let offscreenCreating = null; // 仅用于并发去重；不缓存已完成的结果，离屏文档不存在时会自动重建
let contentTabId = null; // 最近一次发起会话的页面标签（事件未带 tabId 时的兜底路由）
// 测试连接请求：testId -> { resolver, timer }；超时未回包即清理，避免 sendResponse 闭包长期滞留
const pendingTests = new Map();
const PENDING_TEST_TIMEOUT_MS = 9000; // 覆盖 offscreen 建文档 + 8s 测试 WS 超时 + 余量
let testSeq = 0;

/** 回包后统一清理：删条目、清超时定时器、回传结果；已清理过的条目重复调用忽略 */
function resolvePendingTest(testId, result) {
  const entry = pendingTests.get(testId);
  if (!entry) return;
  pendingTests.delete(testId);
  clearTimeout(entry.timer);
  entry.resolver(result);
}

/* =====================================================================
 * 更新检查（chrome.alarms 每日周期 + 按需 force 检查；失败静默，不弹错误）
 * ===================================================================== */
async function getConfig() {
  try {
    const got = await chrome.storage.local.get(DSV.CFG_KEY);
    return Object.assign({}, DSV.DEFAULT_CONFIG, (got && got[DSV.CFG_KEY]) || {});
  } catch (e) {
    return Object.assign({}, DSV.DEFAULT_CONFIG);
  }
}

async function readUpdateState() {
  try {
    const got = await chrome.storage.local.get(DSV.UPDATE_STATE_KEY);
    return (got && got[DSV.UPDATE_STATE_KEY]) || {};
  } catch (e) {
    return {};
  }
}

async function writeUpdateState(state) {
  await chrome.storage.local.set({ [DSV.UPDATE_STATE_KEY]: state });
}

async function ensureUpdateAlarm() {
  if (!chrome.alarms) return;
  try {
    const existing = await chrome.alarms.get(UPDATE_ALARM_NAME);
    if (!existing) await chrome.alarms.create(UPDATE_ALARM_NAME, { periodInMinutes: 1440 });
  } catch (e) { /* alarms 不可用时静默 */ }
}

async function clearUpdateAlarm() {
  if (!chrome.alarms) return;
  try { await chrome.alarms.clear(UPDATE_ALARM_NAME); } catch (e) { /* ignore */ }
}

/**
 * 检查远端是否有更新。
 * - config.updateCheck 为 false：不发请求，原样返回当前 state。
 * - force=false 且距上次成功/尝试不足 24h：节流跳过，不发请求。
 * - 任何异常静默：只把 lastAttemptAt/lastErrorAt 写入 state，保留原 available。
 */
async function checkForUpdates(opts) {
  const force = !!(opts && opts.force);
  const cfg = await getConfig();
  const prev = await readUpdateState();
  if (!cfg.updateCheck) {
    return { ok: false, state: prev, skipped: 'disabled' };
  }
  if (!force && prev.lastAttemptAt && (Date.now() - prev.lastAttemptAt) < DSV.UPDATE_INTERVAL_MS) {
    return { ok: false, state: prev, skipped: 'throttled' };
  }
  const now = Date.now();
  const base = (cfg.updateApiBase || DSV.UPDATE_API_BASE).replace(/\/+$/, '');
  const headers = { Accept: 'application/vnd.github+json' };
  try {
    const [commitRes, manifestRes] = await Promise.all([
      fetch(base + DSV.UPDATE_COMMITS_PATH, { headers, cache: 'no-store' }),
      fetch(base + DSV.UPDATE_MANIFEST_PATH, { headers, cache: 'no-store' }),
    ]);
    if (!commitRes.ok || !manifestRes.ok) throw new Error('HTTP ' + commitRes.status + '/' + manifestRes.status);
    const commitJson = await commitRes.json();
    const manifestJson = await manifestRes.json();
    const commit = DSV.parseGitHubCommit(commitJson);
    const version = DSV.parseGitHubManifestVersion(manifestJson);
    const remote = {
      sha: commit.sha,
      version,
      message: commit.message,
      url: commit.url,
      date: commit.date,
    };
    const result = DSV.evaluateUpdate(DSV.VERSION, prev, remote, now);
    await writeUpdateState(result.state);
    return { ok: true, state: result.state, hasUpdate: result.hasUpdate, ignored: result.ignored };
  } catch (e) {
    const state = Object.assign({}, prev, { lastAttemptAt: now, lastErrorAt: now });
    try { await writeUpdateState(state); } catch (e2) { /* ignore */ }
    return { ok: false, state };
  }
}

// 配置开关变化：false→true 建闹钟并立即检查；true→false 清闹钟
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes[DSV.CFG_KEY]) return;
  const before = changes[DSV.CFG_KEY].oldValue || {};
  const after = changes[DSV.CFG_KEY].newValue || {};
  const wasEnabled = !!(before && before.updateCheck);
  const nowEnabled = !!(after && after.updateCheck);
  if (!wasEnabled && nowEnabled) {
    ensureUpdateAlarm();
    checkForUpdates({ force: true }).catch(() => {});
  } else if (wasEnabled && !nowEnabled) {
    clearUpdateAlarm();
  }
});

async function ensureOffscreen() {
  if (offscreenCreating) return offscreenCreating;
  offscreenCreating = (async () => {
    try {
      let has = false;
      if (chrome.offscreen && typeof chrome.offscreen.hasDocument === 'function') {
        has = await chrome.offscreen.hasDocument();
      }
      if (!has) {
        await chrome.offscreen.createDocument({
          url: OFFSCREEN_URL,
          reasons: ['USER_MEDIA'],
          justification: '在离屏文档中获取麦克风、完成音频采集与讯飞 WebSocket 通信，页面不直接访问麦克风',
        });
      }
    } catch (e) {
      // 并发创建时浏览器可能报「只能存在一个离屏文档」，此时文档已存在，视为成功
      if (!/single offscreen document/i.test(String((e && e.message) || e))) {
        console.warn('[DSV bg] 创建 offscreen 文档失败', e);
        throw e;
      }
    } finally {
      offscreenCreating = null;
    }
  })();
  return offscreenCreating;
}

function relayToOffscreen(message) {
  return chrome.runtime.sendMessage(Object.assign({ target: 'offscreen' }, message));
}

function sendToTab(tabId, event, payload) {
  if (tabId == null) return;
  chrome.tabs.sendMessage(tabId, { type: 'content:event', event, payload: payload || {} })
    .catch(() => { /* 页面可能已关闭 */ });
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg !== 'object') return;

  // ---- offscreen → background ----
  if (msg.target === 'background') {
    if (msg.type === 'event') {
      // 优先按事件携带的会话所属标签投递，避免多标签页时把结果发到别的页面
      const dest = msg.tabId != null ? msg.tabId : contentTabId;
      sendToTab(dest, msg.event, msg.payload || {});
      return;
    }
    if (msg.type === 'testResult') {
      resolvePendingTest(msg.testId, msg.result);
      return;
    }
    return;
  }

  const senderTabId = sender && sender.tab ? sender.tab.id : null;

  // 预热：只确保 background SW 与 offscreen 文档存在（不碰麦克风，不发起任何录音）
  if (msg.type === 'dsv:prewarm') {
    ensureOffscreen()
      .then(() => sendResponse({ ok: true }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  // 查询扩展源的麦克风权限状态（由 offscreen 文档在扩展源下查询）
  if (msg.type === 'dsv:micStatus') {
    ensureOffscreen()
      .then(() => relayToOffscreen({ type: 'offscreen:micStatus' }))
      .then((r) => sendResponse(r && r.state ? r : { state: 'unknown' }))
      .catch(() => sendResponse({ state: 'unknown' }));
    return true;
  }

  // 打开扩展设置页（右键设置面板的「去授权 / 设置页」用）
  if (msg.type === 'dsv:openOptions') {
    try {
      if (chrome.runtime.openOptionsPage) chrome.runtime.openOptionsPage().catch(() => {});
    } catch (e) { /* ignore */ }
    sendResponse({ ok: true });
    return;
  }

  // ---- content / options → background ----
  if (msg.type === 'dsv:start') {
    if (senderTabId != null) contentTabId = senderTabId;
    ensureOffscreen()
      .then(() => relayToOffscreen({ type: 'offscreen:start', config: msg.config, tabId: senderTabId }))
      .catch((e) => {
        sendToTab(senderTabId != null ? senderTabId : contentTabId, 'onError',
          { message: '扩展后台初始化失败：' + ((e && e.message) || e) });
      });
    sendResponse({ ok: true });
    return;
  }

  if (msg.type === 'dsv:stop') {
    ensureOffscreen()
      .then(() => relayToOffscreen({ type: 'offscreen:stop', tabId: senderTabId }))
      .catch(() => { sendToTab(senderTabId != null ? senderTabId : contentTabId, 'onCancelled', {}); });
    sendResponse({ ok: true });
    return;
  }

  if (msg.type === 'dsv:cancel') {
    ensureOffscreen()
      .then(() => relayToOffscreen({ type: 'offscreen:cancel', tabId: senderTabId }))
      .catch(() => { sendToTab(senderTabId != null ? senderTabId : contentTabId, 'onCancelled', {}); });
    sendResponse({ ok: true });
    return;
  }

  if (msg.type === 'dsv:test') {
    const testId = ++testSeq;
    const timer = setTimeout(() => {
      resolvePendingTest(testId, { ok: false, text: '测试连接超时：离屏文档未在规定时间内返回，请重试' });
    }, PENDING_TEST_TIMEOUT_MS);
    pendingTests.set(testId, { resolver: sendResponse, timer });
    ensureOffscreen()
      .then(() => relayToOffscreen({ type: 'offscreen:test', config: msg.config, testId }))
      .catch((e) => {
        resolvePendingTest(testId, { ok: false, text: '扩展后台初始化失败：' + ((e && e.message) || e) });
      });
    return true; // 异步 sendResponse
  }

  // options / 面板主动触发更新检查（msg.force 原样透传）
  if (msg.type === 'dsv:checkUpdate') {
    checkForUpdates({ force: !!msg.force })
      .then((r) => sendResponse(r))
      .catch(() => sendResponse({ ok: false, state: {} }));
    return true; // 异步 sendResponse
  }
});

// 页面标签关闭后：清理归属，并立即取消属于该标签的录音会话（释放麦克风与讯飞连接）
chrome.tabs.onRemoved.addListener((tabId) => {
  if (tabId === contentTabId) contentTabId = null;
  relayToOffscreen({ type: 'offscreen:cancel', tabId }).catch(() => { /* 离屏文档不存在或无会话时忽略 */ });
});

// 工具栏图标点击 → 打开设置页
chrome.action.onClicked.addListener(() => {
  if (chrome.runtime.openOptionsPage) {
    chrome.runtime.openOptionsPage().catch(() => {});
  }
});

// ---------- 更新检查生命周期 ----------
chrome.runtime.onInstalled.addListener(() => {
  ensureUpdateAlarm();
  checkForUpdates({ force: true }).catch(() => {});
});

chrome.runtime.onStartup.addListener(() => {
  ensureUpdateAlarm();
  checkForUpdates({ force: true }).catch(() => {});
});

chrome.alarms && chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm && alarm.name === UPDATE_ALARM_NAME) {
    checkForUpdates({ force: false }).catch(() => {});
  }
});

// service worker 唤醒时确保周期闹钟已存在（不补发 force 检查，避免重复请求）
ensureUpdateAlarm();
