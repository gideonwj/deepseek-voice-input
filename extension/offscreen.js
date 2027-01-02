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
 * 离屏文档脚本：麦克风采集 + 音频重采样 + 讯飞 WebSocket 鉴权与流式收发。
 * 不在任何网站页面里运行；content script 只做 UI/DOM，通过 background 中转消息。
 * 协议（chrome.runtime.sendMessage）：
 *   background → offscreen : { target:'offscreen', type:'offscreen:start'|'offscreen:stop'|'offscreen:cancel'|'offscreen:test', config, testId }
 *   offscreen  → background: { target:'background', type:'event', event, payload }
 *                          或 { target:'background', type:'testResult', testId, result }
 * ===================================================================== */
'use strict';

const DSV = self.DSV;
const LOG = '[DSV offscreen]';

let session = null;

/** 终态会话完成事件投递后释放引用：仅当传入的就是当前会话才置空，避免新会话被旧会话的迟到回调清空 */
function releaseSession(ended) {
  if (session === ended) session = null;
}

function emit(event, payload, tabId) {
  try {
    const p = chrome.runtime.sendMessage({
      target: 'background',
      type: 'event',
      event,
      payload: payload || {},
      tabId: typeof tabId === 'number' ? tabId : null,
    });
    if (p && typeof p.catch === 'function') p.catch(() => { /* 接收方可能已销毁 */ });
  } catch (e) { /* 接收方可能已销毁 */ }
}

/* ------------------------- 语音识别会话（移植自 v2.0.0） ------------------------- */
class VoiceSession {
  constructor(cfg, handlers, tabId) {
    this.cfg = cfg;
    this.h = handlers || {};
    this.tabId = typeof tabId === 'number' ? tabId : null; // 会话所属页面标签，用于事件定向回发
    this.ws = null;
    this.wsOpen = false;
    this.stream = null;
    this.ctx = null;
    this.source = null;
    this.node = null;
    this.acc = DSV.createResultAccumulator();
    this.chunks = [];
    this.queued = 0;
    this.sentFirst = false;
    this.sentFinal = false;
    this.encoderDone = false;
    this.finished = false;
    this.serverDone = false;
    this.text = '';
    this.framesSent = 0;
    this.bytesSent = 0;
    this.pumpTimer = 0;
    this.maxTimer = 0;
    this.finishTimer = 0;
    this.replyTimer = 0;
    this.suspendTimer = 0;
    this._wsSettle = null; // 握手未完成时由 closeSocket 立即结算，避免取消后残留 6s 定时器
    this.t0 = 0;
    this.gotFirstPartial = false;
    this.firstFrameLogged = false;
  }

  diag(label) {
    try { console.info(LOG, 'diag', label, (Date.now() - (this.t0 || Date.now())) + 'ms'); } catch (e) { /* ignore */ }
  }

  async connectSocket() {
    const endpoint = this.cfg.endpoint || DSV.IAT_ENDPOINT;
    const url = await DSV.buildAuthUrl({ apiKey: this.cfg.apiKey, apiSecret: this.cfg.apiSecret, endpoint });
    this.diag('auth-url');
    await this.openSocket(url);
  }

  async start() {
    this.t0 = Date.now();
    try {
      this.emitState('requesting');
      this.diag('start');
      // 并行：麦克风采集 + 讯飞 WebSocket 建连（原先串行，多等一个握手往返）
      const gumP = navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      gumP.catch(() => { /* 防止 gUM 先失败时出现未处理拒绝 */ });
      const wsP = this.connectSocket();
      wsP.catch(() => { /* 结果在下方 await 处处理 */ });

      try {
        this.stream = await gumP;
      } catch (e) {
        // 麦克风失败：把可能已建立 / 即将建立的 WS 关掉，不留连接
        wsP.then(() => this.closeSocket()).catch(() => {});
        throw e;
      }
      if (this.finished) { this.teardownAudio(); wsP.then(() => this.closeSocket()).catch(() => {}); return; }
      this.diag('gum-ok');
      const audioP = this.setupAudio();
      audioP.catch(() => { /* 结果在下方 await 处处理 */ });
      this.emitState('connecting');

      await wsP;
      if (this.finished) { this.closeSocket(); return; }
      this.wsOpen = true;
      await audioP;
      if (this.finished) { this.closeSocket(); return; }
      this.diag('ws-open');
      this.emitState('recording');
      this.pumpTimer = setInterval(() => this.pump(), DSV.PUMP_MS);
      this.pump(); // 握手期间已缓存的 PCM：立刻突发补发，不等下一个 40ms tick
      this.maxTimer = setTimeout(() => this.stop('timeout'), DSV.MAX_RECORD_MS);

      // AudioContext 在无用户手势的环境里可能被挂起：超过 1.5s 仍 suspended 且一帧都没发出去时明确报错，不静默空等
      this.suspendTimer = setTimeout(() => {
        this.suspendTimer = 0;
        if (this.finished) return;
        if (this.ctx && this.ctx.state === 'suspended' && this.framesSent === 0) {
          this.fail('音频采集没有启动：浏览器的音频上下文被挂起（AudioContext suspended），请再点一次麦克风重试；若仍不行请刷新 DeepSeek 页面。');
        }
      }, 1500);
    } catch (err) {
      if (this.finished) return; // 已被取消（如握手中取消）：无需再报错
      console.warn(LOG, '启动失败', (err && err.name) || err);
      this.fail(this.explainStartError(err), DSV.micErrorCode(err));
    }
  }

  explainStartError(err) {
    if (DSV.micErrorCode(err)) return DSV.describeMicError(err);
    if (err && err.message) return err.message;
    return '启动语音识别失败：' + String(err);
  }

  async setupAudio() {
    let ctx;
    try { ctx = new AudioContext({ sampleRate: 16000 }); }
    catch (e) { ctx = new AudioContext(); }
    this.ctx = ctx;
    if (ctx.state === 'suspended') { ctx.resume().catch(() => {}); }

    if (typeof ctx.audioWorklet === 'undefined' || typeof AudioWorkletNode === 'undefined') {
      throw new Error('当前浏览器不支持 AudioWorklet');
    }
    const moduleUrl = (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.getURL)
      ? chrome.runtime.getURL(DSV.WORKLET_MODULE)
      : DSV.WORKLET_MODULE;
    try {
      await ctx.audioWorklet.addModule(moduleUrl);
    } catch (e) {
      throw new Error('加载音频处理模块失败：' + ((e && e.message) || e));
    }
    if (this.finished) { this.teardownAudio(); return; }

    this.source = ctx.createMediaStreamSource(this.stream);
    this.node = new AudioWorkletNode(ctx, DSV.WORKLET_PROCESSOR, {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      channelCount: 1,
      channelCountMode: 'explicit',
      processorOptions: { chunkFrames: DSV.WORKLET_CHUNK_FRAMES },
    });
    this.node.port.onmessage = (e) => {
      if (this.encoderDone || this.finished) return;
      const f32 = new Float32Array(e.data.samples || []);
      const pcm = DSV.float32ToPcm16Bytes(f32, e.data.sampleRate || ctx.sampleRate);
      if (pcm.length) {
        this.chunks.push(pcm);
        this.queued += pcm.length;
        // 每块 40ms 音频到达就尝试发包：首帧不等 40ms tick，后续也不依赖定时器不被节流
        if (this.wsOpen && !this.sentFinal) this.pump();
      }
    };
    this.source.connect(this.node);
    this.node.connect(ctx.destination); // 处理器不向 outputs 写数据，输出静音，不回放

    const track = this.stream.getAudioTracks()[0];
    if (track) {
      track.onended = () => { if (!this.finished && !this.encoderDone) this.stop('track-ended'); };
    }
  }

  openSocket(url) {
    return new Promise((resolve, reject) => {
      let settled = false;
      let ws;
      try { ws = new WebSocket(url); }
      catch (e) { reject(new Error('无法创建讯飞连接：' + e.message)); return; }
      this.ws = ws;

      const done = (ok, err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this._wsSettle = null;
        if (ok) resolve(); else reject(err);
      };
      const timer = setTimeout(() => {
        try { ws.close(); } catch (e) { /* ignore */ }
        done(false, new Error('连接讯飞接口超时（6 秒）：请检查网络，确认能访问 wss://iat-api.xfyun.cn'));
      }, 6000);
      // 取消 / 收尾时由 closeSocket 立即结算握手 promise，清掉上面的定时器
      this._wsSettle = (err) => done(false, err || new Error('会话已取消'));

      ws.onopen = () => { done(true); };
      ws.onerror = () => {
        done(false, new Error(
          '连接讯飞接口失败（握手被拒）：最常见原因是 AppID / APIKey / APISecret 填错，' +
          '或讯飞应用里没有添加「语音听写（流式版）」服务，或本机网络访问不了 iat-api.xfyun.cn'
        ));
      };
      ws.onmessage = (ev) => this.handleMessage(ev.data);
      ws.onclose = (ev) => {
        if (!settled) {
          done(false, new Error(`连接被关闭（代码 ${ev && ev.code}），未能完成握手`));
          return;
        }
        this.handleClose(ev);
      };
    });
  }

  /**
   * 每 40ms tick 把缓冲的 PCM 尽量发出去：
   * 握手期间已缓存的音频在连接成功后一次突发补发（单 tick 最多 25 帧 ≈ 1 秒音频），尽快追上实时；
   * 之后的普通节奏仍是 40ms 一帧 1280 字节。
   */
  pump() {
    if (!this.wsOpen || this.sentFinal || this.finished) return;
    const ws = this.ws;
    if (!ws || ws.readyState !== 1) return;
    for (let i = 0; i < 25; i++) {
      if (!this.pumpOnce()) break;
    }
  }

  /** 发一帧；返回 true 表示还可以继续发下一帧 */
  pumpOnce() {
    if (!this.wsOpen || this.sentFinal || this.finished) return false;
    const ws = this.ws;
    if (!ws || ws.readyState !== 1) return false;

    if (!this.sentFirst) {
      if (this.queued >= DSV.FRAME_BYTES) {
        this.sendFrame(0, this.take(DSV.FRAME_BYTES));
        this.sentFirst = true;
        return true;
      }
      if (this.encoderDone) {
        if (this.queued <= 0) {
          // 还没采到任何音频就结束了：不发空帧，直接按「无有效语音」收尾
          this.complete('empty');
          return false;
        }
        const rest = this.take(this.queued);
        this.sendFrame(2, rest);
        this.sentFirst = true;
        this.sentFinal = true;
        this.afterFinalSent();
      }
      return false;
    }

    if (this.queued >= DSV.FRAME_BYTES) {
      this.sendFrame(1, this.take(DSV.FRAME_BYTES));
      return true;
    }
    if (this.encoderDone) {
      this.sendFrame(2, this.take(this.queued));
      this.sentFinal = true;
      this.afterFinalSent();
    }
    return false;
  }

  sendFrame(status, bytes) {
    const payload = {
      data: {
        status,
        format: 'audio/L16;rate=16000',
        encoding: 'raw',
        audio: DSV.bytesToBase64(bytes),
      },
    };
    if (!this.sentFirst) {
      payload.common = { app_id: this.cfg.appId };
      payload.business = DSV.buildBusinessParams(this.cfg);
    }
    this.ws.send(JSON.stringify(payload));
    if (this.framesSent === 0) { this.firstFrameLogged = true; this.diag('first-frame'); }
    this.framesSent++;
    this.bytesSent += bytes.length;
  }

  afterFinalSent() {
    clearTimeout(this.replyTimer);
    this.replyTimer = setTimeout(() => {
      if (!this.finished) this.complete('reply-timeout');
    }, 6000);
  }

  handleMessage(raw) {
    if (this.finished) return;
    let msg;
    try { msg = JSON.parse(typeof raw === 'string' ? raw : String(raw)); }
    catch (e) { return; }
    if (!msg) return;

    if (typeof msg.code === 'number' && msg.code !== 0) {
      this.fail(DSV.describeError(msg.code, msg.message));
      return;
    }
    const data = msg.data;
    if (!data) return;

    const r = this.acc.apply(data);
    if (r.changed || r.piece) this.text = r.text;
    if (r.changed) {
      if (!this.gotFirstPartial) { this.gotFirstPartial = true; this.diag('first-partial'); }
      if (this.h.onPartial) this.h.onPartial(this.text);
    }
    if (data.status === 2) {
      this.serverDone = true;
      this.complete('success');
    }
  }

  handleClose(ev) {
    if (this.finished) return;
    if (!this.wsOpen) return; // 握手阶段的失败由 openSocket 的 onerror 处理
    if (this.text.trim()) { this.complete('closed-with-text'); return; }
    this.fail(`讯飞连接被关闭（代码 ${ev && ev.code}），未收到识别结果`);
  }

  /** 用户手动结束 / 超时自动结束：停止采集，把剩余缓冲作为 status=2 帧发出，等讯飞返回最终结果 */
  stop(reason) {
    if (this.finished || this.encoderDone) return;
    if (!this.wsOpen) { this.cancel(); return; }
    this.encoderDone = true;
    this.stopReason = reason || 'user';
    this.teardownAudio();
    this.emitState('stopping');
    clearTimeout(this.finishTimer);
    this.finishTimer = setTimeout(() => {
      if (!this.finished) this.complete('reply-timeout');
    }, 6000);
    this.pump(); // 立即发出剩余帧 + status=2，不等下一个 40ms tick
  }

  cancel() {
    if (this.finished) return;
    this.finished = true;
    this.clearTimers();
    this.teardownAudio();
    this.closeSocket();
    this.emitState('idle');
    if (this.h.onCancelled) this.h.onCancelled();
  }

  complete(reason) {
    if (this.finished) return;
    this.finished = true;
    this.clearTimers();
    this.teardownAudio();
    this.closeSocket();
    this.emitState('idle');
    const text = this.text.trim();
    if (text) {
      if (this.h.onFinal) this.h.onFinal(text, reason);
    } else if (this.h.onEmpty) {
      this.h.onEmpty(reason);
    }
  }

  fail(msg, code) {
    if (this.finished) return;
    this.finished = true;
    this.clearTimers();
    this.teardownAudio();
    this.closeSocket();
    this.emitState('idle');
    if (this.h.onError) this.h.onError(msg, code || '');
  }

  emitState(phase) {
    if (this.h.onState) this.h.onState(phase);
  }

  teardownAudio() {
    try {
      if (this.node) {
        this.node.port.onmessage = null;
        try { this.node.port.postMessage({ type: 'stop' }); } catch (e) { /* ignore */ }
        this.node.disconnect();
      }
    } catch (e) { /* ignore */ }
    try { if (this.source) this.source.disconnect(); } catch (e) { /* ignore */ }
    try { if (this.stream) this.stream.getTracks().forEach((t) => t.stop()); } catch (e) { /* ignore */ }
    try { if (this.ctx && this.ctx.state !== 'closed') this.ctx.close().catch(() => {}); } catch (e) { /* ignore */ }
    this.node = null;
    this.source = null;
    this.stream = null;
    this.ctx = null;
  }

  closeSocket() {
    const ws = this.ws;
    this.wsOpen = false;
    this.ws = null;
    // 握手还没完成（例如用户在“正在连接讯飞…”时取消）：立即结算 promise，清掉 6s 超时定时器
    const settle = this._wsSettle;
    this._wsSettle = null;
    if (settle) { try { settle(new Error('连接已取消')); } catch (e) { /* ignore */ } }
    if (!ws) return;
    try { ws.onopen = null; ws.onmessage = null; ws.onclose = null; ws.onerror = null; } catch (e) { /* ignore */ }
    try { if (ws.readyState === 0 || ws.readyState === 1) ws.close(1000, 'bye'); } catch (e) { /* ignore */ }
  }

  clearTimers() {
    clearInterval(this.pumpTimer);
    clearTimeout(this.maxTimer);
    clearTimeout(this.finishTimer);
    clearTimeout(this.replyTimer);
    clearTimeout(this.suspendTimer);
    this.pumpTimer = this.maxTimer = this.finishTimer = this.replyTimer = this.suspendTimer = 0;
  }

  take(n) {
    if (n <= 0) return new Uint8Array(0);
    const out = new Uint8Array(n);
    let off = 0;
    while (off < n && this.chunks.length) {
      const c = this.chunks[0];
      const need = n - off;
      if (c.length <= need) {
        out.set(c, off);
        off += c.length;
        this.chunks.shift();
      } else {
        out.set(c.subarray(0, need), off);
        this.chunks[0] = c.subarray(need);
        off += need;
      }
    }
    this.queued = Math.max(0, this.queued - n);
    return out;
  }
}

/* ------------------------- 「测试连接」：只握手 + 发 40ms 静音 ------------------------- */
async function testIflytekConnection(cfg) {
  let url;
  try {
    url = await DSV.buildAuthUrl({
      apiKey: cfg.apiKey,
      apiSecret: cfg.apiSecret,
      endpoint: cfg.endpoint || DSV.IAT_ENDPOINT,
    });
  } catch (e) {
    return { ok: false, text: '生成签名失败：' + e.message };
  }

  return new Promise((resolve) => {
    let done = false;
    let opened = false;
    let ws;
    let t1 = 0;
    let t2 = 0;
    const finish = (ok, text) => {
      if (done) return;
      done = true;
      clearTimeout(overall);
      clearTimeout(t1);
      clearTimeout(t2);
      try {
        ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
        if (ws.readyState === 0 || ws.readyState === 1) ws.close(1000, 'bye');
      } catch (e) { /* ignore */ }
      resolve({ ok, text });
    };
    const overall = setTimeout(() => finish(false, '连接超时（8 秒）'), 8000);
    try { ws = new WebSocket(url); }
    catch (e) { clearTimeout(overall); resolve({ ok: false, text: '无法创建连接：' + e.message }); return; }

    ws.onopen = () => {
      opened = true;
      try {
        const business = DSV.buildBusinessParams(cfg, { eos: 2000 });
        ws.send(JSON.stringify({
          common: { app_id: cfg.appId },
          business,
          data: { status: 0, format: 'audio/L16;rate=16000', encoding: 'raw', audio: DSV.bytesToBase64(new Uint8Array(DSV.FRAME_BYTES)) },
        }));
        t1 = setTimeout(() => {
          try {
            ws.send(JSON.stringify({
              data: { status: 2, format: 'audio/L16;rate=16000', encoding: 'raw', audio: '' },
            }));
          } catch (e) { /* ignore */ }
        }, 120);
        // 若 3.5 秒内没有收到错误码，说明握手与首帧都被接受
        t2 = setTimeout(() => finish(true, '连接成功：握手通过，密钥有效，服务可用'), 3500);
      } catch (e) {
        finish(false, '发送测试数据失败：' + e.message);
      }
    };
    ws.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch (e) { return; }
      if (!msg || typeof msg !== 'object') return;
      if (msg.code === 0) { finish(true, '连接成功：握手通过，密钥有效，服务返回正常'); return; }
      if (typeof msg.code === 'number') {
        finish(false, '握手通过，但讯飞返回错误：' + DSV.describeError(msg.code, msg.message));
      }
    };
    ws.onerror = () => {
      if (!opened) {
        finish(false, '握手失败：AppID/APIKey/APISecret 填错、应用未添加「语音听写（流式版）」服务，或网络/IP 白名单限制');
      }
    };
    ws.onclose = (ev) => {
      if (!opened) { finish(false, '连接被拒绝（未能完成握手）'); return; }
      if (!done) finish(false, `连接被关闭（代码 ${ev && ev.code}），未收到讯飞响应`);
    };
  });
}

/* ------------------------- 消息中转 ------------------------- */
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.target !== 'offscreen') return;
  const tabId = typeof msg.tabId === 'number' ? msg.tabId : null;

  if (msg.type === 'offscreen:micStatus') {
    (async () => {
      let state = 'unknown';
      try {
        if (navigator.permissions && typeof navigator.permissions.query === 'function') {
          const st = await navigator.permissions.query({ name: 'microphone' });
          state = (st && st.state) || 'unknown';
        }
      } catch (e) { /* 不支持查询时保持 unknown */ }
      try { sendResponse({ state }); } catch (e) { /* ignore */ }
    })();
    return true; // 异步 sendResponse
  }

  if (msg.type === 'offscreen:start') {
    if (session) { try { session.cancel(); } catch (e) { /* ignore */ } }
    const cfg = msg.config || {};
    const ended = (s) => releaseSession(s);
    session = new VoiceSession(cfg, {
      onState: (phase) => emit('onState', { phase, t: Date.now() }, tabId),
      onPartial: (text) => emit('onPartial', { text, t: Date.now() }, tabId),
      onFinal: (text, reason) => { emit('onFinal', { text, reason, t: Date.now() }, tabId); ended(session); },
      onEmpty: (reason) => { emit('onEmpty', { reason, t: Date.now() }, tabId); ended(session); },
      onError: (message, code) => { emit('onError', { message, code: code || '', t: Date.now() }, tabId); ended(session); },
      onCancelled: () => { emit('onCancelled', { t: Date.now() }, tabId); ended(session); },
    }, tabId);
    session.start();
    return;
  }

  if (msg.type === 'offscreen:stop') {
    if (tabId != null && session && session.tabId !== tabId) return; // 不是该标签页的会话
    if (!session) return; // 无会话：无事件可补发
    if (session.finished) return; // 终态会话不再补发取消事件，避免覆盖成功提示
    session.stop('user');
    return;
  }

  if (msg.type === 'offscreen:cancel') {
    if (tabId != null && session && session.tabId !== tabId) return; // 不是该标签页的会话
    if (!session) return; // 无会话：无事件可补发
    if (session.finished) return; // 终态会话不再补发取消事件，避免覆盖成功提示
    session.cancel();
    return;
  }

  if (msg.type === 'offscreen:test') {
    testIflytekConnection(msg.config || {}).then((result) => {
      try {
        const p = chrome.runtime.sendMessage({ target: 'background', type: 'testResult', testId: msg.testId, result });
        if (p && typeof p.catch === 'function') p.catch(() => { /* ignore */ });
      } catch (e) { /* ignore */ }
    });
    return;
  }
});

console.info(LOG, 'offscreen 文档已就绪');
