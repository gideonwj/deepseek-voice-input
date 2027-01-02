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
  assert.equal(us.WORKLET_CHUNK_FRAMES, 640);
  assert.equal(typeof us.buildBusinessParams, 'function');
  assert.equal(typeof us.createResultAccumulator, 'function');
});

// 12. normalizeTheme：合法取值直通；null/undefined/''/非法值回落 'auto'
await ok('normalizeTheme 合法直通，非法/空值回落 auto', () => {
  assert.equal(us.normalizeTheme('auto'), 'auto');
  assert.equal(us.normalizeTheme('light'), 'light');
  assert.equal(us.normalizeTheme('dark'), 'dark');
  assert.equal(us.normalizeTheme(null), 'auto');
  assert.equal(us.normalizeTheme(undefined), 'auto');
  assert.equal(us.normalizeTheme(''), 'auto');
  assert.equal(us.normalizeTheme('purple'), 'auto');
  assert.deepEqual(us.THEMES, ['auto', 'light', 'dark']);
});

// 13. resolveTheme：auto 跟随系统；手动 light/dark 不随系统；非法偏好按 auto
await ok('resolveTheme：auto 跟随 systemDark，手动 light/dark 固定返回', () => {
  assert.equal(us.resolveTheme('auto', true), 'dark');
  assert.equal(us.resolveTheme('auto', false), 'light');
  assert.equal(us.resolveTheme('light', true), 'light');
  assert.equal(us.resolveTheme('light', false), 'light');
  assert.equal(us.resolveTheme('dark', true), 'dark');
  assert.equal(us.resolveTheme('dark', false), 'dark');
  assert.equal(us.resolveTheme('weird', true), 'dark');
  assert.equal(us.resolveTheme('weird', false), 'light');
});

// 14. compareVersions：去前导 v，按主次修订比较；相等 0 / 高 1 / 低 -1
await ok('compareVersions 数字段比较（含 v 前缀、10>9、补齐段）', () => {
  assert.equal(us.compareVersions('2.1.2', '2.1.0'), 1);
  assert.equal(us.compareVersions('2.1.0', '2.1.2'), -1);
  assert.equal(us.compareVersions('2.1.0', '2.1.0'), 0);
  assert.equal(us.compareVersions('v2.1.0', '2.1.0'), 0);
  assert.equal(us.compareVersions('2.2.0', '2.1.9'), 1);
  assert.equal(us.compareVersions('1.10.0', '1.9.0'), 1);
  assert.equal(us.compareVersions('2.1', '2.1.0'), 0);
  assert.equal(us.compareVersions('', '2.1.0'), -1);
  assert.equal(us.compareVersions(undefined, '0.0.0'), 0);
});

// 15. decodeBase64Utf8：ASCII 与中文 UTF-8 均正确解码，去空白
await ok('decodeBase64Utf8 解码 ASCII 与中文 UTF-8（含空白去除）', () => {
  const ascii = Buffer.from('hello', 'utf8').toString('base64');
  assert.equal(us.decodeBase64Utf8(ascii), 'hello');
  const zh = Buffer.from('你好，世界', 'utf8').toString('base64');
  assert.equal(us.decodeBase64Utf8(zh), '你好，世界');
  const withWs = ' ' + zh.slice(0, 8) + '\n ' + zh.slice(8) + ' ';
  assert.equal(us.decodeBase64Utf8(withWs), '你好，世界');
  assert.equal(us.decodeBase64Utf8(null), '');
});

// 16. parseGitHubCommit：合法字段抽取；html_url 缺省回落 REPO_URL；sha/message/date 非法抛错
await ok('parseGitHubCommit 解析合法提交并对非法 sha/空 message 抛错', () => {
  const json = {
    sha: 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678',
    html_url: 'https://github.com/gideonwj/deepseek-voice-input/commit/a1b2c3d',
    commit: {
      message: 'fix: 修复设置面板主题切换\n\n多行正文不应进入标题',
      committer: { date: '2027-01-02T08:00:00Z' },
      author: { date: '2027-01-02T07:00:00Z' },
    },
  };
  const r = us.parseGitHubCommit(json);
  assert.equal(r.sha, 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678');
  assert.equal(r.message, 'fix: 修复设置面板主题切换');
  assert.equal(r.url, json.html_url);
  assert.equal(r.date, '2027-01-02T08:00:00Z');

  // 缺 html_url → 回落 REPO_URL；缺 committer.date → 取 author.date
  const fallback = us.parseGitHubCommit({
    sha: '0123456789abcdef',
    commit: { message: 'chore: 提交', author: { date: '2027-01-01T00:00:00Z' } },
  });
  assert.equal(fallback.url, us.REPO_URL);
  assert.equal(fallback.date, '2027-01-01T00:00:00Z');

  // 超长 message 截断到 140 字
  const longMsg = 'x'.repeat(200);
  const longR = us.parseGitHubCommit({ sha: 'abc1234def567890', commit: { message: longMsg } });
  assert.equal(longR.message.length, 140);

  assert.throws(() => us.parseGitHubCommit({ sha: 'short', commit: { message: 'x' } }));
  assert.throws(() => us.parseGitHubCommit({ sha: 'zzzzzzzz', commit: { message: 'x' } }));
  assert.throws(() => us.parseGitHubCommit({ sha: 'abc1234', commit: { message: '  ' } }));
  assert.throws(() => us.parseGitHubCommit(null));
});

// 17. parseGitHubManifestVersion：contents API base64 解码 / 直给 version；去 v；非法抛错
await ok('parseGitHubManifestVersion 解码 contents API 与直给版本，非法抛错', () => {
  const manifest = Buffer.from(JSON.stringify({ version: 'v2.1.2' }), 'utf8').toString('base64');
  assert.equal(us.parseGitHubManifestVersion({ content: manifest }), '2.1.2');
  assert.equal(us.parseGitHubManifestVersion({ version: '2.1.0' }), '2.1.0');
  assert.equal(us.parseGitHubManifestVersion({ version: 'v2.1.0' }), '2.1.0');
  assert.throws(() => us.parseGitHubManifestVersion({ content: Buffer.from('not-json', 'utf8').toString('base64') }));
  assert.throws(() => us.parseGitHubManifestVersion({ version: '' }));
  assert.throws(() => us.parseGitHubManifestVersion({}));
  assert.throws(() => us.parseGitHubManifestVersion(null));
});

// 18. evaluateUpdate：版本更高 / 同版本首检基线 / 同版本 sha 变了 / 已忽略 / 状态字段映射
await ok('evaluateUpdate 覆盖版本更高、同版本基线、sha 变动、忽略与字段回退', () => {
  const now = 1735820000000;
  const remote = { sha: 'aaa111bbb222', version: '2.1.2', message: 'fix: 更新', url: 'https://github.com/x/commit/aaa', date: '2027-01-02T08:00:00Z' };

  // 版本更高 → 提示，未忽略
  let r = us.evaluateUpdate('2.1.0', {}, remote, now);
  assert.equal(r.hasUpdate, true);
  assert.equal(r.ignored, false);
  assert.equal(r.state.available, true);
  assert.equal(r.state.lastAttemptAt, now);
  assert.equal(r.state.lastSuccessAt, now);
  assert.equal(r.state.lastSeenSha, remote.sha);
  assert.equal(r.state.ignoredSha, '');
  assert.equal(r.state.version, '2.1.2');
  assert.equal(r.state.message, 'fix: 更新');
  assert.equal(r.state.url, remote.url);
  assert.equal(r.state.date, remote.date);

  // 同版本 + prev.lastSeenSha 为空 → 首检基线，不提示
  r = us.evaluateUpdate('2.1.0', { lastSeenSha: '' }, { sha: 'ccc333', version: '2.1.0', message: 'x' }, now);
  assert.equal(r.hasUpdate, false);
  assert.equal(r.state.available, false);

  // 同版本 + sha 改变 → 提示
  r = us.evaluateUpdate('2.1.0', { lastSeenSha: 'oldsha0000000000' }, { sha: 'newsha11111111', version: '2.1.0', message: 'y' }, now);
  assert.equal(r.hasUpdate, true);
  assert.equal(r.state.available, true);

  // 同版本 + sha 未变 → 不提示
  r = us.evaluateUpdate('2.1.0', { lastSeenSha: 'same1111111111' }, { sha: 'same1111111111', version: '2.1.0' }, now);
  assert.equal(r.hasUpdate, false);

  // 已忽略同 sha → 不提示
  r = us.evaluateUpdate('2.1.0', { lastSeenSha: 'aaa111bbb222', ignoredSha: 'aaa111bbb222' }, remote, now);
  assert.equal(r.ignored, true);
  assert.equal(r.hasUpdate, true);
  assert.equal(r.state.available, false);
  assert.equal(r.state.ignoredSha, 'aaa111bbb222');

  // 更高版本但被忽略的是旧 sha → 仍提示
  r = us.evaluateUpdate('2.1.0', { lastSeenSha: 'old9999999999', ignoredSha: 'old9999999999' }, remote, now);
  assert.equal(r.ignored, false);
  assert.equal(r.state.available, true);

  // url/date 缺省回落 REPO_URL / 空串；prev.lastSeenSha 保留
  r = us.evaluateUpdate('2.1.0', { lastSeenSha: 'keepme0000000', ignoredSha: '' }, { sha: 'zzz0000', version: '2.1.3', message: '' }, now);
  assert.equal(r.state.url, us.REPO_URL);
  assert.equal(r.state.date, '');
  assert.equal(r.state.lastSeenSha, 'zzz0000');
});

// 19. 更新检查常量与默认配置：仓库元信息、节流间隔、状态键、API 路径、默认开关
await ok('更新检查常量齐全，DEFAULT_CONFIG 默认 theme=auto / updateCheck=true / updateApiBase 空', () => {
  assert.equal(us.REPO_OWNER, 'gideonwj');
  assert.equal(us.REPO_NAME, 'deepseek-voice-input');
  assert.equal(us.REPO_URL, 'https://github.com/gideonwj/deepseek-voice-input');
  assert.equal(us.UPDATE_INTERVAL_MS, 24 * 60 * 60 * 1000);
  assert.equal(us.UPDATE_API_BASE, 'https://api.github.com');
  assert.equal(us.UPDATE_STATE_KEY, 'dsv_update_v1');
  assert.equal(us.UPDATE_COMMITS_PATH, '/repos/gideonwj/deepseek-voice-input/commits/main');
  assert.equal(us.UPDATE_MANIFEST_PATH, '/repos/gideonwj/deepseek-voice-input/contents/extension/manifest.json?ref=main');
});

// 20. captureStreamBaseline：从输入框类元素生成流式写入基准（光标区间 + 进入前快照）
await ok('captureStreamBaseline 生成光标区间与 expected 文本快照，容错缺字段与反向区间', () => {
  // 正常光标在中间：before/after 按光标切分，expected 为完整文本
  const b = us.captureStreamBaseline({ value: '你好世界', selectionStart: 2, selectionEnd: 2 });
  assert.equal(b.start, 2);
  assert.equal(b.end, 2);
  assert.equal(b.before, '你好');
  assert.equal(b.after, '世界');
  assert.equal(b.expected, '你好世界');

  // 缺 selectionStart/End → 默认落到文本末尾
  const tail = us.captureStreamBaseline({ value: 'abc' });
  assert.equal(tail.start, 3);
  assert.equal(tail.end, 3);
  assert.equal(tail.before, 'abc');
  assert.equal(tail.after, '');

  // 反向区间 start > end → 夹到 end
  const rev = us.captureStreamBaseline({ value: 'abcd', selectionStart: 3, selectionEnd: 1 });
  assert.equal(rev.start, 1);
  assert.equal(rev.end, 1);
  assert.equal(rev.before, 'a');
  assert.equal(rev.after, 'bcd');

  // 空值安全
  const empty = us.captureStreamBaseline({ value: '' });
  assert.equal(empty.before, '');
  assert.equal(empty.after, '');
  assert.equal(empty.expected, '');
});

// 21. streamBaselineValid：节点存活且当前值与快照一致才算基准有效（对齐扩展 content.js）
await ok('streamBaselineValid 校验节点存活与基准快照一致，中途改动/脱离/纯元素均判无效', () => {
  const el = (value, connected = true) => ({ value, isConnected: connected });

  // 基准有效：值一致且节点存活
  assert.equal(us.streamBaselineValid({ expected: 'abc', plain: false }, el('abc')), true);

  // 用户中途改过内容 → 当前值与快照不一致，无效
  assert.equal(us.streamBaselineValid({ expected: 'abc', plain: false }, el('xyz')), false);

  // 节点脱离 DOM → 无效
  assert.equal(us.streamBaselineValid({ expected: 'abc', plain: false }, el('abc', false)), false);

  // 纯元素（contenteditable 等）→ 无效
  assert.equal(us.streamBaselineValid({ plain: true }, el('abc')), false);

  // 空基准 / 空元素 → 无效
  assert.equal(us.streamBaselineValid(null, el('abc')), false);
  assert.equal(us.streamBaselineValid({ expected: 'abc', plain: false }, null), false);
});

console.log(`\n全部通过：${pass} 项`);
