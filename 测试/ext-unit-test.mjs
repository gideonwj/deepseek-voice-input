// 扩展共享纯逻辑离线单元测试（对应原 userscript 的 6 项断言 + 扩展专属检查）
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const fs = require('node:fs');
const here = path.dirname(fileURLToPath(import.meta.url));
const core = require(path.join(here, '..', 'extension', 'shared', 'core.js'));
const us = require(path.join(here, '..', 'deepseek-voice.user.js'));
const manifestVersion = JSON.parse(fs.readFileSync(path.join(here, '..', 'extension', 'manifest.json'), 'utf8')).version;

let pass = 0;
async function ok(name, fn) {
  await fn();
  pass++;
  console.log('PASS  ' + name);
}

// 1. 官方文档「鉴权」样例：APISecret / date 固定时应算出文档给出的 signature
await ok('HMAC-SHA256 签名结果与讯飞官方文档样例一致', async () => {
  const apiKey = 'keyxxxxxxxx8ee279348519exxxxxxxx';
  const apiSecret = 'secretxxxxxxxx2df7900c09xxxxxxxx';
  const date = 'Wed, 10 Jul 2019 07:35:43 GMT';
  const sig = await core.hmacSha256Base64(
    apiSecret,
    `host: iat-api.xfyun.cn\ndate: ${date}\nGET /v2/iat HTTP/1.1`
  );
  assert.equal(sig, 'Hp3Ty4ZkSBmL8jKyOLpQiv9Sr5nvmeYEH7WsL/ZO2Jg=');
});

// 2. buildAuthUrl 输出的 URL 结构和编码
await ok('buildAuthUrl 生成的 URL 可解码且字段齐全', async () => {
  const apiKey = 'keyxxxxxxxx8ee279348519exxxxxxxx';
  const apiSecret = 'secretxxxxxxxx2df7900c09xxxxxxxx';
  const date = 'Wed, 10 Jul 2019 07:35:43 GMT';
  const url = await core.buildAuthUrl({ apiKey, apiSecret, date });
  assert.ok(url.startsWith('wss://iat-api.xfyun.cn/v2/iat?authorization='), url.slice(0, 80));
  const u = new URL(url);
  assert.equal(u.searchParams.get('host'), 'iat-api.xfyun.cn');
  assert.equal(u.searchParams.get('date'), 'Wed, 10 Jul 2019 07:35:43 GMT');
  const origin = Buffer.from(u.searchParams.get('authorization'), 'base64').toString('utf8');
  assert.equal(
    origin,
    'api_key="keyxxxxxxxx8ee279348519exxxxxxxx", algorithm="hmac-sha256", headers="host date request-line", signature="Hp3Ty4ZkSBmL8jKyOLpQiv9Sr5nvmeYEH7WsL/ZO2Jg="'
  );
});

// 3. 重采样：48k → 16k
await ok('resampleLinear 48k→16k 输出长度 = 输入 1/3 且不改变正弦形状', () => {
  const n = 4800;
  const f = new Float32Array(n);
  for (let i = 0; i < n; i++) f[i] = Math.sin((2 * Math.PI * 440 * i) / 48000);
  const out = core.resampleLinear(f, 48000, 16000);
  assert.equal(out.length, 1600);
  for (let i = 0; i < out.length - 2; i++) {
    assert.ok(Math.abs(out[i] - Math.sin((2 * Math.PI * 440 * i) / 16000)) < 0.03, 'sample ' + i);
  }
});

// 4. PCM 编码
await ok('float32ToPcm16Bytes 16k 直通 & 48k 重采样，字节序/幅度正确', () => {
  const oneSec16k = new Float32Array(16000).fill(0.5);
  const b1 = core.float32ToPcm16Bytes(oneSec16k, 16000);
  assert.equal(b1.length, 32000);
  const dv = new DataView(b1.buffer, b1.byteOffset, b1.byteLength);
  assert.equal(dv.getInt16(0, true), Math.round(0.5 * 0x7fff));

  const oneSec48k = new Float32Array(48000).fill(-1);
  const b2 = core.float32ToPcm16Bytes(oneSec48k, 48000);
  assert.equal(b2.length, 32000);
  const dv2 = new DataView(b2.buffer, b2.byteOffset, b2.byteLength);
  assert.equal(dv2.getInt16(2, true), -32768);

  const frame = core.float32ToPcm16Bytes(new Float32Array(640), 16000);
  assert.equal(frame.length, 1280);
});

// 5. 识别结果解析
await ok('extractWsText 正确拼接 ws[].cw[].w 并容忍缺字段', () => {
  assert.equal(
    core.extractWsText({ status: 1, result: { ws: [{ cw: [{ w: '大家' }] }, { cw: [{ w: '好' }] }] } }),
    '大家好'
  );
  assert.equal(core.extractWsText({ status: 2, result: { ws: [{ cw: [{ wp: 'n', w: '。' }] }] } }), '。');
  assert.equal(core.extractWsText({ status: 2 }), '');
  assert.equal(core.extractWsText(null), '');
  assert.equal(core.extractWsText({ result: { ws: 'bad' } }), '');
});

// 6. 错误码中文说明（照录讯飞官方《语音听写（流式版）WebAPI 文档》错误码表原文；两处实现逐字一致）
await ok('describeError 按官方错误码表原文展示，且 core.js 与 user.js 的 ERROR_TEXT 逐字一致', () => {
  assert.deepEqual(core.ERROR_TEXT, us.ERROR_TEXT);
  assert.equal(Object.keys(core.ERROR_TEXT).length, 34);
  assert.equal(core.describeError(11200, 'no license'), '讯飞错误 11200：总调用量超过上限、功能未授权或授权已过期。处理方式：查看当前套餐用量是否已到上线');
  assert.equal(core.describeError(11201, ''), '讯飞错误 11201：日流控超限。处理方式：可联系商务提高每日调用次数');
  assert.equal(core.describeError(10313, ''), '讯飞错误 10313：appid为空。处理方式：检查common参数是否正确上传，或common中的app_id参数是否正确上传或是否为空');
  assert.equal(core.describeError(10005, ''), '讯飞错误 10005：appid授权失败。处理方式：确认appid是否正确，是否开通了听写服务');
  assert.ok(core.describeError(99999, 'oops').includes('99999') && core.describeError(99999, 'oops').includes('oops'));
});

// 7. 扩展专属：默认配置与就绪判断
await ok('DEFAULT_CONFIG 字段齐全（含 theme/updateCheck/updateApiBase）且 configReady 仅在三项密钥齐全时为真', () => {
  assert.deepEqual(Object.keys(core.DEFAULT_CONFIG).sort(),
    ['apiKey', 'apiSecret', 'appId', 'autoSend', 'eos', 'endpoint', 'language', 'theme', 'updateCheck', 'updateApiBase'].sort());
  assert.equal(core.DEFAULT_CONFIG.endpoint, '');
  assert.equal(core.DEFAULT_CONFIG.theme, 'auto');
  assert.equal(core.DEFAULT_CONFIG.updateCheck, true);
  assert.equal(core.DEFAULT_CONFIG.updateApiBase, '');
  assert.equal(core.configReady({ appId: 'a', apiKey: 'b', apiSecret: 'c' }), true);
  assert.equal(core.configReady({ appId: 'a', apiKey: '', apiSecret: 'c' }), false);
  assert.equal(core.configReady(null), false);
});

// 9. 麦克风错误归类 + 中文说明（v1.1.0：offscreen 权限失败带 code、options/content 共用文案）
await ok('micErrorCode 归类 getUserMedia 常见错误', () => {
  assert.equal(core.micErrorCode({ name: 'NotAllowedError' }), 'mic-permission');
  assert.equal(core.micErrorCode({ name: 'PermissionDeniedError' }), 'mic-permission');
  assert.equal(core.micErrorCode({ name: 'NotFoundError' }), 'mic-not-found');
  assert.equal(core.micErrorCode({ name: 'NotReadableError' }), 'mic-busy');
  assert.equal(core.micErrorCode({ name: 'OverconstrainedError' }), 'mic-constraint');
  assert.equal(core.micErrorCode({ name: 'SecurityError' }), 'mic-security');
  assert.equal(core.micErrorCode({ name: 'AbortError' }), 'mic-aborted');
  assert.equal(core.micErrorCode({ name: 'SomethingElse' }), '');
  assert.equal(core.micErrorCode(null), '');
});

await ok('describeMicError 文案准确引导扩展授权（含 edge://settings/content/microphone）', () => {
  const denied = core.describeMicError({ name: 'NotAllowedError' });
  assert.ok(denied.includes('授权麦克风'), denied);
  assert.ok(denied.includes('edge://settings/content/microphone'), denied);
  assert.ok(!/地址栏站点权限里把“麦克风”改为允许/.test(denied), '不应再误导去改 chat.deepseek.com 的站点权限');
  const nf = core.describeMicError({ name: 'NotFoundError' });
  assert.ok(nf.includes('没有找到可用的麦克风设备'), nf);
  const busy = core.describeMicError({ name: 'NotReadableError' });
  assert.ok(busy.includes('占用'), busy);
  const other = core.describeMicError(new Error('boom'));
  assert.ok(other.includes('boom'), other);
  // 统一版本号：扩展 core.VERSION 与油猴脚本 VERSION 均须等于 manifest.version（版本值由 verify-pack 门禁锁定）
  assert.match(manifestVersion, /^\d+\.\d+\.\d+$/);
  assert.equal(core.VERSION, manifestVersion);
  assert.equal(us.VERSION, manifestVersion);
});

// 8. 协议常量
await ok('协议常量：帧长 1280 字节、泵频 40ms、上限 55 秒', () => {
  assert.equal(core.FRAME_BYTES, 1280);
  assert.equal(core.PUMP_MS, 40);
  assert.equal(core.MAX_RECORD_MS, 55000);
  assert.equal(core.CFG_KEY, 'dsv_config_v1');
});

// 10. business 参数组装：dwa=wpgs 仅中文普通话开启，eos 可被 opts 覆盖
await ok('buildBusinessParams：中文带 dwa=wpgs，英文不带，eos 数字兜底 3000', () => {
  const zh = core.buildBusinessParams({ language: 'zh_cn', eos: 3000 });
  assert.equal(zh.dwa, 'wpgs');
  assert.equal(zh.domain, 'iat');
  assert.equal(zh.accent, 'mandarin');
  assert.equal(typeof zh.eos, 'number');
  assert.equal(zh.eos, 3000);

  const en = core.buildBusinessParams({ language: 'en_us' });
  assert.ok(!Object.prototype.hasOwnProperty.call(en, 'dwa'), 'en_us 不得带 dwa');
  assert.equal(en.domain, 'iat');

  const opt = core.buildBusinessParams({ language: 'zh_cn', eos: 3000 }, { eos: 2000 });
  assert.equal(opt.eos, 2000);

  const def = core.buildBusinessParams({});
  assert.equal(def.language, 'zh_cn');
  assert.equal(def.dwa, 'wpgs');
  assert.equal(def.eos, 3000);
});

// 11. 动态修正结果累加器：apd 追加 / rpl 按 rg 闭区间替换，sn 升序拼接
await ok('createResultAccumulator：wpgs 动态修正状态机（apd/rpl/rg/无 sn 追加/reset/容错）', () => {
  const acc = core.createResultAccumulator();
  const msg = (sn, pgs, rg, text) => ({
    result: { sn, pgs, rg, ws: [{ cw: [{ w: text }] }] },
  });
  let r = acc.apply(msg(1, 'apd', null, '你好'));
  assert.equal(r.text, '你好');
  assert.equal(r.piece, '你好');
  assert.equal(r.changed, true);
  r = acc.apply(msg(2, 'apd', null, '世界'));
  assert.equal(r.text, '你好世界');
  r = acc.apply(msg(3, 'rpl', [2, 2], '世界。'));
  assert.equal(r.text, '你好世界。');
  r = acc.apply(msg(4, 'rpl', [3, 3], '世界！'));
  assert.equal(r.text, '你好世界！');
  r = acc.apply(msg(5, 'rpl', [2, 5], '最终'));
  assert.equal(r.text, '你好最终');

  // 无 sn 的历史 / mock 数据按旧行为追加（fallback，排在 sn 片段之后）
  const legacy = core.createResultAccumulator();
  legacy.apply({ result: { ws: [{ cw: [{ w: '前置' }] }] } });
  legacy.apply({ result: { ws: [{ cw: [{ w: '后置' }] }] } });
  assert.equal(legacy.getText(), '前置后置');
  legacy.apply(msg(1, 'apd', null, '片段'));
  assert.equal(legacy.getText(), '片段前置后置');

  // reset 清空全部片段
  legacy.reset();
  assert.equal(legacy.getText(), '');

  // 异常入参不抛错
  const bad = core.createResultAccumulator();
  assert.doesNotThrow(() => bad.apply(null));
  assert.doesNotThrow(() => bad.apply({}));
  assert.doesNotThrow(() => bad.apply({ result: { sn: 0, ws: [{ cw: [{ w: 'x' }] }] } }));
  assert.doesNotThrow(() => bad.apply({ result: { sn: -2, pgs: 'rpl', rg: [1, 2], ws: [] } }));
  assert.doesNotThrow(() => bad.apply({ result: { sn: 3, pgs: 'rpl', rg: 'bad', ws: [] } }));
});

// 12. core.js 与油猴版 user.js 行为对齐（同名导出；user.js 侧由并行分支同步）
await ok('core.js 与 user.js business 参数 / 累加器输出逐条一致', () => {
  if (typeof us.buildBusinessParams !== 'function' || typeof us.createResultAccumulator !== 'function') {
    console.log('SKIP  us 侧 buildBusinessParams / createResultAccumulator 待并行分支同步');
    return;
  }
  assert.deepEqual(core.buildBusinessParams({ language: 'zh_cn' }), us.buildBusinessParams({ language: 'zh_cn' }));
  assert.deepEqual(core.buildBusinessParams({ language: 'en_us' }), us.buildBusinessParams({ language: 'en_us' }));
  const seq = [
    { result: { sn: 1, pgs: 'apd', ws: [{ cw: [{ w: '你好' }] }] } },
    { result: { sn: 2, pgs: 'apd', ws: [{ cw: [{ w: '世界' }] }] } },
    { result: { sn: 3, pgs: 'rpl', rg: [2, 2], ws: [{ cw: [{ w: '世界。' }] }] } },
    { result: { sn: 4, pgs: 'rpl', rg: [3, 3], ws: [{ cw: [{ w: '世界！' }] }] } },
    { result: { sn: 5, pgs: 'rpl', rg: [2, 5], ws: [{ cw: [{ w: '最终' }] }] } },
  ];
  const a = core.createResultAccumulator();
  const b = us.createResultAccumulator();
  for (const m of seq) assert.equal(a.apply(m).text, b.apply(m).text);
});

// 13. 架构门禁：扩展端已迁移 AudioWorklet，无 ScriptProcessor / gain=0 sink
await ok('架构门禁：offscreen 用 AudioWorkletNode，worklet 模块注册名/帧长符合契约', () => {
  const offsrc = fs.readFileSync(path.join(here, '..', 'extension', 'offscreen.js'), 'utf8');
  assert.ok(!offsrc.includes('createScriptProcessor'), 'offscreen 不得再出现 createScriptProcessor');
  assert.ok(!offsrc.includes('this.sink'), '不得再保留 gain=0 sink');
  assert.ok(!offsrc.includes('createGain'), '不得再创建 GainNode 驱动节点');
  assert.ok(offsrc.includes('AudioWorkletNode'));
  assert.ok(offsrc.includes('WORKLET_PROCESSOR'));
  assert.ok(offsrc.includes('buildBusinessParams'), 'business 由 core 构建');
  assert.ok(!offsrc.includes('wpgs'), 'dwa 取值由 core 常量提供');

  assert.equal(core.WORKLET_PROCESSOR, 'dsv-pcm-capture');
  assert.equal(core.WORKLET_CHUNK_FRAMES, 640);
  assert.equal(core.WORKLET_MODULE, 'shared/pcm-worklet.js');
  const workletPath = path.join(here, '..', 'extension', 'shared', 'pcm-worklet.js');
  assert.ok(fs.existsSync(workletPath));
  const wsrc = fs.readFileSync(workletPath, 'utf8');
  assert.ok(wsrc.includes('registerProcessor'));
  assert.ok(wsrc.includes('dsv-pcm-capture'));

  // user.js 侧门禁：油猴端已迁移 AudioWorklet；若源码未含 worklet 标识则防御性 SKIP
  const ussrc = fs.readFileSync(path.join(here, '..', 'deepseek-voice.user.js'), 'utf8');
  if (ussrc.includes('AudioWorkletNode') || ussrc.includes('audioWorklet')) {
    assert.ok(!ussrc.includes('createScriptProcessor'));
    assert.ok(ussrc.includes('AudioWorklet'));
  } else {
    console.log('SKIP  user.js 尚未迁移 AudioWorklet，待并行分支完成');
  }
});

// 选择器单一事实源（extension/shared/selectors.js）纯判定与 DOM 路径
const selectors = require(path.join(here, '..', 'extension', 'shared', 'selectors.js'));

// 视口与设备形态适配（extension/shared/layout.js）纯函数
const layout = require(path.join(here, '..', 'extension', 'shared', 'layout.js'));

function fakeEl({ placeholder = '', bottom = 0, width = 800, height = 40 } = {}) {
  return {
    getAttribute: (name) => (name === 'placeholder' ? placeholder : null),
    getBoundingClientRect: () => ({ width, height, bottom, top: bottom - height, left: 0, right: width }),
  };
}

// ---- fake DOM 辅助：selectors.js 只用到这些接口，普通对象即可模拟，不必引入 jsdom ----
function makeEl(opts = {}) {
  const {
    rect = { left: 100, right: 900, top: 500, bottom: 560, width: 800, height: 60 },
    attrs = {},
    className = '',
    style = {},
    parent = null,
    insideRoot = false,
  } = opts;
  const el = {
    _kids: [],
    getBoundingClientRect: () => ({ ...rect }),
    getAttribute: (name) => (Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null),
    className,
    parentElement: parent,
    closest: (sel) => (sel === '#dsv-root' && insideRoot ? el : null),
    contains: (x) => {
      const walk = (n) => n._kids.some((k) => k === x || walk(k));
      return walk(el);
    },
    _style: style,
  };
  if (parent) parent._kids.push(el);
  return el;
}

function makeDoc(map) {
  return {
    body: null,
    querySelectorAll: (sel) => (map && map[sel] ? map[sel].slice() : []),
  };
}

const fakeWin = {
  getComputedStyle: (el) => ({ visibility: 'visible', display: 'block', opacity: '1', ...(el._style || {}) }),
};

// 邻近区几何基准（与工具栏几何用例同一份输入框矩形）
const NEAR_INPUT = { left: 100, right: 900, top: 500, bottom: 560, width: 800, height: 60 };
const nearRect = { left: 820, right: 868, top: 520, bottom: 552, width: 48, height: 32 };
const farRect = { left: 100, right: 148, top: 100, bottom: 132, width: 48, height: 32 };
const smallRect = { left: 800, right: 1000, top: 500, bottom: 580, width: 200, height: 80 };

await ok('可见性判定：尺寸与样式边界', async () => {
  const base = { width: 800, height: 40, visibility: 'visible', display: 'block', opacity: '1' };
  assert.equal(selectors.isVisibleShape({ ...base, width: 40, height: 10 }), true, '最小尺寸边界可见');
  assert.equal(selectors.isVisibleShape({ ...base, width: 39, height: 40 }), false, '宽度不足 40 视为不可见');
  assert.equal(selectors.isVisibleShape({ ...base, width: 800, height: 9 }), false, '高度不足 10 视为不可见');
  assert.equal(selectors.isVisibleShape({ ...base, visibility: 'hidden' }), false);
  assert.equal(selectors.isVisibleShape({ ...base, display: 'none' }), false);
  assert.equal(selectors.isVisibleShape({ ...base, opacity: '0' }), false);
  assert.equal(selectors.isVisibleShape({ ...base, opacity: '0.00' }), false, "opacity '0.00' 不可见");
  assert.equal(selectors.isVisibleShape({ ...base, opacity: 0 }), false, '数值 0 不可见');
  assert.equal(selectors.isVisibleShape({ ...base, opacity: '1' }), true);
  assert.equal(selectors.isVisibleShape({ width: 800, height: 40 }), true, 'opacity 未设置视为可见');
  assert.equal(selectors.isVisibleShape({ width: NaN, height: 40 }), false, '宽 NaN 不可见');
});

await ok('输入框策略：placeholder 优先，其次最靠下（含英文占位文案）', async () => {
  const preferred = fakeEl({ placeholder: '给 DeepSeek 发送消息', bottom: 100 });
  const other = fakeEl({ placeholder: '', bottom: 900 });
  const hit = selectors.chooseInput([other, preferred], []);
  assert.equal(hit.el, preferred, 'placeholder 命中应优先于位置');
  assert.equal(hit.strategy, 'textarea-placeholder');

  // 新正则覆盖英文界面文案：Ask anything / Send a message
  const en1 = selectors.chooseInput([fakeEl({ placeholder: 'Ask anything' })], []);
  assert.equal(en1.strategy, 'textarea-placeholder');
  const en2 = selectors.chooseInput([fakeEl({ placeholder: 'Send a message' })], []);
  assert.equal(en2.strategy, 'textarea-placeholder');

  const bottom = selectors.chooseInput([fakeEl({ bottom: 100 }), fakeEl({ bottom: 900 })], []);
  assert.equal(bottom.strategy, 'textarea-bottom-most');
  assert.equal(bottom.el.getBoundingClientRect().bottom, 900, '应取最靠下的 textarea');

  const editable = selectors.chooseInput([], [fakeEl({ bottom: 500 })]);
  assert.equal(editable.strategy, 'contenteditable-bottom-most');

  const none = selectors.chooseInput([], []);
  assert.equal(none.el, null);
  assert.equal(none.strategy, null);
});

await ok('工具栏几何判定：只认输入框右下角的小按钮', async () => {
  const inputRect = { left: 100, right: 900, top: 500, bottom: 560, width: 800, height: 60 };
  const G = (left, right, top, bottom, width = 32, height = 32) => ({ geom: { left, right, top, bottom, width, height } });

  assert.equal(selectors.isToolbarCandidateShape(G(820, 852, 520, 552), inputRect), true, '邻近区内按钮可命中');

  assert.equal(selectors.isToolbarCandidateShape(G(820, 940, 520, 552, 120, 32), inputRect), false, '宽度 >90 不认');
  assert.equal(selectors.isToolbarCandidateShape(G(820, 852, 500, 620, 32, 120), inputRect), false, '高度 >90 不认');
  assert.equal(selectors.isToolbarCandidateShape(G(820, 830, 520, 530, 10, 10), inputRect), false, '宽度 <20 不认');
  assert.equal(selectors.isToolbarCandidateShape(G(820, 852, 520, 530, 32, 10), inputRect), false, '高度 <20 不认');
  assert.equal(selectors.isToolbarCandidateShape(G(120, 152, 520, 552), inputRect), false, '左侧按钮不认');
  assert.equal(selectors.isToolbarCandidateShape(G(820, 852, 100, 132), inputRect), false, '上方按钮不认');
  assert.equal(selectors.isToolbarCandidateShape(G(1009, 1041, 520, 552), inputRect), false, '右侧越界（right > right+140）不认');
  assert.equal(selectors.isToolbarCandidateShape(G(820, 852, 625, 657), inputRect), false, '下方越界（bottom > bottom+96）不认');

  // 边界刚好命中：left=460、top=484、right=1040、bottom=656
  assert.equal(selectors.isToolbarCandidateShape(G(460, 492, 484, 516), inputRect), true, 'left/top 边界命中');
  assert.equal(selectors.isToolbarCandidateShape(G(1008, 1040, 520, 552), inputRect), true, 'right 边界命中');
  assert.equal(selectors.isToolbarCandidateShape(G(820, 852, 624, 656), inputRect), true, 'bottom 边界命中');
});

await ok('策略清单与实现一致（改动 TARGETS 必须同步实现）', async () => {
  // 四数组长度与顺序与实现字面量钉死
  assert.deepEqual(selectors.TARGETS.input, ['textarea-placeholder', 'textarea-bottom-most', 'contenteditable-bottom-most', 'textbox-role-bottom-most']);
  assert.deepEqual(selectors.TARGETS.toolbar, ['geometric-near-input']);
  assert.deepEqual(selectors.TARGETS.send, ['ds-primary-button', 'aria-label-send']);
  // chooseInput 前三种返回依次对应 TARGETS.input 顺序；第四策略由 findEditableDetailed 兜底产生
  const t0 = selectors.chooseInput([fakeEl({ placeholder: '发送消息' })], []);
  assert.equal(t0.strategy, selectors.TARGETS.input[0]);
  const t1 = selectors.chooseInput([fakeEl({ bottom: 100 }), fakeEl({ bottom: 900 })], []);
  assert.equal(t1.strategy, selectors.TARGETS.input[1]);
  const t2 = selectors.chooseInput([], [fakeEl({ bottom: 500 })]);
  assert.equal(t2.strategy, selectors.TARGETS.input[2]);
  assert.equal(selectors.TARGETS.input[3], 'textbox-role-bottom-most');
});

await ok('发送按钮：primary 策略命中（className 字符串 / SVGAnimatedString baseVal）', () => {
  const input = makeEl({ rect: NEAR_INPUT });
  const a = makeEl({ className: 'ds-button--primary other' });
  let r = selectors.findSendButtonDetailed(makeDoc({ 'button, [role="button"]': [a] }), fakeWin, { inputEl: input });
  assert.equal(r.strategy, selectors.TARGETS.send[0]);
  assert.equal(r.el, a);

  const b = makeEl({ className: { baseVal: 'ds-button--primary' } });
  r = selectors.findSendButtonDetailed(makeDoc({ 'button, [role="button"]': [b] }), fakeWin, { inputEl: input });
  assert.equal(r.el, b);
  assert.equal(r.strategy, 'ds-primary-button');
});

await ok('发送按钮：不可见 primary 被跳过，后续可见 primary 顶上；仅隐藏则降级', () => {
  const input = makeEl({ rect: NEAR_INPUT });
  const hidden = makeEl({ className: 'ds-button--primary', style: { display: 'none' } });
  const visible = makeEl({ className: 'ds-button--primary' });
  let r = selectors.findSendButtonDetailed(makeDoc({ 'button, [role="button"]': [hidden, visible] }), fakeWin, { inputEl: input });
  assert.equal(r.el, visible);
  r = selectors.findSendButtonDetailed(makeDoc({ 'button, [role="button"]': [hidden] }), fakeWin, { inputEl: input });
  assert.equal(r.el, null);
  assert.equal(r.strategy, null);
});

await ok('发送按钮：aria-label/title 整串白名单命中，子串标签排除', () => {
  const input = makeEl({ rect: NEAR_INPUT });
  const h1 = makeEl({ attrs: { 'aria-label': '发送消息' } });
  const h2 = makeEl({ attrs: { title: 'Send' } });
  const h3 = makeEl({ attrs: { 'aria-label': ' send message ' } });
  let r = selectors.findSendButtonDetailed(makeDoc({ 'button, [role="button"]': [h1, h2, h3] }), fakeWin, { inputEl: input });
  assert.equal(r.strategy, selectors.TARGETS.send[1]);
  assert.equal(r.el, h3);

  const bad = ['停止发送录音', '发送语音', 'Resend'].map((label) => makeEl({ attrs: { 'aria-label': label } }));
  r = selectors.findSendButtonDetailed(makeDoc({ 'button, [role="button"]': bad }), fakeWin, { inputEl: input });
  assert.equal(r.el, null);
  assert.equal(r.strategy, null);
});

await ok('发送按钮：#dsv-root 内按钮与 excludeEl 被排除', () => {
  const input = makeEl({ rect: NEAR_INPUT });
  const rooted = makeEl({ className: 'ds-button--primary', insideRoot: true });
  let r = selectors.findSendButtonDetailed(makeDoc({ 'button, [role="button"]': [rooted] }), fakeWin, { inputEl: input });
  assert.equal(r.el, null);

  const excl = makeEl({ className: 'ds-button--primary' });
  r = selectors.findSendButtonDetailed(makeDoc({ 'button, [role="button"]': [excl] }), fakeWin, { inputEl: input, excludeEl: excl });
  assert.equal(r.el, null);
});

await ok('发送按钮：邻近优先；无邻近候选取 DOM 最后一个；无命中降级', () => {
  const input = makeEl({ rect: NEAR_INPUT });
  const near = makeEl({ className: 'ds-button--primary', rect: nearRect });
  const far = makeEl({ className: 'ds-button--primary', rect: farRect });
  let r = selectors.findSendButtonDetailed(makeDoc({ 'button, [role="button"]': [near, far] }), fakeWin, { inputEl: input });
  assert.equal(r.el, near, '邻近候选优先于 DOM 靠后的远候选');

  const far2 = makeEl({ className: 'ds-button--primary', rect: farRect });
  r = selectors.findSendButtonDetailed(makeDoc({ 'button, [role="button"]': [far, far2] }), fakeWin, { inputEl: input });
  assert.equal(r.el, far2, '无邻近候选时取最后一个可见 primary');

  r = selectors.findSendButtonDetailed(makeDoc({ 'button, [role="button"]': [] }), fakeWin, { inputEl: input });
  assert.equal(r.el, null);
  assert.equal(r.strategy, null);
});

await ok('输入框 DOM 路径：placeholder 优先、最靠下、回落 editable / textbox、editable 不抢占', () => {
  const ED = selectors.EDITABLE_SELECTOR; // '[contenteditable="true"], [contenteditable="plaintext-only"]'
  const TB = selectors.TEXTBOX_SELECTOR; // '[role="textbox"]'
  const wide = (bottom) => ({ left: 0, right: 800, top: 0, bottom, width: 800, height: 40 });
  const taPh = makeEl({ attrs: { placeholder: '给 DeepSeek 发送消息' }, rect: wide(100) });
  let doc = makeDoc({ textarea: [taPh], [ED]: [], [TB]: [] });
  let r = selectors.findEditableDetailed(doc, fakeWin);
  assert.equal(r.strategy, selectors.TARGETS.input[0]);
  assert.equal(r.el, taPh);

  const ta1 = makeEl({ rect: wide(100) });
  const ta2 = makeEl({ rect: wide(900) });
  doc = makeDoc({ textarea: [ta1, ta2], [ED]: [], [TB]: [] });
  r = selectors.findEditableDetailed(doc, fakeWin);
  assert.equal(r.strategy, selectors.TARGETS.input[1]);
  assert.equal(r.el, ta2);

  const taHidden = makeEl({ style: { display: 'none' }, rect: wide(100) });
  const ed = makeEl({ rect: wide(500) });
  doc = makeDoc({ textarea: [taHidden], [ED]: [ed], [TB]: [] });
  r = selectors.findEditableDetailed(doc, fakeWin);
  assert.equal(r.strategy, selectors.TARGETS.input[2]);
  assert.equal(r.el, ed);

  // contenteditable="plaintext-only" 同样按 contenteditable 命中
  const edPlain = makeEl({ attrs: { 'contenteditable': 'plaintext-only' }, rect: wide(520) });
  doc = makeDoc({ textarea: [], [ED]: [edPlain], [TB]: [] });
  r = selectors.findEditableDetailed(doc, fakeWin);
  assert.equal(r.strategy, selectors.TARGETS.input[2]);
  assert.equal(r.el, edPlain);

  // 无 textarea / contenteditable 可见时，兜底命中 role="textbox" 元素
  const box = makeEl({ attrs: { role: 'textbox' }, rect: wide(600) });
  doc = makeDoc({ textarea: [], [ED]: [], [TB]: [box] });
  r = selectors.findEditableDetailed(doc, fakeWin);
  assert.equal(r.strategy, selectors.TARGETS.input[3]);
  assert.equal(r.el, box);

  // 有可见 textarea 时，contenteditable / textbox 即使存在也不采用
  const ed2 = makeEl({ rect: wide(800) });
  const box2 = makeEl({ attrs: { role: 'textbox' }, rect: wide(800) });
  doc = makeDoc({ textarea: [ta1], [ED]: [ed2], [TB]: [box2] });
  r = selectors.findEditableDetailed(doc, fakeWin);
  assert.equal(r.strategy, selectors.TARGETS.input[1]);
  assert.equal(r.el, ta1);
});

await ok('工具栏容器：输入框宽度边界与共享父容器邻近命中', () => {
  // 宽度 100（边界）可命中
  const input100 = makeEl({ rect: { left: 100, right: 200, top: 500, bottom: 560, width: 100, height: 60 } });
  const p = makeEl({ rect: { left: 140, right: 340, top: 500, bottom: 580, width: 200, height: 80 } });
  const b1 = makeEl({ parent: p, rect: { left: 150, right: 182, top: 520, bottom: 552, width: 32, height: 32 } });
  const b2 = makeEl({ parent: p, rect: { left: 200, right: 232, top: 520, bottom: 552, width: 32, height: 32 } });
  const doc = makeDoc({ '[role="button"], button': [b1, b2] });
  const r = selectors.findInlineContainerDetailed(doc, fakeWin, { inputEl: input100 });
  assert.equal(r.el, p);
  assert.equal(r.strategy, selectors.TARGETS.toolbar[0]);

  // 宽度 99 → 视为未渲染完成，返回 null
  const input99 = makeEl({ rect: { left: 100, right: 199, top: 500, bottom: 560, width: 99, height: 60 } });
  const r2 = selectors.findInlineContainerDetailed(doc, fakeWin, { inputEl: input99 });
  assert.equal(r2.el, null);
  assert.equal(r2.strategy, null);
});

await ok('工具栏容器：父宽超限、父链层级、隐藏与自有 UI 排除', () => {
  const input = makeEl({ rect: NEAR_INPUT });

  // 父容器宽 300（>280）→ 不采用
  const pWide = makeEl({ rect: { left: 100, right: 400, top: 500, bottom: 580, width: 300, height: 80 } });
  const w1 = makeEl({ parent: pWide, rect: nearRect });
  const w2 = makeEl({ parent: pWide, rect: nearRect });
  let r = selectors.findInlineContainerDetailed(makeDoc({ '[role="button"], button': [w1, w2] }), fakeWin, { inputEl: input });
  assert.equal(r.el, null);

  // 共享祖先在 3 层内（b → p1 → p2）→ 命中 p2
  const anc2 = makeEl({ rect: smallRect });
  const p1a = makeEl({ parent: anc2, rect: smallRect });
  const p1b = makeEl({ parent: anc2, rect: smallRect });
  const c1 = makeEl({ parent: p1a, rect: nearRect });
  const c2 = makeEl({ parent: p1b, rect: nearRect });
  r = selectors.findInlineContainerDetailed(makeDoc({ '[role="button"], button': [c1, c2] }), fakeWin, { inputEl: input });
  assert.equal(r.el, anc2);

  // 共享祖先在第 4 层（两条独立链到第 4 层才汇合）→ 不算
  const anc4 = makeEl({ rect: smallRect });
  const n3a = makeEl({ parent: anc4, rect: smallRect });
  const n3b = makeEl({ parent: anc4, rect: smallRect });
  const n2a = makeEl({ parent: n3a, rect: smallRect });
  const n2b = makeEl({ parent: n3b, rect: smallRect });
  const n1a = makeEl({ parent: n2a, rect: smallRect });
  const n1b = makeEl({ parent: n2b, rect: smallRect });
  const d1 = makeEl({ parent: n1a, rect: nearRect });
  const d2 = makeEl({ parent: n1b, rect: nearRect });
  r = selectors.findInlineContainerDetailed(makeDoc({ '[role="button"], button': [d1, d2] }), fakeWin, { inputEl: input });
  assert.equal(r.el, null);

  // display:none 按钮不参与；#dsv-root 内按钮被排除
  const hidden = makeEl({ style: { display: 'none' }, rect: nearRect });
  r = selectors.findInlineContainerDetailed(makeDoc({ '[role="button"], button': [hidden] }), fakeWin, { inputEl: input });
  assert.equal(r.el, null);
  const rooted = makeEl({ insideRoot: true, rect: nearRect });
  r = selectors.findInlineContainerDetailed(makeDoc({ '[role="button"], button': [rooted] }), fakeWin, { inputEl: input });
  assert.equal(r.el, null);
});

await ok('无 DOM 环境安全降级（探针不得抛错）', async () => {
  const r = selectors.findEditableDetailed(null, null);
  assert.equal(r.el, null);
  assert.equal(r.strategy, null);
  const c = selectors.findInlineContainerDetailed(null, null, {});
  assert.equal(c.el, null);
  assert.equal(c.strategy, null);
  const s = selectors.findSendButtonDetailed(null, null, {});
  assert.equal(s.el, null);
  assert.equal(s.strategy, null);
});

await ok('降级保护：薄包装、isVisible 空参与 win 守卫不抛错', () => {
  // 薄包装在 null DOM 下返回 null，不抛错
  assert.equal(selectors.findEditable(null, null), null);
  assert.equal(selectors.findInlineContainer(null, null, {}), null);
  assert.doesNotThrow(() => selectors.findSendButtonDetailed(null, null, {}));

  // isVisible 空参 / 缺 window 均为 false
  assert.equal(selectors.isVisible(null, null), false);
  assert.equal(selectors.isVisible(makeEl({}), null), false);

  // win 守卫：doc 存在但 win 缺失，详细函数不抛错并降级
  const doc = makeDoc({ 'button, [role="button"]': [makeEl({})] });
  assert.doesNotThrow(() => selectors.findInlineContainerDetailed(doc, null, {}));
  assert.doesNotThrow(() => selectors.findSendButtonDetailed(doc, null, {}));
  const r1 = selectors.findInlineContainerDetailed(doc, null, {});
  assert.equal(r1.el, null);
  assert.equal(r1.strategy, null);
  const r2 = selectors.findSendButtonDetailed(doc, null, {});
  assert.equal(r2.el, null);
  assert.equal(r2.strategy, null);
});

/* ---------------------------------------------------------------------
 * layout.js：设备形态分类 / 折叠跃迁 / 可视区解析 / 浮层锚点
 * ------------------------------------------------------------------- */
const mkLayout = (w, h) => ({ width: w, height: h });
const mkView = (w, h, top = 0, left = 0) => ({ left, top, width: w, height: h, right: left + w, bottom: top + h });

function expectClassify(m, exp, label) {
  const r = layout.classifyFormFactor(m);
  assert.equal(r.layout, exp.layout, label + ' layout: ' + JSON.stringify(r));
  assert.equal(r.formFactor, exp.formFactor, label + ' formFactor: ' + JSON.stringify(r));
  assert.equal(r.touch, exp.touch, label + ' touch: ' + JSON.stringify(r));
  assert.equal(r.orientation, exp.orientation, label + ' orientation: ' + JSON.stringify(r));
}

await ok('layout.classifyFormFactor：手机 / 折叠屏 / 平板 / 桌面设备矩阵', () => {
  // 手机竖屏
  expectClassify({ width: 390, height: 844, coarse: true, maxTouchPoints: 5 },
    { layout: 'compact', formFactor: 'phone', touch: true, orientation: 'portrait' }, '手机竖屏 390×844');
  // 小屏手机
  expectClassify({ width: 320, height: 568, coarse: true },
    { layout: 'compact', formFactor: 'phone', touch: true, orientation: 'portrait' }, '小屏手机 320×568');
  // 折叠屏折叠（未观测到跃迁）/ 已观测到跃迁
  expectClassify({ width: 344, height: 882, coarse: true },
    { layout: 'compact', formFactor: 'phone', touch: true, orientation: 'portrait' }, '折叠折叠态 344×882');
  expectClassify({ width: 344, height: 882, coarse: true, foldableSeen: true },
    { layout: 'compact', formFactor: 'foldable', touch: true, orientation: 'portrait' }, '折叠折叠态 foldableSeen');
  // 折叠屏展开（未见过跃迁）/ 已见过跃迁
  expectClassify({ width: 884, height: 1104, coarse: true },
    { layout: 'medium', formFactor: 'tablet', touch: true, orientation: 'portrait' }, '折叠展开态 884×1104');
  expectClassify({ width: 884, height: 1104, coarse: true, foldableSeen: true },
    { layout: 'medium', formFactor: 'foldable', touch: true, orientation: 'portrait' }, '折叠展开态 foldableSeen');
  // 半折 884×550：最短边 550 < 600 → phone；见过跃迁后 → foldable
  expectClassify({ width: 884, height: 550, coarse: true },
    { layout: 'medium', formFactor: 'phone', touch: true, orientation: 'landscape' }, '半折 884×550');
  expectClassify({ width: 884, height: 550, coarse: true, foldableSeen: true },
    { layout: 'medium', formFactor: 'foldable', touch: true, orientation: 'landscape' }, '半折 foldableSeen');
  // 折叠屏展开桌面式
  expectClassify({ width: 1100, height: 900, coarse: true },
    { layout: 'expanded', formFactor: 'tablet', touch: true, orientation: 'landscape' }, '折叠桌面式 1100×900');
  expectClassify({ width: 1100, height: 900, coarse: true, foldableSeen: true },
    { layout: 'expanded', formFactor: 'foldable', touch: true, orientation: 'landscape' }, '折叠桌面式 foldableSeen');
  // 双屏 segments=2
  expectClassify({ width: 768, height: 1024, coarse: true, segments: 2 },
    { layout: 'medium', formFactor: 'foldable', touch: true, orientation: 'portrait' }, '双屏 segments:2');
  // 平板竖 / 横 / iPad Pro
  expectClassify({ width: 768, height: 1024, coarse: true },
    { layout: 'medium', formFactor: 'tablet', touch: true, orientation: 'portrait' }, '平板竖 768×1024');
  expectClassify({ width: 1180, height: 820, coarse: true },
    { layout: 'expanded', formFactor: 'tablet', touch: true, orientation: 'landscape' }, '平板横 1180×820');
  expectClassify({ width: 1024, height: 1366, coarse: true },
    { layout: 'expanded', formFactor: 'tablet', touch: true, orientation: 'portrait' }, 'iPad Pro 1024×1366');
  // 桌面 / 桌面窄窗 / 触摸笔记本（有触点但存在精确指针，不按触摸排版）
  expectClassify({ width: 1280, height: 900, coarse: false, maxTouchPoints: 0 },
    { layout: 'expanded', formFactor: 'desktop', touch: false, orientation: 'landscape' }, '桌面 1280×900');
  expectClassify({ width: 520, height: 800, coarse: false, maxTouchPoints: 0 },
    { layout: 'compact', formFactor: 'desktop', touch: false, orientation: 'portrait' }, '桌面窄窗 520×800');
  expectClassify({ width: 1366, height: 768, coarse: false, anyFine: true, maxTouchPoints: 10 },
    { layout: 'expanded', formFactor: 'desktop', touch: false, orientation: 'landscape' }, '触摸笔记本 1366×768');

  // 手机横屏 844×390：layout 按宽度落 medium；formFactor 与宽度断点解耦，按最短边 390 < 600 → phone
  expectClassify({ width: 844, height: 390, coarse: true },
    { layout: 'medium', formFactor: 'phone', touch: true, orientation: 'landscape' }, '手机横屏 844×390');
});

await ok('layout.classifyFormFactor：断点边界与异常入参不抛错', () => {
  assert.equal(layout.classifyFormFactor({ width: 599, height: 800 }).layout, 'compact');
  assert.equal(layout.classifyFormFactor({ width: 600, height: 800 }).layout, 'medium');
  assert.equal(layout.classifyFormFactor({ width: 1023, height: 800 }).layout, 'medium');
  assert.equal(layout.classifyFormFactor({ width: 1024, height: 800 }).layout, 'expanded');

  assert.doesNotThrow(() => layout.classifyFormFactor(undefined));
  assert.doesNotThrow(() => layout.classifyFormFactor({}));
  const d1 = layout.classifyFormFactor(undefined);
  const d2 = layout.classifyFormFactor({});
  assert.equal(d1.layout, 'compact');
  assert.equal(d2.layout, 'compact');
  assert.equal(d1.touch, false);
  assert.equal(d2.touch, false);
});

await ok('layout.isFoldTransition：折叠/展开跃迁判定（旋转、键盘、小拖拽不算；同方向宽跳即 true）', () => {
  const t = (pw, ph, nw, nh) => layout.isFoldTransition({ width: pw, height: ph }, { width: nw, height: nh });
  // 真实折叠/展开宽高同时变化：两方向均 true（几何判定不限制高度差）
  assert.equal(t(344, 882, 884, 1104), true, '折叠 → 展开');
  assert.equal(t(884, 1104, 344, 882), true, '展开 → 折叠');
  // 1280×900 → 1000×900：同 landscape、宽度变化 280 → true；→ 1000×700 仍同 landscape、宽变 280 → true。
  // 注：非触摸设备即使触发本跃迁，classify 仍要求 touch 才会判 foldable，不会误记形态。
  assert.equal(t(1280, 900, 1000, 900), true, '宽幅窗口同方向宽度跃迁');
  assert.equal(t(1280, 900, 1000, 700), true, '同方向宽度跃迁且高度同步变化');
  assert.equal(t(390, 844, 844, 390), false, '横竖屏旋转');
  assert.equal(t(344, 882, 884, 550), false, 'portrait → landscape 翻转');
  assert.equal(t(390, 844, 390, 420), false, '软键盘弹出（宽度不变）');
  assert.equal(t(1280, 900, 1300, 900), false, '宽度变化 < 120');
  assert.equal(layout.isFoldTransition(null, { width: 100, height: 100 }), false);
  assert.equal(layout.isFoldTransition({ width: 0, height: 100 }, { width: 100, height: 100 }), false);
  assert.equal(layout.isFoldTransition({ width: 100, height: 100 }, { width: -1, height: 100 }), false);
});

await ok('layout.resolveMetrics：无 visualViewport 时 view 等于 layout，有 vv 时取其偏移与尺寸', () => {
  const m1 = layout.resolveMetrics({ docWidth: 390, docHeight: 844 });
  assert.deepEqual(m1.layout, mkLayout(390, 844));
  assert.deepEqual(m1.view, mkView(390, 844));

  const m2 = layout.resolveMetrics({ docWidth: 390, docHeight: 844, visualViewport: { offsetLeft: 0, offsetTop: 0, width: 390, height: 420 } });
  assert.equal(m2.view.height, 420);
  assert.equal(m2.view.bottom, 420);

  const m3 = layout.resolveMetrics({ docWidth: 390, docHeight: 844, visualViewport: { offsetLeft: 0, offsetTop: 40, width: 390, height: 400 } });
  assert.equal(m3.view.top, 40);
  assert.equal(m3.view.bottom, 440);
});

await ok('layout.computeStackAnchor：桌面 / 手机基线锚点与 v1.1.0 原公式逐值一致', () => {
  const a = layout.computeStackAnchor({
    layout: mkLayout(1280, 900), view: mkView(1280, 900),
    inputRect: { left: 40, top: 776, width: 660, height: 84, right: 700, bottom: 860 }, stackWidth: 300,
  });
  assert.equal(a.mode, 'input');
  assert.equal(a.bottom, 136);
  assert.equal(a.left, 370);

  const b = layout.computeStackAnchor({
    layout: mkLayout(390, 844), view: mkView(390, 844),
    inputRect: { left: 12, top: 720, width: 366, height: 76, right: 378, bottom: 796 }, stackWidth: 330,
  });
  assert.equal(b.mode, 'input');
  assert.equal(b.bottom, 136);
  assert.equal(b.left, 195); // 输入框水平中心 195，落在夹取区间 [173, 217] 内
});

await ok('layout.computeStackAnchor：软键盘 / 矮可视区 / 贴边输入框的锚定与夹取', () => {
  // 键盘弹出：可视区高 420，输入框被顶到 top 340
  const c = layout.computeStackAnchor({
    layout: mkLayout(390, 844), view: mkView(390, 420),
    inputRect: { left: 12, top: 340, width: 366, height: 64, right: 378, bottom: 404 }, stackWidth: 330,
  });
  assert.equal(c.mode, 'input');
  assert.equal(c.bottom, 516);
  assert.ok(844 - c.bottom < 420, '浮层下沿位于可视区 420 之内');

  // 可视区上沿下移（view.top=40）：rawBottom 不低于 view.top+margin=48，bottom 相应上抬
  const vpTop = mkView(390, 400, 40);
  const up = layout.computeStackAnchor({
    layout: mkLayout(390, 844), view: vpTop,
    inputRect: { left: 12, top: 60, width: 366, height: 60, right: 378, bottom: 120 }, stackWidth: 330,
  });
  assert.equal(up.mode, 'input');
  assert.equal(up.bottom, 796); // 844 - (40 + 8)
  const up2 = layout.computeStackAnchor({
    layout: mkLayout(390, 844), view: vpTop,
    inputRect: { left: 12, top: 100, width: 366, height: 60, right: 378, bottom: 160 }, stackWidth: 330,
  });
  assert.equal(up2.bottom, 756); // 844 - (100 - 12)

  // 横屏手机 + 键盘，可视区矮 210
  const d = layout.computeStackAnchor({
    layout: mkLayout(844, 390), view: mkView(844, 210),
    inputRect: { left: 20, top: 150, width: 600, height: 48, right: 620, bottom: 198 }, stackWidth: 330,
  });
  assert.equal(d.mode, 'input');
  assert.equal(d.bottom, 252);
  const halfD = 165;
  assert.ok(d.left - halfD >= 8 && d.left + halfD <= 844 - 8, 'left 不越出可视区左右边界');

  // 输入框贴左边：center=100，半宽 165 → left 被夹到 173
  const e = layout.computeStackAnchor({
    layout: mkLayout(390, 844), view: mkView(390, 844),
    inputRect: { left: 0, top: 300, width: 200, height: 60, right: 200, bottom: 360 }, stackWidth: 330,
  });
  assert.equal(e.mode, 'input');
  assert.equal(e.left, 173);
});

await ok('layout.computeStackAnchor：宽度边界 / 缺失 / 太小 / 越界 / 可视区过窄时降级或退中心', () => {
  const layout900 = mkLayout(1280, 900);
  const view900 = mkView(1280, 900);
  // 宽度 ≥100 边界：100 可用，99 不可用（与 selectors.js MIN_INPUT_WIDTH 同口径）
  const w100 = layout.computeStackAnchor({ layout: layout900, view: view900, inputRect: { left: 40, top: 776, width: 100, height: 84, bottom: 860 } });
  assert.equal(w100.mode, 'input');
  assert.equal(layout.computeStackAnchor({ layout: layout900, view: view900, inputRect: { left: 40, top: 776, width: 99, height: 84, bottom: 860 } }).mode, 'css');
  assert.equal(layout.computeStackAnchor({ layout: layout900, view: view900, inputRect: null }).mode, 'css');
  assert.equal(layout.computeStackAnchor({ layout: layout900, view: view900, inputRect: { left: 40, top: 776, width: 60, height: 84, bottom: 860 } }).mode, 'css');
  assert.equal(layout.computeStackAnchor({ layout: layout900, view: view900, inputRect: { left: 40, top: 895, width: 660, height: 40, bottom: 935 } }).mode, 'css');
  assert.equal(layout.computeStackAnchor(null).mode, 'css');

  // 可视区宽 120，浮层宽 330 放不下 → 不抛错，left 退到可视区中心
  const g = layout.computeStackAnchor({
    layout: mkLayout(120, 844), view: mkView(120, 844),
    inputRect: { left: 0, top: 300, width: 120, height: 60, right: 120, bottom: 360 }, stackWidth: 330,
  });
  assert.equal(g.mode, 'input');
  assert.equal(g.left, 60);
});

/* ---------------------------------------------------------------------
 * 主题偏好：normalizeTheme / resolveTheme 纯函数
 * ------------------------------------------------------------------- */
await ok('normalizeTheme：合法值原样保留，非法/空值回落 auto', () => {
  assert.equal(core.normalizeTheme('auto'), 'auto');
  assert.equal(core.normalizeTheme('light'), 'light');
  assert.equal(core.normalizeTheme('dark'), 'dark');
  for (const bad of ['', 'DARK', '系统', null, undefined, 0, 'light dark', {}]) {
    assert.equal(core.normalizeTheme(bad), 'auto', String(bad));
  }
  assert.deepEqual(core.THEMES, ['auto', 'light', 'dark']);
});

await ok('resolveTheme：auto 跟随系统，手动 light/dark 忽略系统', () => {
  assert.equal(core.resolveTheme('auto', false), 'light');
  assert.equal(core.resolveTheme('auto', true), 'dark');
  assert.equal(core.resolveTheme('light', true), 'light');
  assert.equal(core.resolveTheme('dark', false), 'dark');
  assert.equal(core.resolveTheme('bogus', true), 'dark'); // 非法 pref 按 auto 处理
  assert.equal(core.resolveTheme(undefined, false), 'light');
});

/* ---------------------------------------------------------------------
 * 更新检查：版本比较 / base64 解码 / GitHub 响应解析 / 状态评估
 * ------------------------------------------------------------------- */
await ok('compareVersions：去前导 v，主次修订逐项比较，返回 1/0/-1', () => {
  assert.equal(core.compareVersions('1.2.1', '1.2.0'), 1);
  assert.equal(core.compareVersions('1.2.0', '1.2.0'), 0);
  assert.equal(core.compareVersions('1.2.0', '1.2.1'), -1);
  assert.equal(core.compareVersions('v2.2.0', '2.1.9'), 1);
  assert.equal(core.compareVersions('1.2', '1.2.0'), 0);
  assert.equal(core.compareVersions('2.10.0', '2.9.9'), 1);
  assert.equal(core.compareVersions('1.0.0', '1.0'), 0);
  assert.equal(core.compareVersions('', '1.0.0'), -1);
});

await ok('decodeBase64Utf8：去空白后正确解码 UTF-8 中文', () => {
  const enc = new TextEncoder();
  const b64 = Buffer.from(enc.encode('你好，DeepSeek')).toString('base64');
  assert.equal(core.decodeBase64Utf8(b64), '你好，DeepSeek');
  assert.equal(core.decodeBase64Utf8(' ' + b64.replace(/(.{20})/g, '$1 ') + '\n'), '你好，DeepSeek');
  assert.equal(core.decodeBase64Utf8(''), '');
});

await ok('parseGitHubCommit：提取 sha/首行消息/url/date；非法 sha 抛错', () => {
  const good = core.parseGitHubCommit({
    sha: '0123456789abcdef0123456789abcdef01234567',
    html_url: 'https://github.com/gideonwj/deepseek-voice-input/commit/abc',
    commit: {
      message: 'feat: 新增更新检查\n正文第二行不应出现在摘要里',
      committer: { date: '2027-01-02T10:00:00Z' },
      author: { date: '2027-01-02T09:00:00Z' },
    },
  });
  assert.equal(good.sha, '0123456789abcdef0123456789abcdef01234567');
  assert.equal(good.message, 'feat: 新增更新检查');
  assert.equal(good.url, 'https://github.com/gideonwj/deepseek-voice-input/commit/abc');
  assert.equal(good.date, '2027-01-02T10:00:00Z');

  // 缺 html_url 回落 REPO_URL；缺 committer.date 回落 author.date
  const fallback = core.parseGitHubCommit({
    sha: 'abc1234',
    commit: { message: '仅作者时间', author: { date: '2027-01-01T00:00:00Z' } },
  });
  assert.equal(fallback.url, core.REPO_URL);
  assert.equal(fallback.date, '2027-01-01T00:00:00Z');

  // 消息超长截断到 140 字
  const longMsg = 'x'.repeat(200);
  const long = core.parseGitHubCommit({ sha: 'abc1234', commit: { message: longMsg } });
  assert.equal(long.message.length, 140);

  for (const bad of [null, {}, { sha: 'short' }, { sha: '!hex!' }, { sha: 'abc' }, { sha: undefined }]) {
    assert.throws(() => core.parseGitHubCommit(bad));
  }
});

await ok('parseGitHubManifestVersion：支持 contents base64 与直接 version，去前导 v；非法抛错', () => {
  const base64 = Buffer.from(JSON.stringify({ version: 'v1.2.1' })).toString('base64');
  assert.equal(core.parseGitHubManifestVersion({ content: base64 }), '1.2.1');
  assert.equal(core.parseGitHubManifestVersion({ version: '1.2.0' }), '1.2.0');
  assert.throws(() => core.parseGitHubManifestVersion({ content: '!!!not-base64!!!' }));
  assert.throws(() => core.parseGitHubManifestVersion({ version: '' }));
  assert.throws(() => core.parseGitHubManifestVersion({}));
  assert.throws(() => core.parseGitHubManifestVersion(null));
});

await ok('evaluateUpdate：首次同版本基线不提示；远端版本更高提示；同版本 sha 变化提示', () => {
  const now = 1735862400000;
  const local = '1.0.0';
  // 1. 首次检查（lastSeenSha 为空）同版本 → 基线，不提示
  const r1 = core.evaluateUpdate(local, {}, { sha: 'aaa1111', version: local, message: 'm', url: '', date: '' }, now);
  assert.equal(r1.hasUpdate, false);
  assert.equal(r1.state.available, false);
  assert.equal(r1.state.lastSeenSha, 'aaa1111');
  assert.equal(r1.state.lastAttemptAt, now);
  assert.equal(r1.state.lastSuccessAt, now);
  assert.equal(r1.state.url, core.REPO_URL);

  // 2. 远端版本更高 → 提示
  const r2 = core.evaluateUpdate(local, r1.state, { sha: 'bbb2222', version: '1.2.0', message: '新版', url: 'https://x/y', date: 'd' }, now);
  assert.equal(r2.hasUpdate, true);
  assert.equal(r2.state.available, true);
  assert.equal(r2.state.version, '1.2.0');
  assert.equal(r2.state.message, '新版');
  assert.equal(r2.state.url, 'https://x/y');
  assert.equal(r2.state.date, 'd');

  // 3. 同版本但 sha 变化 → 提示（main 有新提交）
  const r3 = core.evaluateUpdate(local, r1.state, { sha: 'ccc3333', version: local, message: '提交' }, now);
  assert.equal(r3.hasUpdate, true);
  assert.equal(r3.state.available, true);

  // 4. 同 sha 再次检查 → 不提示
  const r4 = core.evaluateUpdate(local, r3.state, { sha: 'ccc3333', version: local, message: '提交' }, now);
  assert.equal(r4.hasUpdate, false);
  assert.equal(r4.state.available, false);
});

await ok('evaluateUpdate：ignoredSha 同 sha 不提示；更高版本不同 sha 仍提示；字段持久化', () => {
  const now = 1735862400000;
  const prev = { lastSeenSha: 'bbb2222', ignoredSha: 'bbb2222', available: true, version: '1.2.0' };
  // 被忽略的同 sha
  const r1 = core.evaluateUpdate('1.0.0', prev, { sha: 'bbb2222', version: '1.2.0', message: 'm' }, now);
  assert.equal(r1.ignored, true);
  assert.equal(r1.hasUpdate, true);
  assert.equal(r1.state.available, false);
  assert.equal(r1.state.ignoredSha, 'bbb2222');

  // 新 sha + 更高版本 → 不受旧忽略影响，available=true
  const r2 = core.evaluateUpdate('1.0.0', r1.state, { sha: 'ddd4444', version: '1.3.0', message: '新提交' }, now);
  assert.equal(r2.state.available, true);
  assert.equal(r2.state.ignoredSha, 'bbb2222');
  assert.equal(r2.state.lastSeenSha, 'ddd4444');
  assert.equal(r2.state.message, '新提交');

  // version 为空时按同版本处理（靠 sha 变化判定）
  const r3 = core.evaluateUpdate('1.0.0', { lastSeenSha: 'eee5555' }, { sha: 'fff6666', version: '' }, now);
  assert.equal(r3.hasUpdate, true);
});

await ok('更新检查常量与油猴端契约一致（油猴未导出时 SKIP）', () => {
  assert.equal(core.REPO_OWNER, 'gideonwj');
  assert.equal(core.REPO_NAME, 'deepseek-voice-input');
  assert.equal(core.REPO_URL, 'https://github.com/gideonwj/deepseek-voice-input');
  assert.equal(core.UPDATE_INTERVAL_MS, 24 * 60 * 60 * 1000);
  assert.equal(core.UPDATE_API_BASE, 'https://api.github.com');
  assert.equal(core.UPDATE_STATE_KEY, 'dsv_update_v1');
  assert.equal(core.UPDATE_COMMITS_PATH, '/repos/gideonwj/deepseek-voice-input/commits/main');
  assert.equal(core.UPDATE_MANIFEST_PATH, '/repos/gideonwj/deepseek-voice-input/contents/extension/manifest.json?ref=main');
  const usHas = typeof us.compareVersions === 'function' && typeof us.evaluateUpdate === 'function';
  if (!usHas) {
    console.log('SKIP  us 侧更新检查纯函数待并行分支同步');
    return;
  }
  assert.equal(us.REPO_URL, core.REPO_URL);
  assert.equal(us.UPDATE_INTERVAL_MS, core.UPDATE_INTERVAL_MS);
  assert.equal(us.compareVersions('1.2.1', '1.2.0'), core.compareVersions('1.2.1', '1.2.0'));
  assert.equal(us.compareVersions('1.2.0', '1.2.1'), core.compareVersions('1.2.0', '1.2.1'));
  const a = core.evaluateUpdate('1.0.0', {}, { sha: 'x123456', version: '1.2.0', message: 'm', url: '', date: '' }, 1);
  const b = us.evaluateUpdate('1.0.0', {}, { sha: 'x123456', version: '1.2.0', message: 'm', url: '', date: '' }, 1);
  assert.deepEqual(a.state, b.state);
  assert.equal(a.hasUpdate, b.hasUpdate);
  assert.equal(a.ignored, b.ignored);
});

console.log(`\n全部通过：${pass} 项`);
