import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const main = path.join(here, '..', 'deepseek-voice.user.js');
const tail = path.join(here, 'ui-tail.js');
const src = fs.readFileSync(main, 'utf8');
const marker = '  /* =====================================================================\n   * 界面（Shadow DOM 隔离样式，不受 DeepSeek 页面 CSS 影响）';
const idx = src.indexOf(marker);
if (idx < 0) { console.error('marker not found'); process.exit(1); }
let head = src.slice(0, idx);
head = head.replace("// @version      1.0.1", "// @version      2.0.0");
head = head.replace("const VERSION = '1.0.1';", "const VERSION = '2.0.0';");
if (!head.includes("const VERSION = '2.0.0'")) { console.error('version bump failed'); process.exit(1); }
const out = head + fs.readFileSync(tail, 'utf8');
fs.writeFileSync(main, out, 'utf8');
console.log('spliced, total bytes', out.length, 'lines', out.split('\n').length);
