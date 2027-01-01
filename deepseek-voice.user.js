// ==UserScript==
// @name         DeepSeek 网页版 · 讯飞语音输入
// @namespace    gideonwj.deepseek-voice-input
// @version      2.1.0
// @description  在 chat.deepseek.com 增加麦克风按钮：调用科大讯飞「语音听写（流式版）」实时把说话转成文字并填入输入框（不自动发送，可修改后发送）
// @author       Gideon Wang (gideonwj)
// @match        https://chat.deepseek.com/*
// @run-at       document-idle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        unsafeWindow
// @connect      iat-api.xfyun.cn
// @noframes
// ==/UserScript==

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

(function () {
  'use strict';

  /* =====================================================================
   * 第一部分：与 DOM 无关的纯逻辑（可被 Node 单独导入做单元测试）
   * ===================================================================== */

  const VERSION = '2.1.0';
  const IAT_HOST = 'iat-api.xfyun.cn';
  const IAT_PATH = '/v2/iat';
  const IAT_ENDPOINT = 'wss://iat-api.xfyun.cn/v2/iat';
  const CONSOLE_URL = 'https://console.xfyun.cn/services/iat';

  /**
   * 讯飞「语音听写（流式版）」WebAPI 官方错误码表（逐条照录官方原文，不改写）。
   * 来源：https://www.xfyun.cn/doc/asr/voicedictation/API.html#错误码 （2027-01-02 抓取）
   * 字段：desc = 官方表格「错误描述」列；fix = 官方「处理方案」列里的「处理方式」。
   * 与 extension/shared/core.js 的 ERROR_TEXT 保持逐字一致（由 ext-unit-test 第 6 项交叉比对）。
   * 官方表里的 10010/10110 为同一行，这里拆成两个键；官方未列出的错误码会带服务端原始 message 一起显示。
   */
  const ERROR_TEXT = {
    10005: { desc: 'appid授权失败', fix: '确认appid是否正确，是否开通了听写服务' },
    10006: { desc: '采样率参数获取失败', fix: '检查报错信息中的参数是否正确上传' },
    10007: { desc: '采样率非法', fix: '检查报错信息中的参数值是否在取值范围内' },
    10009: { desc: '输入数据非法', fix: '参考接口文档，按照协议传输数据' },
    10010: { desc: '引擎授权不足', fix: '请到控制台提交工单联系技术人员' },
    10014: { desc: '会话超时', fix: '会话超时请重试' },
    10019: { desc: 'session超时', fix: '检查是否数据发送完毕但未关闭连接，或者存在多次空音频' },
    10043: { desc: '音频解码失败', fix: '检查aue参数，如果为speex，请确保音频是speex音频并分段压缩且与帧大小，建议使用ffprobe 命令查看样例' },
    10044: { desc: '重置采样率失败（8K/16K互相转码）', fix: '获取音频，确认音频是否存在问题' },
    10047: { desc: '结果json格式化失败', fix: '查看日志，确认结果无法格式化原因' },
    10050: { desc: '不支持的内核方法', fix: '代码错误，需要修改代码' },
    10101: { desc: '引擎会话已结束', fix: '检查是否引擎已结束会话但客户端还在发送数据，比如音频数据虽然发送完毕但并未关闭websocket连接，还在发送空的音频等' },
    10109: { desc: '无效的数据', fix: '1、上传数据无效，听写热词文件、命令词识别语法文件上传等;2、上传的音频过长;可首先观察告警，一般情况下会稍后恢复；如长时间、大面积出现，则及时获取告警appid，通知业务线沟通客户。' },
    10110: { desc: '引擎授权不足', fix: '请到控制台提交工单联系技术人员' },
    10114: { desc: '会话超时', fix: '检查整个会话是否已经超过了60s' },
    10139: { desc: '参数错误', fix: '引擎编解码错误' },
    10160: { desc: '请求数据格式非法', fix: '检查请求数据是否是合法的json' },
    10161: { desc: 'base64解码失败', fix: '检查发送的数据是否使用了base64编码' },
    10163: { desc: '缺少必传参数，或者参数不合法', fix: '检查报错信息中的参数是否正确上传' },
    10164: { desc: '根据映射响应结果失败', fix: '如果出现需要看看最近是否有变更，有变更的话确认可以回滚则回滚。' },
    10165: { desc: '客户端帧可能乱序，status非法', fix: '检查下传入第一帧音频时，是否上传了status=0' },
    10200: { desc: '读取数据超时', fix: '检查是否累计10s未发送数据并且未关闭连接' },
    10222: { desc: '网络异常', fix: '请到控制台提交工单联系技术人员' },
    10303: { desc: '协议解析失败，缺少参数', fix: '请到控制台提交工单联系技术人员' },
    10313: { desc: 'appid为空', fix: '检查common参数是否正确上传，或common中的app_id参数是否正确上传或是否为空' },
    10317: { desc: '版本非法', fix: '联系技术人员' },
    10404: { desc: '无效三元组no category route found', fix: '传入错误三元组，导致无法找到引擎' },
    10500: { desc: '内部同步错误', fix: '联系技术人员' },
    10600: { desc: '事件异常错误', fix: '联系技术人员' },
    10700: { desc: '引擎访问超时', fix: '联系技术人员' },
    11200: { desc: '总调用量超过上限、功能未授权或授权已过期', fix: '查看当前套餐用量是否已到上线' },
    11201: { desc: '日流控超限', fix: '可联系商务提高每日调用次数' },
    11202: { desc: '秒级流控超限', fix: '可联系商务提高每日调用次数' },
    11203: { desc: '授权过期', fix: '查看当前套餐授权日期是否已到上限' },
  };

  function describeError(code, message) {
    if (Object.prototype.hasOwnProperty.call(ERROR_TEXT, code)) {
      const e = ERROR_TEXT[code];
      return `讯飞错误 ${code}：${e.desc}。处理方式：${e.fix}`;
    }
    const raw = message ? `（${message}）` : '';
    return `讯飞返回错误码 ${code}${raw}`;
  }

  function bytesToBase64(bytes) {
    let bin = '';
    const step = 0x8000;
    for (let i = 0; i < bytes.length; i += step) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
    }
    return btoa(bin);
  }

  /** 用 WebCrypto 做 HMAC-SHA256 再 base64（讯飞现行文档要求 hmac-sha256，不是老教程里的 sha1） */
  async function hmacSha256Base64(secret, text) {
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey(
      'raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
    );
    const sig = await crypto.subtle.sign('HMAC', key, enc.encode(text));
    return bytesToBase64(new Uint8Array(sig));
  }

  /**
   * 生成带鉴权参数的讯飞 WebSocket 地址
   * signature_origin = "host: {host}\ndate: {date}\nGET {path} HTTP/1.1"
   */
  async function buildAuthUrl(opts) {
    const apiKey = opts.apiKey;
    const apiSecret = opts.apiSecret;
    const host = opts.host || IAT_HOST;
    const path = opts.path || IAT_PATH;
    const endpoint = opts.endpoint || IAT_ENDPOINT;
    const date = opts.date || new Date().toUTCString();
    const signatureOrigin = `host: ${host}\ndate: ${date}\nGET ${path} HTTP/1.1`;
    const signature = await hmacSha256Base64(apiSecret, signatureOrigin);
    const authOrigin =
      `api_key="${apiKey}", algorithm="hmac-sha256", headers="host date request-line", signature="${signature}"`;
    const authorization = bytesToBase64(new TextEncoder().encode(authOrigin));
    const qs =
      `authorization=${encodeURIComponent(authorization)}` +
      `&date=${encodeURIComponent(date)}` +
      `&host=${encodeURIComponent(host)}`;
    return `${endpoint}?${qs}`;
  }

  /** 简单线性插值重采样（仅在 AudioContext 拿不到 16000Hz 时兜底使用） */
  function resampleLinear(input, inRate, outRate) {
    outRate = outRate || 16000;
    if (inRate === outRate) return input;
    const ratio = inRate / outRate;
    const outLen = Math.max(1, Math.round(input.length / ratio));
    const out = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const pos = i * ratio;
      const i0 = Math.floor(pos);
      const i1 = Math.min(i0 + 1, input.length - 1);
      const frac = pos - i0;
      out[i] = input[i0] * (1 - frac) + input[i1] * frac;
    }
    return out;
  }

  /** Float32(任意采样率) → 16k / 16bit / 单声道 PCM 小端字节 */
  function float32ToPcm16Bytes(f32, inRate) {
    const res = resampleLinear(f32, inRate || 16000, 16000);
    const buf = new ArrayBuffer(res.length * 2);
    const dv = new DataView(buf);
    for (let i = 0; i < res.length; i++) {
      let s = res[i];
      if (s > 1) s = 1;
      else if (s < -1) s = -1;
      dv.setInt16(i * 2, s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff), true);
    }
    return new Uint8Array(buf);
  }

  /** 从讯飞返回的 data.result.ws[] 里拼出本次返回的文字 */
  function extractWsText(data) {
    if (!data || !data.result || !Array.isArray(data.result.ws)) return '';
    let s = '';
    for (const w of data.result.ws) {
      const cw = w && w.cw;
      if (Array.isArray(cw)) {
        for (const c of cw) {
          if (c && typeof c.w === 'string') s += c.w;
        }
      }
    }
    return s;
  }

  /* ---------- 讯飞动态修正（dwa=wpgs）相关常量 ---------- */
  const IAT_DWA = 'wpgs';
  const WORKLET_PROCESSOR = 'dsv-pcm-capture';
  const WORKLET_CHUNK_FRAMES = 1024;

  /**
   * 构造讯飞 business 参数（与扩展 shared/core.js 同契约，独立实现）。
   * - language 缺省或 'zh_cn' 时携带 dwa='wpgs' 开启动态修正；'en_us' 不带 dwa。
   * - eos 优先 opts.eos，否则 cfg.eos，缺省 3000。
   * @param {object} cfg 配置（appId/apiKey/apiSecret/language/eos/endpoint）
   * @param {object} [opts] { eos? }
   */
  function buildBusinessParams(cfg, opts) {
    const c = cfg || {};
    const o = opts || {};
    const language = c.language || 'zh_cn';
    const business = {
      language,
      domain: 'iat',
      accent: 'mandarin',
      eos: Number(o.eos != null ? o.eos : c.eos) || 3000,
      ptt: 1,
      rlang: 'zh-cn',
      nunum: 1,
    };
    if (language === 'zh_cn') business.dwa = IAT_DWA;
    return business;
  }

  /**
   * 讯飞动态修正结果累加器（dwa=wpgs 模式，pgs=apd/rpl + rg 状态机）。
   * 官方协议：result.sn 为正整数序号；pgs='apd'（或缺省）→ put(sn, text)；
   * pgs='rpl' → 先按 rg=[start,end]（闭区间、1 基序号，容错仅 1 个值）删除对应序号片段，
   * 再 put(sn, text)；输出按 sn 升序拼接。无有效 sn 的历史/mock 数据追加到 fallback（兼容）。
   * apply 返回 { text, piece, changed }：changed 为 apply 前后完整文本是否变化；异常入参不抛错。
   * @returns {{apply:function(data):{text:string,piece:string,changed:boolean}, getText:function():string, reset:function():void}}
   */
  function createResultAccumulator() {
    const segs = new Map(); // sn -> text
    let fallback = '';      // 无 sn 数据的追加缓冲

    function currentText() {
      const sns = Array.from(segs.keys()).sort((a, b) => a - b);
      let s = '';
      for (const k of sns) s += segs.get(k);
      return s + fallback;
    }

    function apply(data) {
      const prev = currentText();
      let piece = '';
      try { piece = extractWsText(data); } catch (e) { piece = ''; }
      if (data && data.result) {
        const res = data.result;
        const sn = res.sn;
        if (Number.isInteger(sn) && sn > 0) {
          if (res.pgs === 'rpl' && Array.isArray(res.rg) && res.rg.length) {
            const start = res.rg[0];
            const end = res.rg.length > 1 ? res.rg[1] : res.rg[0];
            if (Number.isInteger(start) && Number.isInteger(end)) {
              for (let k = start; k <= end; k++) segs.delete(k);
            }
          }
          segs.set(sn, piece);
        } else {
          fallback += piece;
        }
      } else {
        fallback += piece;
      }
      const text = currentText();
      return { text, piece, changed: text !== prev };
    }

    function reset() {
      segs.clear();
      fallback = '';
    }

    return { apply, getText: currentText, reset };
  }

  /* Node 环境（单元测试）直接导出纯函数后退出，不执行任何浏览器代码 */
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    if (typeof module !== 'undefined' && module.exports) {
      module.exports = {
        VERSION,
        ERROR_TEXT,
        describeError,
        bytesToBase64,
        hmacSha256Base64,
        buildAuthUrl,
        resampleLinear,
        float32ToPcm16Bytes,
        extractWsText,
        IAT_DWA,
        WORKLET_PROCESSOR,
        WORKLET_CHUNK_FRAMES,
        buildBusinessParams,
        createResultAccumulator,
      };
    }
    return;
  }

  /* =====================================================================
   * 第二部分：浏览器端（Tampermonkey / Violentmonkey 沙箱内运行）
   * ===================================================================== */

  const LOG = '[DeepSeek语音]';
  const CFG_KEY = 'dsv_config_v1';
  const POS_KEY = 'dsv_pos_v1';
  const TEST_KEY = 'dsv_test_mode';
  const MAX_RECORD_MS = 55000; // 讯飞单次会话上限 60 秒，留 5 秒余量
  const FRAME_BYTES = 1280;    // 40ms × 16000Hz × 16bit × 1ch
  const PUMP_MS = 40;

  /**
   * 内嵌 AudioWorklet 模块源码（与扩展 shared/pcm-worklet.js 同逻辑）。
   * 处理器名 dsv-pcm-capture：按 processorOptions.chunkFrames 聚合第一声道 Float32，
   * 满块 postMessage({type:'chunk', samples: buf.buffer, sampleRate}, [buf.buffer])；
   * 不写 outputs，输出保持静音（不把麦克风回放到扬声器）；支持 {type:'stop'} 消息停止采集。
   */
  const PCM_WORKLET_SOURCE = `
class DsvPcmCaptureProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const opts = (options && options.processorOptions) || {};
    this.chunkFrames = Number(opts.chunkFrames) > 0 ? Number(opts.chunkFrames) : ${WORKLET_CHUNK_FRAMES};
    this.buf = new Float32Array(this.chunkFrames);
    this.filled = 0;
    this.stopped = false;
    this.port.onmessage = (e) => {
      if (e && e.data && e.data.type === 'stop') this.stopped = true;
    };
  }
  process(inputs) {
    if (this.stopped) return false;
    const input = inputs[0];
    if (!input || !input.length) return true;
    const ch = input[0];
    if (!ch) return true;
    for (let i = 0; i < ch.length; i++) {
      this.buf[this.filled] = ch[i];
      this.filled++;
      if (this.filled >= this.chunkFrames) {
        const send = this.buf;
        this.buf = new Float32Array(this.chunkFrames);
        this.filled = 0;
        this.port.postMessage(
          { type: 'chunk', samples: send.buffer, sampleRate: sampleRate },
          [send.buffer]
        );
      }
    }
    return true;
  }
}
registerProcessor('${WORKLET_PROCESSOR}', DsvPcmCaptureProcessor);
`;

  /* =====================================================================
   * 视口与设备形态适配（内嵌自 extension/shared/layout.js 的纯函数工厂体，
   * 不依赖 DOM：形态分类 / 折叠跃迁识别 / 可视区度量 / 浮层锚点计算）
   * ===================================================================== */
  const LAY = (function () {
    'use strict';

    /** 响应式断点（CSS px，按宽度分档） */
    const BREAKPOINTS = { medium: 600, expanded: 1024 };

    /** 折叠/展开引起的宽度跃迁阈值（CSS px，低于此值的普通窗口拖拽不算） */
    const FOLD_MIN_DELTA = 120;

    /** .stack 浮层与可视区/输入框的间距常量（px） */
    const STACK_MARGIN = 8;
    const STACK_GAP = 12;

    /**
     * 输入框宽度下限：宽度 ≥ 100 视为已渲染可用。
     * 与 selectors.js 的 MIN_INPUT_WIDTH 同值同口径（那里接受 >=100 的容器查找）；
     * v1.1.0 旧的 updateAnchor 写的是 `width > 100`，这里为消除「选择器能用、锚点却回退」的
     * 1px 不一致统一为 >=100（桌面常规输入框宽 300–700px，不受影响）。
     */
    const MIN_INPUT_WIDTH = 100;

    function clamp(v, lo, hi) {
      if (hi < lo) return lo;
      return Math.min(Math.max(v, lo), hi);
    }

    /**
     * 视口形状分类（纯函数，不做任何 DOM 访问）。
     *
     * @param {object} m
     * @param {number} m.width   视口宽（CSS px，取布局视口 documentElement.clientWidth）
     * @param {number} m.height  视口高（CSS px）
     * @param {boolean} [m.coarse]      matchMedia('(pointer: coarse)')：主指针是触摸
     * @param {boolean} [m.anyFine]     matchMedia('(any-pointer: fine)')：存在精确指针（鼠标/触控板）
     * @param {number} [m.maxTouchPoints] navigator.maxTouchPoints
     * @param {number} [m.segments]     视口段数（水平/竖直 viewport-segments 取较大值，默认 1）
     * @param {boolean} [m.foldableSeen] 运行期是否观测到过折叠/展开跃迁
     * @returns {{layout:'compact'|'medium'|'expanded', formFactor:'phone'|'foldable'|'tablet'|'desktop', touch:boolean, orientation:'portrait'|'landscape'}}
     *
     * 规则：
     *  - touch：主指针 coarse，或存在触点且未检测到精确指针（anyFine === true）时成立；
     *    桌面「触摸屏笔记本」coarse=false 且 anyFine=true → 不按触摸排版（仍可用鼠标）；
     *    anyFine 未传时按 false 处理（只有触点的设备即视为触摸设备）。
     *  - layout（排版断点，按宽度分档）：宽度 < 600 → compact；< 1024 → medium；否则 expanded。
     *  - formFactor（设备/形态名，与排版断点解耦）：
     *      segments ≥ 2（双屏/半折视口分段）或（touch 且运行期见过折叠跃迁）→ foldable；
     *      否则非 touch → desktop（桌面窄窗仍按 compact 排版，但形态记 desktop）；
     *      否则 touch → 最短边 min(宽, 高) < 600 判 phone（横屏手机 844×390 也是 phone，
     *      只是排版用 medium），最短边 ≥ 600 判 tablet。
     *    说明：半折/横屏这种「宽 ≥ 600 但最短边 < 600」的触摸设备在没见过折叠跃迁时只能按
     *    几何判为 phone——这是静态启发式的已知取舍（见过一次折叠后即记为 foldable）。
     *  - orientation：高 ≥ 宽 → portrait，否则 landscape。
     */
    function classifyFormFactor(m) {
      const raw = m || {};
      const width = Number(raw.width) > 0 ? Number(raw.width) : 0;
      const height = Number(raw.height) > 0 ? Number(raw.height) : 0;
      const coarse = !!raw.coarse;
      const anyFine = raw.anyFine === true;
      const maxTouchPoints = Number(raw.maxTouchPoints) > 0 ? Number(raw.maxTouchPoints) : 0;
      const segments = Number(raw.segments) >= 2 ? Number(raw.segments) : 1;
      const touch = coarse || (maxTouchPoints > 0 && !anyFine);

      const layout = width < BREAKPOINTS.medium ? 'compact' : (width < BREAKPOINTS.expanded ? 'medium' : 'expanded');
      const orientation = height >= width ? 'portrait' : 'landscape';
      const minSide = Math.min(width, height);

      let formFactor;
      if (segments >= 2 || (touch && raw.foldableSeen === true)) {
        formFactor = 'foldable';
      } else if (!touch) {
        formFactor = 'desktop';
      } else {
        formFactor = minSide < BREAKPOINTS.medium ? 'phone' : 'tablet';
      }

      return { layout, formFactor, touch, orientation };
    }

    /**
     * 是否为「折叠/展开」型视口跃迁（而非手机横竖屏旋转）。
     * 判据：宽度变化 ≥ FOLD_MIN_DELTA，且横竖方向（宽 ≥ 高）没有翻转。
     *  - 真实折叠/展开会同时改变宽和高（如 344×882 ↔ 884×1104），因此高度允许随之变化；
     *  - 手机横竖屏旋转会翻转横竖方向，被排除；
     *  - 软键盘/地址栏只改高度不改宽度，被排除；
     *  - 桌面拖拽窗口、分屏拖拽（只改宽）也会返回 true（纯几何判定的已知取舍）；
     *    非触摸设备即使触发 true 也只是 foldableSeen 置位，形态仍由 classifyFormFactor
     *    判为 desktop；触摸设备见过一次折叠跃迁后即记忆为 foldable。
     * @param {{width:number,height:number}} prev 上一次视口
     * @param {{width:number,height:number}} next 本次视口
     */
    function isFoldTransition(prev, next) {
      if (!prev || !next) return false;
      const pw = Number(prev.width) || 0;
      const ph = Number(prev.height) || 0;
      const nw = Number(next.width) || 0;
      const nh = Number(next.height) || 0;
      if (pw <= 0 || ph <= 0 || nw <= 0 || nh <= 0) return false;
      if (Math.abs(nw - pw) < FOLD_MIN_DELTA) return false;
      if ((pw >= ph) !== (nw >= nh)) return false;
      return true;
    }

    /**
     * 解析视口度量（纯函数）：
     *  - layout：布局视口尺寸（position:fixed 元素与 getBoundingClientRect 的坐标系参照）；
     *  - view：真实可视区（有 visualViewport 时用它的 offsetLeft/offsetTop/width/height，
     *          软键盘弹出、双指缩放、移动端地址栏收起时比布局视口小）。
     *
     * @param {{visualViewport?:{offsetLeft?:number,offsetTop?:number,width?:number,height?:number}|null, docWidth:number, docHeight:number}} input
     * @returns {{layout:{width:number,height:number}, view:{left:number,top:number,width:number,height:number,right:number,bottom:number}}}
     */
    function resolveMetrics(input) {
      const raw = input || {};
      const docW = Number(raw.docWidth) > 0 ? Number(raw.docWidth) : 1;
      const docH = Number(raw.docHeight) > 0 ? Number(raw.docHeight) : 1;
      const layout = { width: docW, height: docH };
      const vv = raw.visualViewport;
      const vw = vv && Number(vv.width);
      const vh = vv && Number(vv.height);
      if (vv && vw > 0 && vh > 0) {
        const left = Number(vv.offsetLeft) || 0;
        const top = Number(vv.offsetTop) || 0;
        return {
          layout,
          view: { left, top, width: vw, height: vh, right: left + vw, bottom: top + vh },
        };
      }
      return {
        layout,
        view: { left: 0, top: 0, width: docW, height: docH, right: docW, bottom: docH },
      };
    }

    /**
     * 计算浮层 stack（语音胶囊 / 提示 / 设置面板）的固定定位锚点（纯函数）。
     *
     * 坐标约定：
     *  - inputRect 来自 getBoundingClientRect()，相对布局视口；
     *  - view / layout 来自 resolveMetrics()；
     *  - 返回值 left / bottom 用于 position:fixed 元素（相对布局视口）：
     *      stack.style.left = left + 'px';
     *      stack.style.bottom = bottom + 'px';
     *      stack.style.transform 保持 translateX(-50%)（left 为浮层水平中心）。
     *
     * 规则：
     *  1. 输入框可用：宽 ≥ 100（与 selectors.js 同口径）、inputRect.top < view.bottom - margin、
     *     inputRect.bottom > view.top + 60；
     *  2. 可用时：浮层下沿 = 输入框上沿 - gap，但不超过可视区底部 - margin，也不低于可视区顶部 + margin；
     *     bottom = layout.height - 该 y，并夹在 [margin, layout.height - margin]；
     *     left = 输入框水平中心，夹在可视区 [left + 半宽 + margin, right - 半宽 - margin] 内，
     *     半宽 = min(max(stackWidth / 2, 60), view.width / 2 - margin)；可视区过窄时取可视区中心；
     *     说明：浮层高度未知，本函数只约束下沿与水平范围（输入框居中时与 v1.1.0 旧公式逐值一致；
     *     输入框贴边或浮层过宽时按实测半宽夹取，比旧的固定 190px 边距更不易越界）；可视区上沿下移
     *     （双指缩放平移）且空间不足时，浮层上部可能超出可视区顶部，由 CSS 的 max-height(dvh) 兜底；
     *  3. 输入框不可用（未找到 / 太小 / 在可视区外）：返回 { mode: 'css' }，由 CSS 断点与
     *     safe-area 决定默认位置（内容脚本此时清空内联 left/bottom）。
     *
     * @param {{inputRect?:object|null, layout:{width:number,height:number}, view:{left:number,top:number,width:number,height:number,right:number,bottom:number}, stackWidth?:number, gap?:number, margin?:number}} opts
     * @returns {{mode:'input', left:number, bottom:number}|{mode:'css'}}
     */
    function computeStackAnchor(opts) {
      const o = opts || {};
      const layout = o.layout || { width: 0, height: 0 };
      const view = o.view;
      const r = o.inputRect;
      const margin = Number.isFinite(o.margin) ? Number(o.margin) : STACK_MARGIN;
      const gap = Number.isFinite(o.gap) ? Number(o.gap) : STACK_GAP;
      if (!r || !view || !(layout.width > 0) || !(layout.height > 0)) return { mode: 'css' };

      const usable = r.width >= MIN_INPUT_WIDTH && r.top < view.bottom - margin && r.bottom > view.top + 60;
      if (!usable) return { mode: 'css' };

      const rawBottom = Math.max(Math.min(r.top - gap, view.bottom - margin), view.top + margin);
      const bottom = clamp(layout.height - rawBottom, margin, layout.height - margin);

      const stackWidth = Number(o.stackWidth) > 0 ? Number(o.stackWidth) : 300;
      const half = Math.min(Math.max(stackWidth / 2, 60), view.width / 2 - margin);
      const center = r.left + r.width / 2;
      const lo = view.left + half + margin;
      const hi = view.right - half - margin;
      const left = hi < lo ? view.left + view.width / 2 : clamp(center, lo, hi);

      return { mode: 'input', left, bottom };
    }

    return {
      BREAKPOINTS,
      FOLD_MIN_DELTA,
      STACK_MARGIN,
      STACK_GAP,
      MIN_INPUT_WIDTH,
      clamp,
      classifyFormFactor,
      isFoldTransition,
      resolveMetrics,
      computeStackAnchor,
    };
  })();

  /* ---------- 存储（GM_* 优先，退回 localStorage） ---------- */
  const store = {
    get(key, def) {
      try {
        if (typeof GM_getValue === 'function') {
          const v = GM_getValue(key, undefined);
          if (v !== undefined) return v;
        }
      } catch (e) { /* ignore */ }
      try {
        const raw = localStorage.getItem(key);
        return raw === null ? def : JSON.parse(raw);
      } catch (e) { return def; }
    },
    set(key, val) {
      try {
        if (typeof GM_setValue === 'function') { GM_setValue(key, val); return; }
      } catch (e) { /* ignore */ }
      try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { /* ignore */ }
    },
  };

  /* 只注入到 DeepSeek 网页（本地测试页通过 dsv_test_mode 放行） */
  if (window.top !== window.self) return;
  if (location.hostname !== 'chat.deepseek.com' && store.get(TEST_KEY, false) !== true) return;
  if (document.getElementById('dsv-root')) return;

  const DEFAULT_CONFIG = {
    appId: '',
    apiKey: '',
    apiSecret: '',
    language: 'zh_cn',
    eos: 3000,
    autoSend: false,
    endpoint: '', // 仅测试用：覆盖讯飞地址
  };
  let config = Object.assign({}, DEFAULT_CONFIG, store.get(CFG_KEY, {}) || {});

  /* ---------- 视口 / 形态 / 触控状态（供响应式排版与锚点定位共用） ---------- */
  let viewState = {
    width: 0,
    height: 0,
    layout: 'compact',
    formFactor: 'desktop',
    touch: false,
    orientation: 'portrait',
    foldableSeen: false,
  };
  let forceRemount = false;   // 形态/断点跃迁后强制重新探测内嵌挂载位置
  let suppressClickUntil = 0; // 长按手势后短暂抑制合成 click，避免二次触发

  /* =====================================================================
   * 录音 + 讯飞流式识别会话
   * ===================================================================== */
  class VoiceSession {
    constructor(cfg, handlers) {
      this.cfg = cfg;
      this.h = handlers || {};
      this.ws = null;
      this.wsOpen = false;
      this.stream = null;
      this.ctx = null;
      this.source = null;
      this.workletNode = null;
      this.moduleUrl = null;
      this.chunks = [];
      this.queued = 0;
      this.sentFirst = false;
      this.sentFinal = false;
      this.encoderDone = false;
      this.finished = false;
      this.serverDone = false;
      this.text = '';
      this.resultAcc = createResultAccumulator();
      this.framesSent = 0;
      this.bytesSent = 0;
      this.pumpTimer = 0;
      this.maxTimer = 0;
      this.finishTimer = 0;
      this.replyTimer = 0;
    }

    async start() {
      try {
        this.emitState('requesting');
        this.stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
          video: false,
        });
        if (this.finished) { this.teardownAudio(); return; }
        await this.setupAudio();
        if (this.finished) { this.teardownAudio(); return; }

        const endpoint = this.cfg.endpoint || IAT_ENDPOINT;
        const url = await buildAuthUrl({ apiKey: this.cfg.apiKey, apiSecret: this.cfg.apiSecret, endpoint });

        this.emitState('connecting');
        await this.openSocket(url);
        if (this.finished) { this.closeSocket(); return; }

        this.wsOpen = true;
        this.emitState('recording');
        this.pumpTimer = setInterval(() => this.pump(), PUMP_MS);
        this.maxTimer = setTimeout(() => this.stop('timeout'), MAX_RECORD_MS);
      } catch (err) {
        console.warn(LOG, '启动失败', err);
        this.fail(this.explainStartError(err));
      }
    }

    explainStartError(err) {
      const name = err && err.name;
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        return '麦克风权限被拒绝：请点击地址栏左侧的站点图标，把“麦克风”改为允许后重试';
      }
      if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        return '没有找到可用的麦克风设备';
      }
      if (name === 'NotReadableError' || name === 'TrackStartError') {
        return '麦克风被其他程序占用，无法读取';
      }
      if (err && err.message) return err.message;
      return '启动语音识别失败：' + String(err);
    }

    async setupAudio() {
      let ctx;
      try { ctx = new AudioContext({ sampleRate: 16000 }); }
      catch (e) { ctx = new AudioContext(); }
      this.ctx = ctx;
      if (ctx.state === 'suspended') { ctx.resume().catch(() => {}); }

      if (!ctx.audioWorklet || typeof ctx.audioWorklet.addModule !== 'function') {
        throw new Error('当前浏览器不支持 AudioWorklet（请升级到较新版本的 Edge / Chrome）');
      }
      const blob = new Blob([PCM_WORKLET_SOURCE], { type: 'application/javascript' });
      const moduleUrl = URL.createObjectURL(blob);
      this.moduleUrl = moduleUrl;
      try {
        await ctx.audioWorklet.addModule(moduleUrl);
      } catch (e) {
        try { URL.revokeObjectURL(moduleUrl); } catch (re) { /* ignore */ }
        this.moduleUrl = null;
        throw new Error('AudioWorklet 模块加载失败：' + (e && e.message ? e.message : String(e)));
      }
      try { URL.revokeObjectURL(moduleUrl); } catch (re) { /* ignore */ }
      this.moduleUrl = null;

      this.source = ctx.createMediaStreamSource(this.stream);
      this.workletNode = new AudioWorkletNode(ctx, WORKLET_PROCESSOR, {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        channelCount: 1,
        channelCountMode: 'explicit',
        processorOptions: { chunkFrames: WORKLET_CHUNK_FRAMES },
      });
      this.workletNode.port.onmessage = (ev) => {
        if (this.encoderDone || this.finished) return;
        const msg = ev && ev.data;
        if (!msg || msg.type !== 'chunk') return;
        const f32 = msg.samples ? new Float32Array(msg.samples) : new Float32Array(0);
        const pcm = float32ToPcm16Bytes(f32, ctx.sampleRate);
        if (pcm.length) { this.chunks.push(pcm); this.queued += pcm.length; }
      };
      this.source.connect(this.workletNode);
      this.workletNode.connect(ctx.destination); // 静音输出：worklet 不写 outputs，不回放扬声器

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

        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          try { ws.close(); } catch (e) { /* ignore */ }
          reject(new Error('连接讯飞接口超时（6 秒）：请检查网络，确认能访问 wss://iat-api.xfyun.cn'));
        }, 6000);

        ws.onopen = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve();
        };
        ws.onerror = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          reject(new Error(
            '连接讯飞接口失败（握手被拒）：最常见原因是 AppID / APIKey / APISecret 填错，' +
            '或讯飞应用里没有添加「语音听写（流式版）」服务，或本机网络访问不了 iat-api.xfyun.cn'
          ));
        };
        ws.onmessage = (ev) => this.handleMessage(ev.data);
        ws.onclose = (ev) => this.handleClose(ev);
      });
    }

    /** 每 40ms 从缓冲区取一帧 1280 字节发出去 */
    pump() {
      if (!this.wsOpen || this.sentFinal || this.finished) return;
      const ws = this.ws;
      if (!ws || ws.readyState !== 1) return;

      if (!this.sentFirst) {
        if (this.queued >= FRAME_BYTES) {
          this.sendFrame(0, this.take(FRAME_BYTES));
          this.sentFirst = true;
          return;
        }
        if (this.encoderDone) {
          // 极端情况：刚点开就结束，连 40ms 音频都不够
          const rest = this.take(this.queued);
          this.sendFrame(2, rest);
          this.sentFirst = true;
          this.sentFinal = true;
          this.afterFinalSent();
        }
        return;
      }

      if (this.queued >= FRAME_BYTES) {
        this.sendFrame(1, this.take(FRAME_BYTES));
        return;
      }
      if (this.encoderDone) {
        this.sendFrame(2, this.take(this.queued));
        this.sentFinal = true;
        this.afterFinalSent();
      }
    }

    sendFrame(status, bytes) {
      const payload = {
        data: {
          status,
          format: 'audio/L16;rate=16000',
          encoding: 'raw',
          audio: bytesToBase64(bytes),
        },
      };
      if (!this.sentFirst) {
        payload.common = { app_id: this.cfg.appId };
        payload.business = buildBusinessParams(this.cfg);
      }
      this.ws.send(JSON.stringify(payload));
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
        this.fail(describeError(msg.code, msg.message));
        return;
      }
      const data = msg.data;
      if (!data) return;

      const acc = this.resultAcc.apply(data);
      if (acc.changed) {
        this.text = acc.text;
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

    fail(msg) {
      if (this.finished) return;
      this.finished = true;
      this.clearTimers();
      this.teardownAudio();
      this.closeSocket();
      this.emitState('idle');
      if (this.h.onError) this.h.onError(msg);
    }

    emitState(phase) {
      if (this.h.onState) this.h.onState(phase);
    }

    teardownAudio() {
      try {
        if (this.workletNode) {
          try { this.workletNode.port.postMessage({ type: 'stop' }); } catch (e) { /* ignore */ }
          this.workletNode.port.onmessage = null;
          this.workletNode.disconnect();
        }
      } catch (e) { /* ignore */ }
      try { if (this.source) this.source.disconnect(); } catch (e) { /* ignore */ }
      try { if (this.moduleUrl) URL.revokeObjectURL(this.moduleUrl); } catch (e) { /* ignore */ }
      try { if (this.stream) this.stream.getTracks().forEach((t) => t.stop()); } catch (e) { /* ignore */ }
      try { if (this.ctx && this.ctx.state !== 'closed') this.ctx.close().catch(() => {}); } catch (e) { /* ignore */ }
      this.workletNode = null;
      this.source = null;
      this.moduleUrl = null;
      this.stream = null;
      this.ctx = null;
    }

    closeSocket() {
      const ws = this.ws;
      this.wsOpen = false;
      this.ws = null;
      if (!ws) return;
      try { ws.onopen = null; ws.onmessage = null; ws.onclose = null; ws.onerror = null; } catch (e) { /* ignore */ }
      try { if (ws.readyState === 0 || ws.readyState === 1) ws.close(1000, 'bye'); } catch (e) { /* ignore */ }
    }

    clearTimers() {
      clearInterval(this.pumpTimer);
      clearTimeout(this.maxTimer);
      clearTimeout(this.finishTimer);
      clearTimeout(this.replyTimer);
      this.pumpTimer = this.maxTimer = this.finishTimer = this.replyTimer = 0;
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

  /* =====================================================================
   * 「测试连接」：只握手 + 发 40ms 静音，用来判断密钥 / 服务 / 网络是否正常
   * ===================================================================== */
  async function testIflytekConnection(cfg) {
    let url;
    try {
      url = await buildAuthUrl({
        apiKey: cfg.apiKey,
        apiSecret: cfg.apiSecret,
        endpoint: cfg.endpoint || IAT_ENDPOINT,
      });
    } catch (e) {
      return { ok: false, text: '生成签名失败：' + e.message };
    }

    return new Promise((resolve) => {
      let done = false;
      let opened = false;
      let ws;
      const finish = (ok, text) => {
        if (done) return;
        done = true;
        clearTimeout(overall);
        try {
          ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
          if (ws.readyState === 0 || ws.readyState === 1) ws.close(1000, 'bye');
        } catch (e) { /* ignore */ }
        resolve({ ok, text });
      };
      const overall = setTimeout(() => finish(false, '连接超时（8 秒）'), 8000);
      try { ws = new WebSocket(url); }
      catch (e) { resolve({ ok: false, text: '无法创建连接：' + e.message }); return; }

      ws.onopen = () => {
        opened = true;
        try {
          const business = buildBusinessParams(cfg, { eos: 2000 });
          ws.send(JSON.stringify({
            common: { app_id: cfg.appId },
            business,
            data: { status: 0, format: 'audio/L16;rate=16000', encoding: 'raw', audio: bytesToBase64(new Uint8Array(FRAME_BYTES)) },
          }));
          setTimeout(() => {
            try {
              ws.send(JSON.stringify({
                data: { status: 2, format: 'audio/L16;rate=16000', encoding: 'raw', audio: '' },
              }));
            } catch (e) { /* ignore */ }
          }, 120);
          // 若 3.5 秒内没有收到错误码，说明握手与首帧都被接受
          setTimeout(() => finish(true, '连接成功：握手通过，密钥有效，服务可用'), 3500);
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
          finish(false, '握手通过，但讯飞返回错误：' + describeError(msg.code, msg.message));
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

  /* =====================================================================
   * 把识别文字写进 DeepSeek 输入框（React 受控 textarea）
   * ===================================================================== */
  function isVisible(el) {
    if (!el || !el.getBoundingClientRect) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 40 || r.height < 10) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none' && cs.opacity !== '0';
  }

  function findEditable() {
    const areas = Array.from(document.querySelectorAll('textarea')).filter(isVisible);
    if (areas.length) {
      const preferred = areas.find((t) => /DeepSeek|发送消息/i.test(t.getAttribute('placeholder') || ''));
      if (preferred) return preferred;
      areas.sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom);
      return areas[0];
    }
    const editables = Array.from(document.querySelectorAll('[contenteditable="true"]')).filter(isVisible);
    if (editables.length) {
      editables.sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom);
      return editables[0];
    }
    return null;
  }

  function insertIntoTextarea(el, text) {
    const start = typeof el.selectionStart === 'number' ? el.selectionStart : el.value.length;
    const end = typeof el.selectionEnd === 'number' ? el.selectionEnd : el.value.length;
    const before = el.value.slice(0, start);
    const after = el.value.slice(end);
    const next = before + text + after;

    el.focus();
    // React 受控组件：必须用原型上的原生 value setter 绕过 React 的 value tracker，再派发 input 事件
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
      if (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT') insertIntoTextarea(target, text);
      else insertIntoContentEditable(target, text);
      return { ok: true, target };
    } catch (err) {
      console.warn(LOG, '写入输入框失败', err);
      return { ok: false, target };
    }
  }

  function tryAutoSend(target) {
    if (!target) return;
    try {
      target.focus();
      const init = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true, composed: true };
      target.dispatchEvent(new KeyboardEvent('keydown', init));
      target.dispatchEvent(new KeyboardEvent('keypress', init));
      target.dispatchEvent(new KeyboardEvent('keyup', init));
    } catch (e) { console.warn(LOG, '自动发送失败', e); }
  }

  /* =====================================================================
   * 界面：内嵌式语音输入 —— 麦克风按钮在 DeepSeek 输入框右侧工具栏内
   * 录音时文字实时流进输入框；输入框上方悬浮一条紧凑胶囊（声波/计时/取消/完成）
   * Shadow DOM 隔离样式，不受 DeepSeek 页面 CSS 影响
   * ===================================================================== */
  const CSS = `
    :host { all: initial; }
    *, *::before, *::after { box-sizing: border-box; }
    button, input, select { font-family: inherit; }
    .btn, .cap-btn, .cap-gear, .perm-btn, .actions button, .gear, .check { touch-action: manipulation; -webkit-tap-highlight-color: transparent; }
    .stack { position: fixed; left: 50%; bottom: 180px; transform: translateX(-50%); display: flex; flex-direction: column; align-items: center; gap: 10px; width: max-content; max-width: 92vw; pointer-events: none; font-family: system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", "PingFang SC", sans-serif; font-size: 13px; line-height: 1.45; color: #e5e7eb; }
    .stack > * { pointer-events: auto; }

    /* ---------- 录音胶囊（输入框上方的底部语音条） ---------- */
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
    .input-wrap { display: flex; align-items: center; gap: 8px; }
    .input-wrap input { flex: 1; min-width: 0; width: auto; }
    .pw-toggle { flex: none; height: 26px; padding: 0 10px; border: 1px solid #3d4045; border-radius: 7px; background: #2a2c2f; color: #9ca3af; font-size: 12px; cursor: pointer; outline: none; }
    .pw-toggle:hover { background: rgba(255, 255, 255, .09); color: #e5e7eb; }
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

    /* ---------- 响应式：手机 / 平板 / 折叠屏 / 桌面 与触控适配 ---------- */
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
      .pw-toggle { height: 42px; font-size: 13px; }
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

  const host = document.createElement('div');
  host.id = 'dsv-root';
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483640;pointer-events:none;';

  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = `
    <style>${CSS}</style>
    <div class="stack" id="stack">
      <div class="panel" id="panel" hidden>
        <div class="panel-title"><span>讯飞语音输入 · 设置</span><small>v${VERSION}</small></div>
        <label class="field"><span>AppID</span><div class="input-wrap"><input id="in-appid" type="password" autocomplete="off" spellcheck="false" placeholder="讯飞控制台 → 应用管理"><button id="pw-appid" type="button" class="pw-toggle" data-for="in-appid" aria-label="显示或隐藏">显示</button></div></label>
        <label class="field"><span>APIKey</span><div class="input-wrap"><input id="in-apikey" type="password" autocomplete="off" spellcheck="false" placeholder="32 位字符串"><button id="pw-apikey" type="button" class="pw-toggle" data-for="in-apikey" aria-label="显示或隐藏">显示</button></div></label>
        <label class="field"><span>APISecret</span><div class="input-wrap"><input id="in-apisecret" type="password" autocomplete="off" spellcheck="false" placeholder="32 位字符串"><button id="pw-apisecret" type="button" class="pw-toggle" data-for="in-apisecret" aria-label="显示或隐藏">显示</button></div></label>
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
  const pwAppId = $('pw-appid');
  const pwApiKey = $('pw-apikey');
  const pwApiSecret = $('pw-apisecret');
  const inLang = $('in-lang');
  const inEos = $('in-eos');
  const inAutoSend = $('in-autosend');
  const btnTest = $('btn-test');
  const btnSave = $('btn-save');
  const testResult = $('test-result');

  // 声波条：24 根，高矮与节奏错开，蓝紫渐变声波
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
   * 输入框内嵌麦克风按钮（在 DeepSeek 右下角附件/发送按钮组里，随输入框工具栏排布）
   * ===================================================================== */
  const INLINE_ID = 'dsv-inline-mic';
  const inlineStyle = document.createElement('style');
  inlineStyle.id = 'dsv-inline-style';
  inlineStyle.textContent = `
    #${INLINE_ID} { width: 34px; height: 34px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; flex: none; cursor: pointer; position: relative; touch-action: manipulation; -webkit-tap-highlight-color: transparent; color: #9ca3af; background: transparent; transition: background .15s, color .15s, box-shadow .2s; user-select: none; -webkit-user-select: none; outline: none; }
    #${INLINE_ID}:hover { background: rgba(128, 128, 128, .18); color: #e5e7eb; }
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
      const cs = getComputedStyle(b);
      if (cs.visibility === 'hidden' || cs.display === 'none' || cs.opacity === '0') return false;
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

  /* ---------- 视口 / 形态探测（matchMedia + visualViewport + 折叠分段信号） ---------- */
  function currentMetrics() {
    const docW = document.documentElement.clientWidth || window.innerWidth || 0;
    const docH = document.documentElement.clientHeight || window.innerHeight || 0;
    return LAY.resolveMetrics({ visualViewport: window.visualViewport || null, docWidth: docW, docHeight: docH });
  }

  function refreshLayoutState() {
    const docW = document.documentElement.clientWidth || window.innerWidth || 0;
    const docH = document.documentElement.clientHeight || window.innerHeight || 0;
    const mq = window.matchMedia || (typeof matchMedia === 'function' ? matchMedia : null);
    const coarse = !!(mq && mq('(pointer: coarse)').matches);
    const anyFine = !!(mq && mq('(any-pointer: fine)').matches);
    const maxTouchPoints = navigator.maxTouchPoints || 0;
    let segments = 1;
    if (mq && (mq('(horizontal-viewport-segments: 2)').matches || mq('(vertical-viewport-segments: 2)').matches)) segments = 2;
    const prev = { width: viewState.width, height: viewState.height };
    if (LAY.isFoldTransition(prev, { width: docW, height: docH })) viewState.foldableSeen = true;
    const cls = LAY.classifyFormFactor({
      width: docW, height: docH, coarse, anyFine, maxTouchPoints, segments,
      foldableSeen: viewState.foldableSeen,
    });
    viewState.width = docW;
    viewState.height = docH;
    viewState.layout = cls.layout;
    viewState.formFactor = cls.formFactor;
    viewState.touch = cls.touch;
    viewState.orientation = cls.orientation;
    if (host) {
      host.dataset.form = cls.formFactor;
      host.dataset.layout = cls.layout;
      host.dataset.touch = cls.touch ? '1' : '0';
    }
  }

  function updateAnchor() {
    refreshLayoutState();
    const ta = findEditable();
    const inputRect = ta ? ta.getBoundingClientRect() : null;
    const stackW = stackEl.getBoundingClientRect().width || 300;
    const metrics = currentMetrics();
    const anchor = LAY.computeStackAnchor({ inputRect, layout: metrics.layout, view: metrics.view, stackWidth: stackW });
    if (anchor.mode === 'input') {
      stackEl.style.left = Math.round(anchor.left) + 'px';
      stackEl.style.bottom = Math.round(anchor.bottom) + 'px';
    } else {
      stackEl.style.left = '';
      stackEl.style.bottom = '';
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
    resetPwFields();
    if (focusFirst) setTimeout(() => { try { inAppId.focus(); } catch (e) { /* ignore */ } }, 30);
  }

  const PW_PAIRS = [
    [inAppId, pwAppId],
    [inApiKey, pwApiKey],
    [inApiSecret, pwApiSecret],
  ];

  function resetPwFields() {
    for (const [input, btn] of PW_PAIRS) {
      try {
        input.type = 'password';
        btn.textContent = '显示';
        btn.setAttribute('aria-label', '显示或隐藏');
      } catch (e) { /* ignore */ }
    }
  }

  function bindPwToggle(btn, input) {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      try {
        const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        btn.textContent = show ? '隐藏' : '显示';
        btn.setAttribute('aria-label', show ? '隐藏密钥' : '显示密钥');
      } catch (err) { /* ignore */ }
    });
  }

  bindPwToggle(pwAppId, inAppId);
  bindPwToggle(pwApiKey, inApiKey);
  bindPwToggle(pwApiSecret, inApiSecret);

  function closeSettings() {
    panel.hidden = true;
    resetPwFields();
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
    if (ui.session) {
      if (ui.phase !== 'idle') return;
      ui.session = null;
    }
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
        if (phase === 'idle') { ui.session = null; }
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
  /* 长按（触屏/触控笔）打开/关闭设置；长按后短暂抑制合成 click，避免误触麦克风 */
  function bindLongPress(el, fn) {
    let timer = 0;
    let startX = 0;
    let startY = 0;
    let armed = false;
    function clear() {
      if (timer) { clearTimeout(timer); timer = 0; }
      armed = false;
    }
    el.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch' && e.pointerType !== 'pen') return;
      armed = true;
      startX = e.clientX;
      startY = e.clientY;
      timer = setTimeout(() => {
        timer = 0;
        armed = false;
        suppressClickUntil = Date.now() + 700;
        fn();
      }, 550);
    });
    el.addEventListener('pointermove', (e) => {
      if (!armed) return;
      if (Math.abs(e.clientX - startX) > 10 || Math.abs(e.clientY - startY) > 10) clear();
    });
    el.addEventListener('pointerup', clear);
    el.addEventListener('pointercancel', clear);
    el.addEventListener('pointerleave', clear);
  }

  const toggleSettings = () => { if (panel.hidden) openSettings(!viewState.touch); else closeSettings(); };

  inlineBtn.addEventListener('click', (e) => {
    if (Date.now() < suppressClickUntil) { e.preventDefault(); e.stopPropagation(); return; }
    e.preventDefault();
    e.stopPropagation();
    onMicClick();
  });
  inlineBtn.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    e.stopPropagation();
    toggleSettings();
  });
  inlineBtn.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); onMicClick(); }
  });
  micBtn.addEventListener('click', (e) => {
    if (Date.now() < suppressClickUntil) { e.preventDefault(); e.stopPropagation(); return; }
    e.preventDefault(); onMicClick();
  });
  micBtn.addEventListener('contextmenu', (e) => { e.preventDefault(); toggleSettings(); });
  gearBtn.addEventListener('click', (e) => { e.stopPropagation(); toggleSettings(); });

  bindLongPress(inlineBtn, toggleSettings);
  bindLongPress(micBtn, toggleSettings);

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
    toggleSettings();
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

  /* ---------- 视口变化：rAF 合并每帧一次，形态/断点跃迁或宽度漂移 ≥48px 时强制重挂载 ---------- */
  let viewportRaf = 0;
  function onViewportChange() {
    if (viewportRaf) return;
    viewportRaf = requestAnimationFrame(() => {
      viewportRaf = 0;
      const oldKey = viewState.layout + '|' + viewState.formFactor;
      const oldWidth = viewState.width;
      refreshLayoutState();
      const newKey = viewState.layout + '|' + viewState.formFactor;
      if (newKey !== oldKey || Math.abs(viewState.width - oldWidth) >= 48) forceRemount = true;
      ensureMicMounted();
      updateAnchor();
    });
  }
  window.addEventListener('resize', onViewportChange);
  window.addEventListener('orientationchange', onViewportChange);
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', onViewportChange, { passive: true });
    window.visualViewport.addEventListener('scroll', onViewportChange, { passive: true });
  }
  try {
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(onViewportChange);
      ro.observe(document.documentElement);
    }
  } catch (e) { /* ignore */ }

  /* =====================================================================
   * 挂载 & 防止被 DeepSeek 路由重渲染移除：低频兜底 + 三类 observer + rAF 合并
   * ===================================================================== */
  document.documentElement.appendChild(host);
  ensureMicMounted();
  updateAnchor();

  /* ---------- 刷新调度：rAF 合并，避免每次 mutation / 事件同步强制布局 ---------- */
  let refreshRaf = 0;
  function scheduleRefresh() {
    if (refreshRaf) return;
    const run = () => {
      refreshRaf = 0;
      ensureMicMounted();
      updateAnchor();
    };
    if (typeof requestAnimationFrame === 'function') refreshRaf = requestAnimationFrame(run);
    else refreshRaf = setTimeout(run, 16);
  }

  /* ---------- 低频兜底：5s 一次；页面隐藏时暂停，回到可见后补一次 ---------- */
  let pollTimer = 0;
  let pageVisible = document.visibilityState !== 'hidden';
  function pollTick() {
    if (!pageVisible) return;
    scheduleRefresh();
  }
  function armPoll() {
    if (!pollTimer) pollTimer = setInterval(pollTick, 5000);
  }
  function disarmPoll() {
    if (pollTimer) { clearInterval(pollTimer); pollTimer = 0; }
  }
  document.addEventListener('visibilitychange', () => {
    pageVisible = document.visibilityState !== 'hidden';
    if (pageVisible) scheduleRefresh();
  });

  /* ---------- 输入框元素级 ResizeObserver + IntersectionObserver ---------- */
  let inputRO = null;
  let inputIO = null;
  let observedInput = null;
  let inputInView = true;
  function rebindInputObservers() {
    const ta = findEditable();
    if (ta === observedInput && ta && ta.isConnected) return;
    if (inputRO) { try { inputRO.disconnect(); } catch (e) { /* ignore */ } inputRO = null; }
    if (inputIO) { try { inputIO.disconnect(); } catch (e) { /* ignore */ } inputIO = null; }
    observedInput = ta;
    inputInView = true;
    if (!ta) return;
    try {
      if (typeof ResizeObserver !== 'undefined') {
        inputRO = new ResizeObserver(() => scheduleRefresh());
        inputRO.observe(ta);
      }
    } catch (e) { /* ignore */ }
    try {
      if (typeof IntersectionObserver !== 'undefined') {
        inputIO = new IntersectionObserver((entries) => {
          for (const en of entries) inputInView = en.isIntersecting;
          scheduleRefresh();
        });
        inputIO.observe(ta);
      }
    } catch (e) { /* ignore */ }
  }

  /* ---------- MutationObserver：SPA 重挂载 / 输入框替换 / 内嵌麦克风被移除，120ms 防抖 ---------- */
  let mo = null;
  let moDebounce = 0;
  function onMutation() {
    if (moDebounce) return;
    moDebounce = setTimeout(() => {
      moDebounce = 0;
      if (!pageVisible) return;
      ensureMicMounted();
      rebindInputObservers();
      scheduleRefresh();
    }, 120);
  }
  function armMutationObserver() {
    if (mo) return;
    try {
      mo = new MutationObserver(onMutation);
      mo.observe(document.documentElement, { childList: true, subtree: true });
    } catch (e) { mo = null; }
  }
  function disarmMutationObserver() {
    if (mo) { try { mo.disconnect(); } catch (e) { /* ignore */ } mo = null; }
    if (moDebounce) { clearTimeout(moDebounce); moDebounce = 0; }
  }

  function armRefresh() {
    armPoll();
    armMutationObserver();
    rebindInputObservers();
  }
  function teardownRefresh() {
    disarmPoll();
    disarmMutationObserver();
    if (inputRO) { try { inputRO.disconnect(); } catch (e) { /* ignore */ } inputRO = null; }
    if (inputIO) { try { inputIO.disconnect(); } catch (e) { /* ignore */ } inputIO = null; }
    observedInput = null;
    if (refreshRaf) {
      try { if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(refreshRaf); } catch (e) { /* ignore */ }
      clearTimeout(refreshRaf);
      refreshRaf = 0;
    }
  }

  armRefresh();

  /* pagehide：清理定时器与观察器；bfcache 恢复（pageshow persisted）时重新武装 */
  window.addEventListener('pagehide', () => {
    teardownRefresh();
    if (ui.session) ui.session.cancel();
  });
  window.addEventListener('pageshow', (e) => {
    if (e && e.persisted) {
      teardownRefresh();
      armRefresh();
      scheduleRefresh();
    }
  });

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

  console.info(`${LOG} v${VERSION} 已加载（讯飞语音听写流式版 · 内嵌式输入界面）`);
})();
