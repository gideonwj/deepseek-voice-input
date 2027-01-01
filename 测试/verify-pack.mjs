// 打包一致性校验：manifest / HTML 引用 ↔ extension/ 实际文件 ↔ ext-pack.ps1 白名单
// 目的：防止「新增运行文件但忘记加进打包白名单」「磁盘孤儿文件没进包」这类只在商店包里才暴露的问题。
// 用法：node verify-pack.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const extDir = path.join(root, 'extension');
const manifestPath = path.join(extDir, 'manifest.json');

let fail = 0;
const problems = [];
function bad(msg) { problems.push(msg); fail++; }

// ---- 0. 读取 manifest（缺失 / JSON 损坏：中文可读错误，退出码 1，不抛原始堆栈） ----
let manifest;
try {
  if (!fs.existsSync(manifestPath)) throw new Error('文件不存在');
  manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
} catch (e) {
  console.error(`读取 manifest 失败：${manifestPath}（${e.message}）`);
  process.exit(1);
}

// ---- 1. 收集 manifest 引用的文件 ----
const referenced = new Set();
function addRef(v) {
  if (typeof v === 'string' && v.trim()) referenced.add(v.trim().replace(/\\/g, '/'));
}
const csList = manifest.content_scripts || [];
for (const cs of csList) {
  for (const f of cs.js || []) addRef(f);
  for (const f of cs.css || []) addRef(f);
}
if (manifest.background && manifest.background.service_worker) addRef(manifest.background.service_worker);
if (manifest.options_ui && manifest.options_ui.page) addRef(manifest.options_ui.page);
if (manifest.options_page) addRef(manifest.options_page);
for (const f of Object.values(manifest.icons || {})) addRef(f);
if (manifest.action && manifest.action.default_popup) addRef(manifest.action.default_popup);
if (manifest.action && manifest.action.default_icon) {
  if (typeof manifest.action.default_icon === 'string') addRef(manifest.action.default_icon);
  else for (const f of Object.values(manifest.action.default_icon || {})) addRef(f);
}
for (const w of manifest.web_accessible_resources || []) {
  if (typeof w === 'string') addRef(w);
  else for (const f of (w && w.resources) || []) addRef(f);
}
for (const f of (manifest.sandbox && manifest.sandbox.pages) || []) addRef(f);
for (const r of (manifest.declarative_net_request && manifest.declarative_net_request.rule_resources) || []) {
  if (r && r.path) addRef(r.path);
}
for (const f of Object.values(manifest.chrome_url_overrides || {})) addRef(f);
if (manifest.side_panel && manifest.side_panel.default_path) addRef(manifest.side_panel.default_path);
if (manifest.devtools_page) addRef(manifest.devtools_page);

// ---- 2. HTML 内部引用的脚本 / 样式 ----
const REMOTE_RE = /^(https?:)?\/\//i;
function isRemote(url) {
  return REMOTE_RE.test(url) || url.startsWith('data:');
}
function scanHtml(rel) {
  const abs = path.join(extDir, rel);
  if (!fs.existsSync(abs)) { bad(`HTML 不存在：${rel}`); return; }
  const html = fs.readFileSync(abs, 'utf8');
  const dir = path.dirname(rel).replace(/\\/g, '/');
  for (const m of html.matchAll(/<script[^>]+src=["']([^"']+)["']/g)) {
    const src = m[1];
    if (isRemote(src)) { bad(`HTML 引用了远程资源：${rel} -> ${src}`); continue; }
    referenced.add(path.posix.join(dir, src));
  }
  for (const m of html.matchAll(/<link[^>]+href=["']([^"']+)["']/g)) {
    const href = m[1];
    if (isRemote(href)) { bad(`HTML 引用了远程资源：${rel} -> ${href}`); continue; }
    referenced.add(path.posix.join(dir, href));
  }
}

// 待扫描页面：manifest 推导 + 既有兜底，去重；manifest 引用但缺失的页面单独报错
const htmlPages = new Set(['offscreen.html', 'options.html']);
if (manifest.options_ui && manifest.options_ui.page) htmlPages.add(manifest.options_ui.page);
if (manifest.options_page) htmlPages.add(manifest.options_page);
if (manifest.action && manifest.action.default_popup) htmlPages.add(manifest.action.default_popup);
for (const f of (manifest.sandbox && manifest.sandbox.pages) || []) htmlPages.add(f);
for (const page of htmlPages) scanHtml(page);

// ---- 3. ext-pack.ps1 白名单 ----
const packPs1 = fs.readFileSync(path.join(here, 'ext-pack.ps1'), 'utf8');
const block = packPs1.match(/\$runtimeFiles\s*=\s*@\(([\s\S]*?)^[ \t]*\)/m);
if (!block) bad('ext-pack.ps1 里找不到 $runtimeFiles 白名单');

// 去掉引号外的行内 # 注释（引号内的 # 保留）
function stripInlineComment(line) {
  let inSingle = false, inDouble = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle) inDouble = !inDouble;
    else if (ch === '#' && !inSingle && !inDouble) return line.slice(0, i);
  }
  return line;
}

const whitelist = new Set();
for (const raw of (block ? block[1] : '').split(/\r?\n/)) {
  let line = stripInlineComment(raw).trim();
  if (!line) continue;
  line = line.replace(/,$/, '').trim();
  if ((line.startsWith("'") && line.endsWith("'")) || (line.startsWith('"') && line.endsWith('"'))) {
    line = line.slice(1, -1);
  }
  line = line.replace(/\\/g, '/').trim();
  if (line) whitelist.add(line);
}

// ---- 4. 三方一致性 ----
for (const rel of referenced) {
  if (!fs.existsSync(path.join(extDir, rel))) { bad(`manifest/HTML 引用了不存在的文件：${rel}`); continue; }
  if (!whitelist.has(rel)) bad(`漏打包：${rel} 被引用但不在 ext-pack.ps1 白名单里`);
}
for (const rel of whitelist) {
  if (!fs.existsSync(path.join(extDir, rel))) bad(`白名单里的文件不存在：${rel}`);
}

// 磁盘孤儿文件：既未被引用、也不在白名单里的运行文件（隐藏/备份文件不参与判定）
const EXT_WHITELIST = new Set(['.js', '.html', '.css', '.png', '.svg', '.json']);
function walkDir(dir, relPrefix) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name.startsWith('.')) continue;
    const rel = relPrefix ? `${relPrefix}/${ent.name}` : ent.name;
    const abs = path.join(dir, ent.name);
    if (ent.isDirectory()) { walkDir(abs, rel); continue; }
    if (!EXT_WHITELIST.has(path.extname(ent.name).toLowerCase())) continue;
    if (rel === 'manifest.json') continue;
    if (!referenced.has(rel) && !whitelist.has(rel)) {
      bad(`磁盘孤儿文件：${rel} 既未被 manifest/HTML 引用，也不在 ext-pack.ps1 白名单里`);
    }
  }
}
if (fs.existsSync(extDir)) walkDir(extDir, '');

// ---- 5. 共享模块（单一事实源 / 适配层）的加载顺序 ----
const cs0 = csList[0];
const jsList = (cs0 && cs0.js) || [];
const iCore = jsList.indexOf('shared/core.js');
const iSel = jsList.indexOf('shared/selectors.js');
const iLay = jsList.indexOf('shared/layout.js');
const iContent = jsList.indexOf('content/content.js');
if (iSel < 0) bad('content_scripts 里缺少 shared/selectors.js');
if (iLay < 0) bad('content_scripts 里缺少 shared/layout.js');
if (iSel >= 0 && iLay >= 0) {
  if (iCore < 0 || iCore > iSel) bad('加载顺序错误：shared/core.js 必须在 shared/selectors.js 之前');
  if (iLay < iSel) bad('加载顺序错误：shared/layout.js 必须在 shared/selectors.js 之后');
  if (iContent < 0 || iContent < iLay) bad('加载顺序错误：shared/layout.js 必须在 content/content.js 之前');
}
if (csList.length !== 1) bad('content_scripts 条目数变化，请复核注入范围');

// ---- 6. 权限最小化基线（新增权限必须显式改这里并说明理由） ----
const EXPECTED_PERMISSIONS = ['storage', 'offscreen'];
const EXPECTED_HOSTS = ['https://chat.deepseek.com/*', 'https://iat-api.xfyun.cn/*'];
const EXPECTED_MATCHES = ['https://chat.deepseek.com/*'];
function sortedArr(v) { return (Array.isArray(v) ? v : []).slice().sort(); }
function expectEqual(label, actual, expected) {
  if (JSON.stringify(actual) !== JSON.stringify(expected.slice().sort())) {
    bad(`${label}变化：${JSON.stringify(actual)}（基线 ${JSON.stringify(expected)}）`);
  }
}
expectEqual('权限集合', sortedArr(manifest.permissions), EXPECTED_PERMISSIONS);
expectEqual('host_permissions', sortedArr(manifest.host_permissions), EXPECTED_HOSTS);
expectEqual('optional_permissions', sortedArr(manifest.optional_permissions), []);
expectEqual('optional_host_permissions', sortedArr(manifest.optional_host_permissions), []);
for (const cs of csList) expectEqual('content_scripts matches', sortedArr(cs.matches), EXPECTED_MATCHES);

// ---- 输出 ----
const perms = sortedArr(manifest.permissions);
const hosts = sortedArr(manifest.host_permissions);
console.log('引用文件数：' + referenced.size + '，白名单数：' + whitelist.size);
console.log('content_scripts 顺序：' + jsList.join(' → '));
console.log('权限：' + JSON.stringify(perms) + '  host：' + JSON.stringify(hosts));
if (fail) {
  console.error('\n打包一致性校验未通过：');
  for (const p of problems) console.error('  ✗ ' + p);
  process.exit(1);
}
console.log('\n打包一致性校验通过：manifest / HTML / 打包白名单 / 加载顺序 / 权限基线 全部一致。');
