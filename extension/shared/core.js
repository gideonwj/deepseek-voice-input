/* =====================================================================
 * DeepSeek 语音输入 · 扩展共享纯逻辑（与 DOM / 浏览器 API 无关）
 * 同时供：background service worker、offscreen 文档、content script、options 页
 * Node 单元测试下走 module.exports；浏览器下挂到 self.DSV。
 * 不包含任何真实密钥。
 * ===================================================================== */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.DSV = api;
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const VERSION = '1.1.0';
  const IAT_HOST = 'iat-api.xfyun.cn';
  const IAT_PATH = '/v2/iat';
  const IAT_ENDPOINT = 'wss://iat-api.xfyun.cn/v2/iat';
  const CONSOLE_URL = 'https://console.xfyun.cn/services/iat';
  const CFG_KEY = 'dsv_config_v1';
  const MAX_RECORD_MS = 55000; // 讯飞单次会话上限 60 秒，留 5 秒余量
  const FRAME_BYTES = 1280;    // 40ms × 16000Hz × 16bit × 1ch
  const PUMP_MS = 40;

  /** 讯飞 WebAPI 常见错误码 → 中文说明（未知错误码会带原始 message 一起显示） */
  const ERROR_TEXT = {
    10005: '参数错误',
    10006: '参数非法',
    10007: '参数值非法',
    10114: '会话超时',
    10160: '请求参数错误',
    10163: '参数校验失败',
    10165: '无效的会话',
    10200: '读取数据超时',
    10313: '会话超过 60 秒上限',
    10700: '讯飞引擎处理错误',
    11200: '授权失败——应用没有添加「语音听写（流式版）」服务，或所选语种/方言未获授权',
    11201: '调用受限——当日免费额度可能用完，或同时识别的并发数超限',
  };

  function describeError(code, message) {
    if (Object.prototype.hasOwnProperty.call(ERROR_TEXT, code)) {
      return `讯飞错误 ${code}：${ERROR_TEXT[code]}`;
    }
    const raw = message ? `（${message}）` : '';
    return `讯飞返回错误码 ${code}${raw}`;
  }

  /**
   * 把麦克风 getUserMedia 的失败归类（不依赖 DOM）。
   * 返回 'mic-permission' | 'mic-not-found' | 'mic-busy' | 'mic-constraint' | 'mic-security' | 'mic-aborted' | ''
   */
  function micErrorCode(err) {
    const name = err && err.name;
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') return 'mic-permission';
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') return 'mic-not-found';
    if (name === 'NotReadableError' || name === 'TrackStartError') return 'mic-busy';
    if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') return 'mic-constraint';
    if (name === 'SecurityError') return 'mic-security';
    if (name === 'AbortError') return 'mic-aborted';
    return '';
  }

  /**
   * 麦克风采集失败 → 中文说明（options 授权按钮、offscreen 启动失败、设置面板共用）。
   * 注意：MV3 的 offscreen 文档不能弹权限提示，必须先在可见的扩展页面（options）点「授权麦克风」允许一次。
   */
  function describeMicError(err) {
    const code = micErrorCode(err);
    if (code === 'mic-permission') {
      return '麦克风权限被拒绝：请点「授权麦克风」并在浏览器弹出的提示里选择「允许」。如果不再弹出提示，请打开 Edge 设置 → Cookie 和网站权限 → 麦克风（地址栏输入 edge://settings/content/microphone），在“允许使用麦克风”里允许本扩展后重试。';
    }
    if (code === 'mic-not-found') {
      return '没有找到可用的麦克风设备：请检查麦克风是否已连接并在系统声音设置里启用。';
    }
    if (code === 'mic-busy') {
      return '麦克风无法读取：可能被其他程序占用，或系统隐私设置禁止了麦克风访问。请关闭占用麦克风的程序，并在 Windows 设置 → 隐私和安全性 → 麦克风里允许桌面应用访问后重试。';
    }
    if (code === 'mic-constraint') {
      return '当前麦克风不支持所需的音频参数，请换一个输入设备后重试。';
    }
    if (code === 'mic-security') return '当前页面安全策略不允许使用麦克风。';
    if (code === 'mic-aborted') return '麦克风启动被中断，请再试一次。';
    if (err && err.message) return '麦克风启动失败：' + err.message;
    return '麦克风启动失败，请再试一次。';
  }

  function bytesToBase64(bytes) {
    let bin = '';
    const step = 0x8000;
    for (let i = 0; i < bytes.length; i += step) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
    }
    return btoa(bin);
  }

  /** 用 WebCrypto 做 HMAC-SHA256 再 base64（讯飞现行文档要求 hmac-sha256） */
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

  const DEFAULT_CONFIG = {
    appId: '',
    apiKey: '',
    apiSecret: '',
    language: 'zh_cn',
    eos: 3000,
    autoSend: false,
    endpoint: '', // 仅测试用：覆盖讯飞地址，正式配置为空
  };

  function configReady(cfg) {
    return !!(cfg && cfg.appId && cfg.apiKey && cfg.apiSecret);
  }

  return {
    VERSION,
    IAT_HOST,
    IAT_PATH,
    IAT_ENDPOINT,
    CONSOLE_URL,
    CFG_KEY,
    MAX_RECORD_MS,
    FRAME_BYTES,
    PUMP_MS,
    ERROR_TEXT,
    describeError,
    micErrorCode,
    describeMicError,
    bytesToBase64,
    hmacSha256Base64,
    buildAuthUrl,
    resampleLinear,
    float32ToPcm16Bytes,
    extractWsText,
    DEFAULT_CONFIG,
    configReady,
  };
});
