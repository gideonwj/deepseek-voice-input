// 扩展共享纯逻辑离线单元测试（对应原 userscript 的 6 项断言 + 扩展专属检查）
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const core = require(path.join(here, '..', 'extension', 'shared', 'core.js'));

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

// 6. 错误码中文说明
await ok('describeError 给出中文原因并保留未知码原始信息', () => {
  assert.ok(core.describeError(11200, 'no license').includes('语音听写'));
  assert.ok(core.describeError(11201, '').includes('11201'));
  assert.ok(core.describeError(99999, 'oops').includes('99999') && core.describeError(99999, 'oops').includes('oops'));
});

// 7. 扩展专属：默认配置与就绪判断
await ok('DEFAULT_CONFIG 字段齐全且 configReady 仅在三项密钥齐全时为真', () => {
  assert.deepEqual(Object.keys(core.DEFAULT_CONFIG).sort(),
    ['apiKey', 'apiSecret', 'appId', 'autoSend', 'eos', 'endpoint', 'language'].sort());
  assert.equal(core.DEFAULT_CONFIG.endpoint, '');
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
  assert.equal(core.VERSION, '1.1.0');
});

// 8. 协议常量
await ok('协议常量：帧长 1280 字节、泵频 40ms、上限 55 秒', () => {
  assert.equal(core.FRAME_BYTES, 1280);
  assert.equal(core.PUMP_MS, 40);
  assert.equal(core.MAX_RECORD_MS, 55000);
  assert.equal(core.CFG_KEY, 'dsv_config_v1');
});

// 选择器单一事实源（extension/shared/selectors.js）纯判定与 DOM 路径
const selectors = require(path.join(here, '..', 'extension', 'shared', 'selectors.js'));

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

await ok('输入框策略：placeholder 优先，其次最靠下', async () => {
  const preferred = fakeEl({ placeholder: '给 DeepSeek 发送消息', bottom: 100 });
  const other = fakeEl({ placeholder: '', bottom: 900 });
  const hit = selectors.chooseInput([other, preferred], []);
  assert.equal(hit.el, preferred, 'placeholder 命中应优先于位置');
  assert.equal(hit.strategy, 'textarea-placeholder');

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
  // 三数组长度与顺序与实现字面量钉死
  assert.deepEqual(selectors.TARGETS.input, ['textarea-placeholder', 'textarea-bottom-most', 'contenteditable-bottom-most']);
  assert.deepEqual(selectors.TARGETS.toolbar, ['geometric-near-input']);
  assert.deepEqual(selectors.TARGETS.send, ['ds-primary-button', 'aria-label-send']);
  // chooseInput 三种返回依次对应 TARGETS.input 顺序
  const t0 = selectors.chooseInput([fakeEl({ placeholder: '发送消息' })], []);
  assert.equal(t0.strategy, selectors.TARGETS.input[0]);
  const t1 = selectors.chooseInput([fakeEl({ bottom: 100 }), fakeEl({ bottom: 900 })], []);
  assert.equal(t1.strategy, selectors.TARGETS.input[1]);
  const t2 = selectors.chooseInput([], [fakeEl({ bottom: 500 })]);
  assert.equal(t2.strategy, selectors.TARGETS.input[2]);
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

await ok('输入框 DOM 路径：placeholder 优先、最靠下、回落 editable、editable 不抢占', () => {
  const wide = (bottom) => ({ left: 0, right: 800, top: 0, bottom, width: 800, height: 40 });
  const taPh = makeEl({ attrs: { placeholder: '给 DeepSeek 发送消息' }, rect: wide(100) });
  let doc = makeDoc({ textarea: [taPh], '[contenteditable="true"]': [] });
  let r = selectors.findEditableDetailed(doc, fakeWin);
  assert.equal(r.strategy, selectors.TARGETS.input[0]);
  assert.equal(r.el, taPh);

  const ta1 = makeEl({ rect: wide(100) });
  const ta2 = makeEl({ rect: wide(900) });
  doc = makeDoc({ textarea: [ta1, ta2], '[contenteditable="true"]': [] });
  r = selectors.findEditableDetailed(doc, fakeWin);
  assert.equal(r.strategy, selectors.TARGETS.input[1]);
  assert.equal(r.el, ta2);

  const taHidden = makeEl({ style: { display: 'none' }, rect: wide(100) });
  const ed = makeEl({ rect: wide(500) });
  doc = makeDoc({ textarea: [taHidden], '[contenteditable="true"]': [ed] });
  r = selectors.findEditableDetailed(doc, fakeWin);
  assert.equal(r.strategy, selectors.TARGETS.input[2]);
  assert.equal(r.el, ed);

  // 有可见 textarea 时，contenteditable 即使存在也不采用
  const ed2 = makeEl({ rect: wide(800) });
  doc = makeDoc({ textarea: [ta1], '[contenteditable="true"]': [ed2] });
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

console.log(`\n全部通过：${pass} 项`);
