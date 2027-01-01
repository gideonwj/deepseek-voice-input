// 生成扩展图标 16/32/48/128 PNG：蓝紫渐变底 + 白色麦克风，无第三方依赖（node:zlib）。
// 用法：node ext-gen-icons.mjs
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(here, '..', 'extension', 'icons');
fs.mkdirSync(outDir, { recursive: true });

// ---- CRC32 ----
const crcTable = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function encodePng(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, y * stride + stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 6;  // RGBA
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function lerp(a, b, t) { return Math.round(a + (b - a) * t); }
const C1 = [0x4d, 0x6b, 0xfe]; // 蓝
const C2 = [0x81, 0x8c, 0xf8]; // 紫

function makeIcon(size) {
  const buf = Buffer.alloc(size * size * 4);
  const s = size;
  const white = [255, 255, 255];

  // 几何参数（相对尺寸）
  const bodyW = s * 0.30;
  const bodyH = s * 0.44;
  const bodyTop = s * 0.16;
  const bodyCX = s / 2;
  const bodyLeft = bodyCX - bodyW / 2;
  const bodyR = bodyW / 2;
  const arcRX = s * 0.235;
  const arcRY = s * 0.255;
  const arcCY = bodyTop + bodyH * 0.55;
  const band = Math.max(1, s * 0.055);
  const standW = Math.max(1, s * 0.075);
  const standTop = bodyTop + bodyH - s * 0.02;
  const standBottom = s * 0.76;
  const baseW = s * 0.26;
  const baseH = Math.max(1, s * 0.08);
  const baseTop = s * 0.76;

  const inRoundedRect = (x, y, left, top, w, h, r) => {
    if (x < left || x > left + w || y < top || y > top + h) return false;
    const cx = Math.min(Math.max(x, left + r), left + w - r);
    const cy = Math.min(Math.max(y, top + r), top + h - r);
    const dx = x - cx, dy = y - cy;
    return dx * dx + dy * dy <= r * r;
  };

  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const i = (y * s + x) * 4;
      // 对角渐变背景
      const t = (x + y) / (2 * s);
      buf[i] = lerp(C1[0], C2[0], t);
      buf[i + 1] = lerp(C1[1], C2[1], t);
      buf[i + 2] = lerp(C1[2], C2[2], t);
      buf[i + 3] = 255;

      let onGlyph = false;

      // 麦克风主体（圆角矩形）
      if (inRoundedRect(x, y, bodyLeft, bodyTop, bodyW, bodyH, bodyR)) onGlyph = true;

      // 外侧半圆环（下半椭圆描边）
      const ex = (x - bodyCX) / arcRX;
      const ey = (y - arcCY) / arcRY;
      const d = Math.sqrt(ex * ex + ey * ey);
      if (y >= arcCY - s * 0.05 && d >= 1 - band / arcRX && d <= 1 + band / arcRX) onGlyph = true;

      // 支架
      if (Math.abs(x - bodyCX) <= standW / 2 && y >= standTop && y <= standBottom) onGlyph = true;
      // 底座（圆角横条）
      if (inRoundedRect(x, y, bodyCX - baseW / 2, baseTop, baseW, baseH, baseH / 2)) onGlyph = true;

      if (onGlyph) {
        buf[i] = white[0]; buf[i + 1] = white[1]; buf[i + 2] = white[2]; buf[i + 3] = 255;
      }
    }
  }
  return encodePng(s, s, buf);
}

for (const size of [16, 32, 48, 128]) {
  const png = makeIcon(size);
  const file = path.join(outDir, `${size}.png`);
  fs.writeFileSync(file, png);
  console.log(`写入 ${file} (${png.length} 字节)`);
}
