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

  const VERSION = '2.1.0';
  const IAT_HOST = 'iat-api.xfyun.cn';
  const IAT_PATH = '/v2/iat';
  const IAT_ENDPOINT = 'wss://iat-api.xfyun.cn/v2/iat';
  const CONSOLE_URL = 'https://console.xfyun.cn/services/iat';
  const CFG_KEY = 'dsv_config_v1';
  const MAX_RECORD_MS = 55000; // 讯飞单次会话上限 60 秒，留 5 秒余量
  const FRAME_BYTES = 1280;    // 40ms × 16000Hz × 16bit × 1ch
  const PUMP_MS = 40;
  const IAT_DWA = 'wpgs';       // 动态修正开关取值（仅中文普通话支持）
  const WORKLET_PROCESSOR = 'dsv-pcm-capture'; // AudioWorkletProcessor 注册名
  const WORKLET_CHUNK_FRAMES = 640; // 16k 下 40ms 一块（与 1280 字节 / 40ms 发送帧对齐）
  const WORKLET_MODULE = 'shared/pcm-worklet.js';

  /* ---------- 主题偏好（与油猴端同名同语义） ---------- */
  const THEMES = ['auto', 'light', 'dark'];

  /** 非法主题值回落 'auto'；合法值原样返回 */
  function normalizeTheme(v) {
    return THEMES.indexOf(v) >= 0 ? v : 'auto';
  }

  /**
   * 解析最终主题：手动 light/dark 直接采用；auto 跟随系统（systemDark 为系统是否深色）。
   * 返回 'dark' | 'light'。
   */
  function resolveTheme(pref, systemDark) {
    const p = normalizeTheme(pref);
    if (p === 'dark') return 'dark';
    if (p === 'light') return 'light';
    return systemDark ? 'dark' : 'light';
  }

  /* ---------- 更新检查（与油猴端同名同语义；纯函数，不碰网络） ---------- */
  const REPO_OWNER = 'gideonwj';
  const REPO_NAME = 'deepseek-voice-input';
  const REPO_URL = 'https://github.com/gideonwj/deepseek-voice-input';
  const UPDATE_INTERVAL_MS = 24 * 60 * 60 * 1000;
  const UPDATE_API_BASE = 'https://api.github.com';
  const UPDATE_STATE_KEY = 'dsv_update_v1';
  const UPDATE_COMMITS_PATH = '/repos/gideonwj/deepseek-voice-input/commits/main';
  const UPDATE_MANIFEST_PATH = '/repos/gideonwj/deepseek-voice-input/contents/extension/manifest.json?ref=main';

  /**
   * 讯飞「语音听写（流式版）」WebAPI 官方错误码表（逐条照录官方原文，不改写）。
   * 来源：https://www.xfyun.cn/doc/asr/voicedictation/API.html#错误码 （2027-01-02 抓取）
   * 字段：desc = 官方表格「错误描述」列；fix = 官方「处理方案」列里的「处理方式」。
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

  /** 版本号比较：去前导 v，按主次修订数字逐项比较；返回 1 / 0 / -1 */
  function compareVersions(a, b) {
    const norm = (v) => String(v == null ? '' : v).replace(/^[vV]/, '').split('.')
      .map((x) => parseInt(x, 10) || 0);
    const pa = norm(a);
    const pb = norm(b);
    const len = Math.max(pa.length, pb.length);
    for (let i = 0; i < len; i++) {
      const x = pa[i] || 0;
      const y = pb[i] || 0;
      if (x > y) return 1;
      if (x < y) return -1;
    }
    return 0;
  }

  /** base64（可能含空白）→ UTF-8 文本；非法 base64 交由 atob 抛错 */
  function decodeBase64Utf8(b64) {
    const clean = String(b64 == null ? '' : b64).replace(/\s+/g, '');
    const bin = atob(clean);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder('utf-8').decode(bytes);
  }

  /** 解析 GitHub commits/main 响应；不合法抛错 */
  function parseGitHubCommit(json) {
    if (!json || typeof json !== 'object') throw new Error('commit 响应不是对象');
    const sha = typeof json.sha === 'string' ? json.sha : '';
    if (!/^[0-9a-fA-F]{7,64}$/.test(sha)) throw new Error('commit sha 非法');
    const commit = json.commit || {};
    const rawMessage = typeof commit.message === 'string' ? commit.message : '';
    const firstLine = rawMessage.split(/\r?\n/)[0].trim();
    const message = firstLine.length > 140 ? firstLine.slice(0, 140) : firstLine;
    const url = (typeof json.html_url === 'string' && json.html_url) ? json.html_url : REPO_URL;
    const date = (commit.committer && commit.committer.date) || (commit.author && commit.author.date) || '';
    return { sha, message, url, date: typeof date === 'string' ? date : '' };
  }

  /** 解析 manifest 版本：支持 contents API 的 base64 content，也支持直接 {version}；返回去前导 v 的非空版本 */
  function parseGitHubManifestVersion(json) {
    if (!json || typeof json !== 'object') throw new Error('manifest 响应不是对象');
    let version = '';
    if (typeof json.content === 'string') {
      let obj;
      try { obj = JSON.parse(decodeBase64Utf8(json.content)); }
      catch (e) { throw new Error('manifest base64 内容不是合法 JSON'); }
      version = obj && typeof obj.version === 'string' ? obj.version : '';
    } else if (typeof json.version === 'string') {
      version = json.version;
    }
    version = version.replace(/^[vV]/, '').trim();
    if (!version) throw new Error('manifest 版本号为空');
    return version;
  }

  /**
   * 用远端提交/版本对比本地版本，产出更新提示状态。
   * remote: { sha, version, message, url, date }；prevState 为上次持久化状态。
   * 返回 { state, hasUpdate, ignored }；首次检查同版本（lastSeenSha 为空）作为基线不提示。
   */
  function evaluateUpdate(localVersion, prevState, remote, now) {
    prevState = prevState || {};
    remote = remote || {};
    const versionNewer = compareVersions(remote.version, localVersion) > 0;
    const sameVersionMoved =
      (compareVersions(remote.version, localVersion) === 0 || !remote.version) &&
      !!prevState.lastSeenSha && !!remote.sha && remote.sha !== prevState.lastSeenSha;
    const hasUpdate = versionNewer || sameVersionMoved;
    const isIgnored = !!(prevState.ignoredSha && prevState.ignoredSha === remote.sha);
    const state = {
      lastAttemptAt: now,
      lastSuccessAt: now,
      lastSeenSha: remote.sha || prevState.lastSeenSha || '',
      ignoredSha: prevState.ignoredSha || '',
      available: hasUpdate && !isIgnored,
      sha: remote.sha || '',
      version: remote.version || '',
      message: remote.message || '',
      url: remote.url || REPO_URL,
      date: remote.date || '',
    };
    return { state, hasUpdate, ignored: isIgnored };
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

  /**
   * 组装讯飞听写 business 业务参数。
   * dwa=wpgs（流式动态修正）仅中文普通话支持；language 缺省或为 zh_cn 时才追加，
   * en_us 等其它语言不得带 dwa。eos 优先取 opts.eos，其次 cfg.eos，兜底 3000ms。
   */
  function buildBusinessParams(cfg, opts) {
    cfg = cfg || {};
    opts = opts || {};
    const language = cfg.language || 'zh_cn';
    const business = {
      language,
      domain: 'iat',
      accent: 'mandarin',
      eos: Number(opts.eos != null ? opts.eos : cfg.eos) || 3000,
      ptt: 1,
      rlang: 'zh-cn',
      nunum: 1,
    };
    if (language === 'zh_cn') business.dwa = IAT_DWA;
    return business;
  }

  /**
   * 动态修正（dwa=wpgs）结果累加器。
   * 官方协议（《语音听写（流式版）WebAPI》）：
   *  - result.sn 为正整数序号；pgs='apd'（或缺省）→ put(sn, text)；
   *  - pgs='rpl' → 先按 rg=[start,end]（闭区间、1 基序号，容错仅 1 个值）删除对应序号片段，
   *    再 put(sn, text)；输出按 sn 升序拼接。
   * 无 sn 的历史 / mock 数据按旧行为追加（fallback），保证兼容。
   * apply 返回 { text, piece, changed }：changed 为 apply 前后完整文本是否变化。
   */
  function createResultAccumulator() {
    const segs = new Map(); // sn -> text
    let fallback = '';      // 无 sn 数据的追加缓冲

    function currentText() {
      const sns = [...segs.keys()].sort((a, b) => a - b);
      let s = '';
      for (const k of sns) s += segs.get(k);
      return s + fallback;
    }

    function apply(data) {
      const prev = currentText();
      const piece = extractWsText(data);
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

    return {
      apply,
      getText: currentText,
      reset() {
        segs.clear();
        fallback = '';
      },
    };
  }

  const DEFAULT_CONFIG = {
    appId: '',
    apiKey: '',
    apiSecret: '',
    language: 'zh_cn',
    eos: 3000,
    autoSend: false,
    endpoint: '', // 仅测试用：覆盖讯飞地址，正式配置为空
    theme: 'auto', // 'auto' | 'light' | 'dark'
    updateCheck: true, // 每日更新检查默认开启
    updateApiBase: '', // 仅测试覆盖更新 API 的 base，正式为空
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
    IAT_DWA,
    WORKLET_PROCESSOR,
    WORKLET_CHUNK_FRAMES,
    WORKLET_MODULE,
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
    buildBusinessParams,
    createResultAccumulator,
    DEFAULT_CONFIG,
    configReady,
    THEMES,
    normalizeTheme,
    resolveTheme,
    REPO_OWNER,
    REPO_NAME,
    REPO_URL,
    UPDATE_INTERVAL_MS,
    UPDATE_API_BASE,
    UPDATE_STATE_KEY,
    UPDATE_COMMITS_PATH,
    UPDATE_MANIFEST_PATH,
    compareVersions,
    decodeBase64Utf8,
    parseGitHubCommit,
    parseGitHubManifestVersion,
    evaluateUpdate,
  };
});
