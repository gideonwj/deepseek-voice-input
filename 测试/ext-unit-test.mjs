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

console.log(`\n全部通过：${pass} 项`);
