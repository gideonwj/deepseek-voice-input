// 用真实讯飞密钥 + 本地 TTS 语音文件，走与实际脚本相同的鉴权/分帧协议做一次真实识别验证
// 用法：XFY_APPID=... XFY_APIKEY=... XFY_APISECRET=... node real-xfyun-check.mjs <wav文件> [zh_cn|en_us]
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const us = require(path.join(here, '..', 'deepseek-voice.user.js'));
const { buildAuthUrl, hmacSha256Base64, float32ToPcm16Bytes, extractWsText, describeError } = us;

const wavPath = process.argv[2];
const lang = process.argv[3] === 'en_us' ? 'en_us' : 'zh_cn';
const appId = process.env.XFY_APPID;
const apiKey = process.env.XFY_APIKEY;
const apiSecret = process.env.XFY_APISECRET;
if (!appId || !apiKey || !apiSecret) { console.error('缺少环境变量'); process.exit(2); }

function parseWav(buf) {
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') throw new Error('不是 WAV');
  let off = 12, fmt = null, data = null;
  while (off + 8 <= buf.length) {
    const id = buf.toString('ascii', off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    const body = off + 8;
    if (id === 'fmt ') {
      fmt = { format: buf.readUInt16LE(body), channels: buf.readUInt16LE(body + 2), rate: buf.readUInt32LE(body + 4), bits: buf.readUInt16LE(body + 14) };
    } else if (id === 'data') {
      data = buf.subarray(body, Math.min(buf.length, body + size));
    }
    off = body + size + (size % 2);
  }
  if (!fmt || !data) throw new Error('WAV 缺 fmt/data');
  if (fmt.format !== 1) throw new Error('只支持 PCM WAV，format=' + fmt.format);
  if (fmt.bits !== 16) throw new Error('只支持 16bit WAV，bits=' + fmt.bits);
  const n = Math.floor(data.length / 2 / fmt.channels);
  const f32 = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let c = 0; c < fmt.channels; c++) s += data.readInt16LE((i * fmt.channels + c) * 2) / 32768;
    f32[i] = s / fmt.channels;
  }
  return { f32, rate: fmt.rate, channels: fmt.channels, seconds: n / fmt.rate };
}

// 与脚本内算法一致的同步 HMAC（Node 环境）
import nodeCrypto from 'node:crypto';
function hmacSync(secret, text) { return nodeCrypto.createHmac('sha256', secret).update(text).digest('base64'); }

const wav = parseWav(fs.readFileSync(wavPath));
console.log(`WAV: ${wav.rate}Hz ${wav.channels}ch ${wav.f32.length} 采样 ≈ ${wav.seconds.toFixed(2)} 秒`);
const pcm = float32ToPcm16Bytes(wav.f32, wav.rate);
console.log('转 16k/16bit/单声道 PCM：' + pcm.length + ' 字节');

const date = new Date().toUTCString();
const host = 'iat-api.xfyun.cn';
const pathName = '/v2/iat';
const sigOrigin = `host: ${host}\ndate: ${date}\nGET ${pathName} HTTP/1.1`;
const sig = hmacSync(apiSecret, sigOrigin);
const authOrigin = `api_key="${apiKey}", algorithm="hmac-sha256", headers="host date request-line", signature="${sig}"`;
const authB64 = Buffer.from(authOrigin, 'utf8').toString('base64');
const url = `wss://${host}${pathName}?authorization=${encodeURIComponent(authB64)}&date=${encodeURIComponent(date)}&host=${encodeURIComponent(host)}`;

const ws = new WebSocket(url);
let acc = '';
let rawMsgs = 0;
let errMsg = '';
const t0 = Date.now();
const timer = setTimeout(() => { console.log('超时退出'); try { ws.close(); } catch (e) { /* ignore */ } process.exit(3); }, 30000);

ws.on('open', () => {
  console.log('WebSocket 握手成功（真实讯飞，耗时 ' + (Date.now() - t0) + 'ms）');
  const frameBytes = 1280;
  let off = 0;
  let first = true;
  const pump = () => {
    if (off >= pcm.length) {
      ws.send(JSON.stringify({ data: { status: 2, format: 'audio/L16;rate=16000', encoding: 'raw', audio: '' } }));
      return;
    }
    const chunk = pcm.subarray(off, Math.min(off + frameBytes, pcm.length));
    off += chunk.length;
    const audioB64 = Buffer.from(chunk).toString('base64');
    let msg;
    if (first) {
      first = false;
      msg = {
        common: { app_id: appId },
        business: { language: lang, domain: 'iat', accent: lang === 'zh_cn' ? 'mandarin' : undefined, eos: 3000, ptt: 1, rlang: lang === 'zh_cn' ? 'zh-cn' : 'en-us', nunum: 1, vinfo: 1 },
        data: { status: 0, format: 'audio/L16;rate=16000', encoding: 'raw', audio: audioB64 },
      };
    } else {
      msg = { data: { status: 1, format: 'audio/L16;rate=16000', encoding: 'raw', audio: audioB64 } };
    }
    ws.send(JSON.stringify(msg));
    setTimeout(pump, 40);
  };
  pump();
});

ws.on('message', (buf) => {
  rawMsgs++;
  let m; try { m = JSON.parse(buf.toString('utf8')); } catch (e) { return; }
  if (m.code && m.code !== 0) {
    errMsg = describeError(m.code, m.message || '');
    console.log('讯飞错误:', m.code, m.message, '→', errMsg);
    return;
  }
  const piece = extractWsText(m.data);
  if (piece) { acc += piece; process.stdout.write('实时: ' + piece + ' | '); }
  if (m.data && m.data.status === 2) {
    clearTimeout(timer);
    console.log('\n最终识别结果：' + (acc || '(空)'));
    console.log('共收到 ' + rawMsgs + ' 条服务端消息，识字数 ' + acc.length);
    ws.close();
    setTimeout(() => process.exit(acc ? 0 : 1), 200);
  }
});
ws.on('error', (e) => { clearTimeout(timer); console.log('WS 错误:', e.message); process.exit(4); });
ws.on('close', () => { clearTimeout(timer); setTimeout(() => process.exit(acc ? 0 : 1), 100); });
