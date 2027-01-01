// 离线单元测试：加载 userscript 的纯逻辑部分并核对官方文档样例
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const us = require(path.join(here, '..', 'deepseek-voice.user.js'));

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
  const sig = await us.hmacSha256Base64(
    apiSecret,
    `host: iat-api.xfyun.cn\ndate: ${date}\nGET /v2/iat HTTP/1.1`
  );
  assert.equal(sig, 'Hp3Ty4ZkSBmL8jKyOLpQiv9Sr5nvmeYEH7WsL/ZO2Jg=');
});

// 2. buildAuthUrl 输出的 URL 结构和编码
await ok('buildAuthUrl 生成的 URL 可解码且字段齐全', async () => {
  const url = await us.buildAuthUrl({
    apiKey: 'keyxxxxxxxx8ee279348519exxxxxxxx',
    apiSecret: 'secretxxxxxxxx2df7900c09xxxxxxxx',
    date: 'Wed, 10 Jul 2019 07:35:43 GMT',
  });
  assert.ok(url.startsWith('wss://iat-api.xfyun.cn/v2/iat?authorization='), url.slice(0, 80));
  const u = new URL(url);
  assert.equal(u.searchParams.get('host'), 'iat-api.xfyun.cn');
  assert.equal(u.searchParams.get('date'), 'Wed, 10 Jul 2019 07:35:43 GMT');
  const origin = Buffer.from(u.searchParams.get('authorization'), 'base64').toString('utf8');
  assert.equal(
    origin,
    'api_key="keyxxxxxxxx8ee279348519exxxxxxxx", algorithm="hmac-sha256", headers="host date request-line", signature="Hp3Ty4ZkSBmL8jKyOLpQiv9Sr5nvmeYEH7WsL/ZO2Jg="'
  );
  console.log('      URL 长度 ' + url.length + '，authorization 解码正确');
});

// 3. 重采样：48k → 16k，时长与幅度保持
await ok('resampleLinear 48k→16k 输出长度 = 输入 1/3 且不改变正弦形状', () => {
  const n = 4800; // 0.1s @48k
  const f = new Float32Array(n);
  for (let i = 0; i < n; i++) f[i] = Math.sin((2 * Math.PI * 440 * i) / 48000);
  const out = us.resampleLinear(f, 48000, 16000);
  assert.equal(out.length, 1600);
  for (let i = 0; i < out.length - 2; i++) {
    assert.ok(Math.abs(out[i] - Math.sin((2 * Math.PI * 440 * i) / 16000)) < 0.03, 'sample ' + i);
  }
});

// 4. PCM 编码：字节数 = 样本数×2，小端 16bit，幅度没溢出
await ok('float32ToPcm16Bytes 16k 直通 & 48k 重采样，字节序/幅度正确', () => {
  const oneSec16k = new Float32Array(16000).fill(0.5);
  const b1 = us.float32ToPcm16Bytes(oneSec16k, 16000);
  assert.equal(b1.length, 32000);
  const dv = new DataView(b1.buffer, b1.byteOffset, b1.byteLength);
  assert.equal(dv.getInt16(0, true), Math.round(0.5 * 0x7fff));

  const oneSec48k = new Float32Array(48000).fill(-1);
  const b2 = us.float32ToPcm16Bytes(oneSec48k, 48000);
  assert.equal(b2.length, 32000);
  const dv2 = new DataView(b2.buffer, b2.byteOffset, b2.byteLength);
  assert.equal(dv2.getInt16(2, true), -32768);

  // 40ms 一帧正好 1280 字节
  const frame = us.float32ToPcm16Bytes(new Float32Array(640), 16000);
  assert.equal(frame.length, 1280);
});

// 5. 识别结果解析
await ok('extractWsText 正确拼接 ws[].cw[].w 并容忍缺字段', () => {
  assert.equal(
    us.extractWsText({ status: 1, result: { ws: [{ cw: [{ w: '大家' }] }, { cw: [{ w: '好' }] }] } }),
    '大家好'
  );
  assert.equal(us.extractWsText({ status: 2, result: { ws: [{ cw: [{ wp: 'n', w: '。' }] }] } }), '。');
  assert.equal(us.extractWsText({ status: 2 }), '');
  assert.equal(us.extractWsText(null), '');
  assert.equal(us.extractWsText({ result: { ws: 'bad' } }), '');
});

// 6. 错误码中文说明（照录讯飞官方《语音听写（流式版）WebAPI 文档》错误码表原文）
await ok('describeError 按官方错误码表原文展示并保留未知码原始信息', () => {
  assert.equal(Object.keys(us.ERROR_TEXT).length, 34);
  assert.equal(us.describeError(11200, 'no license'), '讯飞错误 11200：总调用量超过上限、功能未授权或授权已过期。处理方式：查看当前套餐用量是否已到上线');
  assert.equal(us.describeError(11201, ''), '讯飞错误 11201：日流控超限。处理方式：可联系商务提高每日调用次数');
  assert.equal(us.describeError(10313, ''), '讯飞错误 10313：appid为空。处理方式：检查common参数是否正确上传，或common中的app_id参数是否正确上传或是否为空');
  assert.equal(us.describeError(10005, ''), '讯飞错误 10005：appid授权失败。处理方式：确认appid是否正确，是否开通了听写服务');
  assert.ok(us.describeError(99999, 'oops').includes('99999') && us.describeError(99999, 'oops').includes('oops'));
});

// 7. buildBusinessParams：中文带 dwa=wpgs，英文不带；eos 优先级 opts > cfg > 3000
await ok('buildBusinessParams 中文携带 dwa=wpgs，英文不带 dwa，eos 取值优先级正确', () => {
  const zh = us.buildBusinessParams({ language: 'zh_cn', eos: 3000 });
  assert.equal(zh.language, 'zh_cn');
  assert.equal(zh.domain, 'iat');
  assert.equal(zh.accent, 'mandarin');
  assert.equal(zh.eos, 3000);
  assert.equal(zh.ptt, 1);
  assert.equal(zh.rlang, 'zh-cn');
  assert.equal(zh.nunum, 1);
  assert.equal(zh.dwa, 'wpgs');

  const def = us.buildBusinessParams({});
  assert.equal(def.language, 'zh_cn');
  assert.equal(def.eos, 3000);
  assert.equal(def.dwa, 'wpgs');

  const en = us.buildBusinessParams({ language: 'en_us' });
  assert.equal(en.language, 'en_us');
  assert.equal(Object.prototype.hasOwnProperty.call(en, 'dwa'), false);

  const optEos = us.buildBusinessParams({ eos: 3000 }, { eos: 2000 });
  assert.equal(optEos.eos, 2000);
  assert.equal(optEos.dwa, 'wpgs');

  const enOpt = us.buildBusinessParams({ language: 'en_us' }, { eos: 2000 });
  assert.equal(enOpt.language, 'en_us');
  assert.equal(enOpt.eos, 2000);
  assert.equal(Object.prototype.hasOwnProperty.call(enOpt, 'dwa'), false);
});

// 8. createResultAccumulator：官方动态修正场景（apd 追加 → rpl rg 单点替换 → rpl 大区间替换 → 无 sn 兼容 → reset）
await ok('createResultAccumulator 按 pgs=apd/rpl + rg 区间维护 sn 映射并升序拼接', () => {
  const acc = us.createResultAccumulator();
  const msg = (sn, pgs, rg, piece) => ({
    result: { sn, pgs, rg, ws: [{ cw: [{ w: piece }] }] },
  });

  // apd sn1「大家」
  let r = acc.apply(msg(1, 'apd', null, '大家'));
  assert.equal(r.text, '大家');
  assert.equal(r.piece, '大家');
  assert.equal(r.changed, true);
  // apd sn2「好」
  r = acc.apply(msg(2, 'apd', null, '好'));
  assert.equal(r.text, '大家好');
  // rpl rg[2,2]：sn2 替换为「好吗」
  r = acc.apply(msg(2, 'rpl', [2, 2], '好吗'));
  assert.equal(r.text, '大家好吗');
  // rpl 再替换：sn2 换回「好」
  r = acc.apply(msg(2, 'rpl', [2, 2], '好'));
  assert.equal(r.text, '大家好');
  // rpl 大区间 rg[1,2]：删除 sn1/sn2，sn3 写入「你好世界」
  r = acc.apply(msg(3, 'rpl', [1, 2], '你好世界'));
  assert.equal(r.text, '你好世界');
  // 无有效 sn 的历史/mock 数据追加到 fallback
  r = acc.apply({ result: { ws: [{ cw: [{ w: '。' }] }] } });
  assert.equal(r.text, '你好世界。');
  assert.equal(acc.getText(), '你好世界。');
  // reset 清空
  acc.reset();
  assert.equal(acc.getText(), '');
});

// 9. createResultAccumulator：异常入参不抛错；rg 容错（单值删除 / 非数字 / 缺字段）
await ok('createResultAccumulator 异常入参容错不抛错，rg 单值与缺省场景安全', () => {
  const acc = us.createResultAccumulator();
  assert.doesNotThrow(() => acc.apply(null));
  assert.doesNotThrow(() => acc.apply(undefined));
  assert.doesNotThrow(() => acc.apply({}));
  assert.equal(acc.getText(), '');

  acc.apply({ result: { sn: 1, pgs: 'apd', ws: [{ cw: [{ w: '一' }] }] } });
  acc.apply({ result: { sn: 2, pgs: 'apd', ws: [{ cw: [{ w: '二' }] }] } });
  // rg 只有 1 个值：先删 rg[0]，再把新片写到 sn（sn 与被删序号不同，可见删除生效）
  acc.apply({ result: { sn: 3, pgs: 'rpl', rg: [1], ws: [{ cw: [{ w: '三' }] }] } });
  assert.equal(acc.getText(), '二三');
  // rg 非数字：不删区间，只写入新片
  acc.apply({ result: { sn: 2, pgs: 'rpl', rg: ['x', 'y'], ws: [{ cw: [{ w: '四' }] }] } });
  assert.equal(acc.getText(), '四三');
  acc.reset();
  assert.equal(acc.getText(), '');

  // 非正整数 sn（字符串等）走 fallback，rg 非整数不删区间
  const acc2 = us.createResultAccumulator();
  acc2.apply({ result: { sn: '1', pgs: 'apd', ws: [{ cw: [{ w: '甲' }] }] } });
  acc2.apply({ result: { sn: '2', pgs: 'rpl', rg: ['1', '2'], ws: [{ cw: [{ w: '乙' }] }] } });
  assert.equal(acc2.getText(), '甲乙');
});

// 10. 源码断言：已彻底移除 ScriptProcessorNode + gain=0 hack，已迁移 AudioWorklet；常量与导出齐全
await ok('user.js 源码不含 createScriptProcessor/gain.value=0，含 AudioWorkletNode 与 PCM_WORKLET_SOURCE', () => {
  const src = fs.readFileSync(path.join(here, '..', 'deepseek-voice.user.js'), 'utf8');
  assert.ok(!src.includes('createScriptProcessor'), '源码不应再出现 createScriptProcessor');
  assert.ok(!src.includes('gain.value = 0'), '源码不应再出现 gain.value=0 驱动 hack');
  assert.ok(src.includes('AudioWorkletNode'), '源码应使用 AudioWorkletNode');
  assert.ok(src.includes('PCM_WORKLET_SOURCE'), '源码应内嵌 PCM_WORKLET_SOURCE');
  assert.ok(src.includes('audioWorklet.addModule'), '源码应调用 addModule 加载 worklet');
});

// 11. 导出齐全：动态修正常量与两个纯函数均在 Node 导出清单中
await ok('IAT_DWA / WORKLET 常量与 buildBusinessParams / createResultAccumulator 导出齐全', () => {
  assert.equal(us.IAT_DWA, 'wpgs');
  assert.equal(us.WORKLET_PROCESSOR, 'dsv-pcm-capture');
  assert.equal(us.WORKLET_CHUNK_FRAMES, 1024);
  assert.equal(typeof us.buildBusinessParams, 'function');
  assert.equal(typeof us.createResultAccumulator, 'function');
});

console.log(`\n全部通过：${pass} 项`);
