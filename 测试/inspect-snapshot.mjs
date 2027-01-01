// 分析从真实 Edge 里 Ctrl+S 保存的 DeepSeek 页面快照（当前已登录首页）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const file = path.join(here, 'deepseek-live-snapshot.html');
const s = fs.readFileSync(file, 'utf8');

const count = (re) => (s.match(re) || []).length;
console.log('文件长度:', s.length);
console.log('textarea 标签数:', count(/<textarea/g));
console.log('contenteditable 出现次数:', count(/contenteditable/g));
console.log('input 标签数:', count(/<input/g));
console.log('含“给 DeepSeek 发送消息”:', s.includes('给 DeepSeek 发送消息'));

let i = s.indexOf('<textarea');
if (i >= 0) {
  console.log('\n--- textarea 片段 ---');
  console.log(s.slice(Math.max(0, i - 150), i + 900));
}

const j = s.indexOf('给 DeepSeek 发送消息');
if (j >= 0 && (i < 0 || Math.abs(j - i) > 900)) {
  console.log('\n--- placeholder 文本出现处 ---');
  console.log(s.slice(Math.max(0, j - 400), j + 400));
}

let k = s.indexOf('contenteditable');
if (k >= 0) {
  console.log('\n--- contenteditable 片段 ---');
  console.log(s.slice(Math.max(0, k - 250), k + 450));
}

const scripts = [...s.matchAll(/<script[^>]*src="([^"]+)"/g)].map((m) => m[1]);
console.log('\n外链脚本数:', scripts.length, scripts.slice(0, 8));

// 页面根节点与 #root 结构
const rootIdx = s.indexOf('id="root"');
if (rootIdx >= 0) {
  console.log('\n--- #root 起始片段 ---');
  console.log(s.slice(rootIdx - 100, rootIdx + 500));
}
