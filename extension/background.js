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
'use strict';

const OFFSCREEN_URL = 'offscreen.html';

let offscreenCreating = null; // 仅用于并发去重；不缓存已完成的结果，离屏文档不存在时会自动重建
let contentTabId = null; // 最近一次发起会话的页面标签（事件未带 tabId 时的兜底路由）
const pendingTests = new Map();
let testSeq = 0;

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
      const resolver = pendingTests.get(msg.testId);
      if (resolver) {
        pendingTests.delete(msg.testId);
        resolver(msg.result);
      }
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
    pendingTests.set(testId, sendResponse);
    ensureOffscreen()
      .then(() => relayToOffscreen({ type: 'offscreen:test', config: msg.config, testId }))
      .catch((e) => {
        const resolver = pendingTests.get(testId);
        if (resolver) { pendingTests.delete(testId); resolver({ ok: false, text: '扩展后台初始化失败：' + ((e && e.message) || e) }); }
      });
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
