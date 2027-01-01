// 真实网络探测：用假密钥向 iat-api.xfyun.cn 发起 WebSocket 握手，确认
// 1) 域名/端口可达，2) 我们生成的 RFC1123 日期与鉴权 URL 能被服务端解析（返回 401 JSON 而不是 404/连接失败）
// 用原始 TLS 发送 HTTP Upgrade 请求，以便直接看到 HTTP 状态行和响应体（浏览器/Node WebSocket 拿不到握手响应体）
import tls from 'node:tls';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const us = require(path.join(here, '..', 'deepseek-voice.user.js'));

const urlStr = await us.buildAuthUrl({
  apiKey: 'dummykey1234567890abcdefghijklmn',   // 故意用假密钥
  apiSecret: 'dummysecret1234567890abcdefghij', // 故意用假密钥
});
const u = new URL(urlStr);
console.log('握手 URL：', u.origin + u.pathname + '?authorization=…&date=' + u.searchParams.get('date') + '&host=' + u.searchParams.get('host'));

const key = crypto.randomBytes(16).toString('base64');
const req = [
  `GET ${u.pathname}${u.search} HTTP/1.1`,
  `Host: ${u.host}`,
  'Upgrade: websocket',
  'Connection: Upgrade',
  `Sec-WebSocket-Key: ${key}`,
  'Sec-WebSocket-Version: 13',
  '',
  '',
].join('\r\n');

const result = await new Promise((resolve) => {
  const sock = tls.connect({ host: u.hostname, port: 443, servername: u.hostname, timeout: 12000 }, () => {
    sock.write(req);
  });
  let buf = Buffer.alloc(0);
  sock.on('data', (d) => {
    buf = Buffer.concat([buf, d]);
    if (buf.includes('\r\n\r\n')) {
      sock.destroy();
      resolve(buf.toString('utf8'));
    }
  });
  sock.on('timeout', () => { sock.destroy(); resolve('TIMEOUT'); });
  sock.on('error', (e) => resolve('ERROR: ' + e.message));
});
console.log('---- 服务端响应（前 400 字节）----');
console.log(result.slice(0, 400));
if (/^HTTP\/1\.1 401/.test(result) && /HMAC/.test(result)) {
  console.log('\n结论：域名可达，服务端成功解析了我们的日期与鉴权参数，并按预期因假密钥返回 401 HMAC 校验失败。');
} else if (/^HTTP\/1\.1 101/.test(result)) {
  console.log('\n意外：假密钥居然握手成功？');
} else {
  console.log('\n结论：响应与预期不同，请人工查看上面内容。');
}
