// 打包一致性校验：manifest / HTML 引用 ↔ extension/ 实际文件 ↔ ext-pack.ps1 白名单
// 目的：防止「新增运行文件但忘记加进打包白名单」「磁盘孤儿文件没进包」这类只在商店包里才暴露的问题。
// 用法：node verify-pack.mjs
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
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

// ---- 3b. ext-pack.ps1 根目录许可文件清单（与 manifest.json 并列打进 zip 根目录） ----
const licBlock = packPs1.match(/\$rootLicenseFiles\s*=\s*@\(([\s\S]*?)\)/m);
if (!licBlock) bad('ext-pack.ps1 里找不到 $rootLicenseFiles 许可文件清单');
const rootLicenseFiles = new Set();
const licQuoteRe = /'[^']*'|"[^"]*"/g;
let licM;
while ((licM = licQuoteRe.exec(licBlock ? licBlock[1] : '')) !== null) {
  rootLicenseFiles.add(licM[0].slice(1, -1).replace(/\\/g, '/').trim());
}
for (const rel of rootLicenseFiles) {
  if (!fs.existsSync(path.join(root, rel))) bad(`根目录许可文件不存在：${rel}`);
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
// 2.1.0：新增 alarms（每日更新检查）、offscreen（麦克风采集）；host_permissions 新增 api.github.com（更新检查）。
const EXPECTED_PERMISSIONS = ['alarms', 'offscreen', 'storage'];
const EXPECTED_HOSTS = ['https://api.github.com/*', 'https://chat.deepseek.com/*', 'https://iat-api.xfyun.cn/*'];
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

// ---- 7. 许可证一致性（分层许可：代码 Apache-2.0 / 文档与预览素材 CC BY 4.0） ----
// 说明：旧许可关键词用拼接方式构造，避免校验脚本自身在仓库文本里留下旧字样。
const licensePath = path.join(root, 'LICENSE');
const licenseDocsPath = path.join(root, 'LICENSE-DOCS.md');
const noticePath = path.join(root, 'NOTICE.md');
const readmePath = path.join(root, 'README.md');

const lic = fs.existsSync(licensePath) ? fs.readFileSync(licensePath, 'utf8') : '';
const licDocs = fs.existsSync(licenseDocsPath) ? fs.readFileSync(licenseDocsPath, 'utf8') : '';
const notice = fs.existsSync(noticePath) ? fs.readFileSync(noticePath, 'utf8') : '';
const readme = fs.existsSync(readmePath) ? fs.readFileSync(readmePath, 'utf8') : '';

if (!lic) bad('缺少 LICENSE');
else {
  for (const marker of [
    'Apache License',
    'Version 2.0, January 2004',
    'TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION',
    'END OF TERMS AND CONDITIONS',
  ]) {
    if (!lic.includes(marker)) bad(`LICENSE 不是完整的 Apache License 2.0 文本（缺少「${marker}」）`);
  }
  if (/Creative Commons/.test(lic)) bad('LICENSE 混入了 Creative Commons 文本，根 LICENSE 应为纯 Apache-2.0 全文');
}
if (!licDocs) bad('缺少 LICENSE-DOCS.md（CC BY 4.0 范围声明）');
else {
  if (!/Creative Commons Attribution 4\.0 International|CC BY 4\.0/.test(licDocs)) bad('LICENSE-DOCS.md 未声明 CC BY 4.0');
  if (!/creativecommons\.org\/licenses\/by\/4\.0/.test(licDocs)) bad('LICENSE-DOCS.md 缺少 CC BY 4.0 官方链接');
  for (const s of ['extension/**', 'deepseek-voice.user.js', '测试/**', '预览/**', '发布资料/**', 'NOTICE.md']) {
    if (!licDocs.includes(s)) bad(`LICENSE-DOCS.md 范围清单不完整（缺少「${s}」）`);
  }
  if (/docs\/\*\*/.test(licDocs)) bad('LICENSE-DOCS.md 范围清单仍含已删除的 docs/** 目录');
  if (new RegExp('Non' + 'Commercial').test(licDocs)) bad('LICENSE-DOCS.md 不应包含非商业限制');
}
if (!notice) bad('缺少 NOTICE.md');
else {
  if (!/Apache/.test(notice) || !/CC BY 4\.0/.test(notice) || !/MIT/.test(notice)) bad('NOTICE.md 未同时写明 Apache-2.0 / CC BY 4.0 / 测试依赖 MIT');
  if (!/第三方|商标/.test(notice)) bad('NOTICE.md 缺少第三方商标声明');
  if (!/第三方|商标/.test(notice)) bad('NOTICE.md 缺少第三方商标声明');
  if (!/独立原创/.test(notice) || !/不含任何第三方/.test(notice)) bad('NOTICE.md 缺少「作者独立原创、不含任何第三方代码」的原创声明');
  if (!/Gideon Wang/.test(notice) || !/gideonwj/.test(notice)) bad('NOTICE.md 缺少作者署名 Gideon Wang (gideonwj)');
  // 原创声明定稿后不得再出现不确定的来源措辞（字符码/拼接构造避免脚本自命中）
  const UNCERTAIN = [
    { name: '不确定来源措辞A', re: new RegExp('待' + '溯源') },
    { name: '不确定来源措辞B', re: new RegExp('来源' + '存疑') },
    { name: '不确定来源措辞C', re: new RegExp('可能基于' + '第三方') },
    { name: '不确定来源措辞D', re: new RegExp('溯' + '源条款') },
  ];
  for (const { name, re } of UNCERTAIN) {
    if (re.test(notice)) bad(`NOTICE.md 含不确定来源措辞（${name}），应按作者确认的原创事实声明`);
    if (re.test(readme)) bad(`README.md 含不确定来源措辞（${name}），应按作者确认的原创事实声明`);
  }
}
if (!readme) bad('缺少 README.md');
else {
  if (!/Apache--2\.0|Apache-2\.0|Apache%202\.0/.test(readme)) bad('README 缺少代码 Apache-2.0 许可说明/徽章');
  if (!/CC%20BY%204\.0|CC BY 4\.0/.test(readme)) bad('README 缺少文档与预览素材 CC BY 4.0 许可说明/徽章');
  if (!readme.includes('LICENSE-DOCS.md')) bad('README 未链接 LICENSE-DOCS.md');
}

// 全仓纯文本扫描：旧许可口径必须零残留（历史 zip 二进制、node_modules、.git 不参与）
const FORBIDDEN = [
  { name: '旧许可简称', re: new RegExp('CC[\\s_-]*BY[\\s_-]*' + 'N' + 'C(?:[\\s_-]*SA)?(?:[\\s_-]*4\\.[0-9])?', 'i') },
  { name: '旧限制字样A', re: new RegExp('非商业' + '性使用') },
  { name: '旧限制字样B', re: new RegExp('禁止' + '商用') },
  { name: '旧限制字样C', re: new RegExp('书面' + '授权') },
  { name: '未知许可标签', re: new RegExp('NOASSERT' + 'ION') },
];
const SCAN_EXT = new Set(['.md', '.txt', '.js', '.mjs', '.ps1', '.html', '.css', '.json', '.yml', '.yaml']);
const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', '预览']);
const licenseHits = [];
(function scanLicenseTexts(dir, rel) {
  let ents;
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
  for (const ent of ents) {
    if (ent.name.startsWith('.')) continue;
    const abs = path.join(dir, ent.name);
    const relPath = rel ? `${rel}/${ent.name}` : ent.name;
    if (ent.isDirectory()) { if (!SKIP_DIRS.has(ent.name)) scanLicenseTexts(abs, relPath); continue; }
    const base = ent.name;
    const isLicFile = base === 'LICENSE' || base === 'LICENSE-DOCS';
    if (!isLicFile && !SCAN_EXT.has(path.extname(base).toLowerCase())) continue;
    let text = '';
    try { text = fs.readFileSync(abs, 'utf8'); } catch (e) { continue; }
    for (const { name, re } of FORBIDDEN) {
      if (re.test(text)) licenseHits.push(`${relPath}（${name}）`);
    }
  }
})(root, '');
if (licenseHits.length) bad('旧许可口径残留，请清理：' + licenseHits.join('；'));

// ---- 8. 归属与元数据（D-1：真实作者署名、中性文案、无本机绝对路径） ----
// 旧产品名与本机用户名均用字符码/拼接构造，避免校验脚本自身留下旧字样。
const LEGACY_PRODUCT = String.fromCharCode(0x8c46, 0x5305); // 旧文案中的产品名
const LEGACY_PRODUCT_RE = new RegExp(LEGACY_PRODUCT);
const LEGACY_NS_RE = new RegExp('local\\.' + 'dou' + 'bao', 'i');
const LOCAL_USER_PATH_RE = new RegExp('[A-Za-z]:[\\\\/]' + 'Users' + '[\\\\/]');
const userJsPath = path.join(root, 'deepseek-voice.user.js');
const userJsText = fs.existsSync(userJsPath) ? fs.readFileSync(userJsPath, 'utf8') : '';
if (!userJsText) bad('缺少 deepseek-voice.user.js（无法校验 @author / @namespace）');
else {
  const header = userJsText.slice(0, 1500);
  const mAuthor = header.match(/^\/\/\s*@author\s+(.+?)\s*$/m);
  const mNamespace = header.match(/^\/\/\s*@namespace\s+(.+?)\s*$/m);
  if (!mAuthor) bad('deepseek-voice.user.js 缺少 @author 元数据');
  else if (!/Gideon Wang/.test(mAuthor[1]) || !/gideonwj/.test(mAuthor[1])) bad('deepseek-voice.user.js 的 @author 应为真实作者 Gideon Wang (gideonwj)');
  if (!mNamespace) bad('deepseek-voice.user.js 缺少 @namespace 元数据');
  else if (LEGACY_NS_RE.test(mNamespace[1]) || !/^gideonwj\./.test(mNamespace[1])) bad('deepseek-voice.user.js 的 @namespace 应为自有命名空间（gideonwj.*），不得沿用旧命名');
  // 2.1.0 每日更新检查基线：油猴端必须允许 GM_xmlhttpRequest 并可跨域访问 api.github.com
  for (const directive of [
    { re: /^\/\/\s*@grant\s+GM_xmlhttpRequest\s*$/m, label: '@grant GM_xmlhttpRequest' },
    { re: /^\/\/\s*@connect\s+api\.github\.com\s*$/m, label: '@connect api.github.com' },
  ]) {
    if (!directive.re.test(header)) bad(`deepseek-voice.user.js 缺少 ${directive.label}（每日更新检查需要）`);
  }
}
const attributionHits = [];
(function scanAttributionTexts(dir, rel) {
  let ents;
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
  for (const ent of ents) {
    if (ent.name.startsWith('.')) continue;
    const abs = path.join(dir, ent.name);
    const relPath = rel ? `${rel}/${ent.name}` : ent.name;
    if (ent.isDirectory()) { if (!SKIP_DIRS.has(ent.name)) scanAttributionTexts(abs, relPath); continue; }
    const base = ent.name;
    const isLicFile = base === 'LICENSE' || base === 'LICENSE-DOCS';
    if (!isLicFile && !SCAN_EXT.has(path.extname(base).toLowerCase())) continue;
    let text = '';
    try { text = fs.readFileSync(abs, 'utf8'); } catch (e) { continue; }
    if (LEGACY_PRODUCT_RE.test(text)) attributionHits.push(`${relPath}（旧产品名文案）`);
    if (LOCAL_USER_PATH_RE.test(text)) attributionHits.push(`${relPath}（本机绝对路径）`);
  }
})(root, '');
if (attributionHits.length) bad('归属/元数据清理未完成：' + attributionHits.join('；'));

// ---- 9. 统一版本号门禁（扩展与油猴脚本必须同一个语义化版本；发版时只改这里 + 各版本引用） ----
// EXPECTED_VERSION 是本次发布版本的唯一锁定值：manifest / core.js / 油猴脚本 / options.html /
// ext-pack.ps1 / 发布文档 / dist 发行包与 SHA256 全部必须与它一致，任何一处漏改即失败。
const EXPECTED_VERSION = '2.1.0';
const VERSION_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
let versionChecks = 0;
function checkVersion(label, actual, expected) {
  versionChecks++;
  if (actual !== expected) bad(`版本号不一致：${label} = ${JSON.stringify(actual)}，期望 ${JSON.stringify(expected)}`);
}
if (!VERSION_RE.test(EXPECTED_VERSION)) bad(`verify-pack.mjs 的 EXPECTED_VERSION 不是合法语义化版本：${EXPECTED_VERSION}`);

// 9.1 manifest.json
checkVersion('extension/manifest.json version', manifest.version, EXPECTED_VERSION);

// 9.2 扩展共享核心 shared/core.js：const VERSION = 'x.y.z';
const corePath = path.join(extDir, 'shared', 'core.js');
const coreText = fs.existsSync(corePath) ? fs.readFileSync(corePath, 'utf8') : '';
if (!coreText) bad('缺少 extension/shared/core.js（无法校验 VERSION）');
else {
  const m = coreText.match(/^\s*(?:const|let|var)\s+VERSION\s*=\s*['"]([^'"]+)['"]\s*;/m);
  checkVersion('extension/shared/core.js VERSION', m ? m[1] : '(未找到 const VERSION)', EXPECTED_VERSION);
}

// 9.3 油猴脚本 deepseek-voice.user.js：@version 与 const VERSION 双处
const usHeader = userJsText.slice(0, 1500);
const mUsVer = usHeader.match(/^\/\/\s*@version\s+(\S+)\s*$/m);
checkVersion('deepseek-voice.user.js @version', mUsVer ? mUsVer[1] : '(未找到 @version)', EXPECTED_VERSION);
const mUsConst = userJsText.match(/^\s*(?:const|let|var)\s+VERSION\s*=\s*['"]([^'"]+)['"]\s*;/m);
checkVersion('deepseek-voice.user.js const VERSION', mUsConst ? mUsConst[1] : '(未找到 const VERSION)', EXPECTED_VERSION);

// 9.4 设置页 options.html 底部版本号展示
const optionsHtmlPath = path.join(extDir, 'options.html');
const optionsHtml = fs.existsSync(optionsHtmlPath) ? fs.readFileSync(optionsHtmlPath, 'utf8') : '';
if (!optionsHtml) bad('缺少 extension/options.html（无法校验版本号展示）');
else {
  const m = optionsHtml.match(/<small\s+id=["']version["'][^>]*>\s*([^<]+?)\s*<\/small>/);
  checkVersion('extension/options.html #version 展示文本', m ? m[1] : '(未找到 id="version")', 'v' + EXPECTED_VERSION);
}

// 9.5 打包脚本 ext-pack.ps1：$version = 'x.y.z';
const mPackVer = packPs1.match(/^\s*\$version\s*=\s*['"]([^'"]+)['"]\s*$/m);
checkVersion('测试/ext-pack.ps1 $version', mPackVer ? mPackVer[1] : '(未找到 $version)', EXPECTED_VERSION);

// 9.6 测试脚本必须动态读取 manifest.version，不得再硬编码具体版本号（避免下次发版漏改）
for (const rel of ['ext-unit-test.mjs', 'ext-e2e-test.mjs', 'ext-screenshot.mjs']) {
  const p = path.join(here, rel);
  const t = fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
  versionChecks++;
  if (!/manifest\.json/.test(t)) bad(`测试/${rel} 未从 extension/manifest.json 动态读取版本号`);
  const hard = t.match(new RegExp('[\'"`]v?' + EXPECTED_VERSION.replace(/\./g, '\\.') + '[\'"`]'));
  if (hard) bad(`测试/${rel} 仍硬编码当前版本号 ${hard[0]}，应动态读取 manifest.version`);
}
// 旧版本号（2.0.0 / 1.1.0）不得再出现在上述测试脚本的断言字面量里（脚本注释里的历史说明不算）
for (const rel of ['ext-unit-test.mjs', 'ext-e2e-test.mjs', 'ext-screenshot.mjs']) {
  const p = path.join(here, rel);
  if (!fs.existsSync(p)) continue;
  for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
    const code = line.replace(/^\s*\/\/.*$/, '');
    const hit = code.match(/['"`]v?(1\.1\.0|2\.0\.0)['"`]/);
    if (hit) bad(`测试/${rel} 残留旧版本号硬编码：${hit[0]}（行：${line.trim().slice(0, 80)}）`);
  }
}

// 9.7 面向用户的文档必须写明当前统一版本号（标题/正文的 v2.1.0 或 2.1.0）
const VERSION_DOCS = [
  { rel: 'README.md', must: `v${EXPECTED_VERSION}` },
  { rel: 'PRIVACY.md', must: `v${EXPECTED_VERSION}` },
  { rel: 'NOTICE.md', must: `v${EXPECTED_VERSION}` },
  { rel: '使用说明-油猴版.md', must: `v${EXPECTED_VERSION}` },
  { rel: 'CHANGELOG.md', must: `[${EXPECTED_VERSION}]` },
  { rel: '发布资料/扩展版使用说明.md', must: `v${EXPECTED_VERSION}` },
  { rel: '发布资料/Edge加载项上架资料.md', must: `v${EXPECTED_VERSION}` },
];
for (const { rel, must } of VERSION_DOCS) {
  const p = path.join(root, rel);
  versionChecks++;
  if (!fs.existsSync(p)) { bad(`缺少版本说明文档：${rel}`); continue; }
  const t = fs.readFileSync(p, 'utf8');
  if (!t.includes(must)) bad(`${rel} 未写明当前统一版本（缺少「${must}」）`);
}

// 9.8 dist 发行包：deepseek-voice-input-v<version>.zip 存在、内容 = 白名单、内部 manifest.version 一致、SHA256.txt 一致
const distDir = path.join(root, 'dist');
const zipName = `deepseek-voice-input-v${EXPECTED_VERSION}.zip`;
const zipPath = path.join(distDir, zipName);
let distOk = false;
function readZipEntries(buf) {
  // 从 EOCD 定位中央目录，再按中央目录读取每个条目的内容（纯 node，无第三方依赖）
  const EOCD_SIG = 0x06054b50;
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (buf.readUInt32LE(i) === EOCD_SIG) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('找不到 zip 中央目录结尾记录（EOCD）');
  const total = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  const out = new Map();
  for (let n = 0; n < total; n++) {
    if (buf.readUInt32LE(off) !== 0x02014b50) throw new Error('zip 中央目录条目签名异常');
    const method = buf.readUInt16LE(off + 10);
    const compSize = buf.readUInt32LE(off + 20);
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const commentLen = buf.readUInt16LE(off + 32);
    const localOff = buf.readUInt32LE(off + 42);
    const name = buf.subarray(off + 46, off + 46 + nameLen).toString('utf8');
    off += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue;
    if (buf.readUInt32LE(localOff) !== 0x04034b50) throw new Error(`zip 本地头签名异常：${name}`);
    const lNameLen = buf.readUInt16LE(localOff + 26);
    const lExtraLen = buf.readUInt16LE(localOff + 28);
    const dataStart = localOff + 30 + lNameLen + lExtraLen;
    const raw = buf.subarray(dataStart, dataStart + compSize);
    let data;
    if (method === 0) data = raw;
    else if (method === 8) data = zlib.inflateRawSync(raw);
    else throw new Error(`不支持的 zip 压缩方式 ${method}：${name}`);
    out.set(name, data);
  }
  return out;
}
try {
  versionChecks++;
  if (!fs.existsSync(zipPath)) {
    bad(`发行包不存在：dist/${zipName}（请先运行 pwsh -File 测试/ext-pack.ps1）`);
  } else {
    const zipBuf = fs.readFileSync(zipPath);
    const entries = readZipEntries(zipBuf);
    const expectedEntries = new Set([...whitelist, 'manifest.json', ...rootLicenseFiles]);
    for (const e of expectedEntries) if (!entries.has(e)) bad(`发行包缺少白名单/许可文件：${e}`);
    for (const e of entries.keys()) if (!expectedEntries.has(e)) bad(`发行包包含非白名单文件：${e}`);
    const zipManifest = JSON.parse(entries.get('manifest.json').toString('utf8'));
    if (zipManifest.version !== EXPECTED_VERSION) bad(`发行包内 manifest.json 版本为 ${zipManifest.version}，期望 ${EXPECTED_VERSION}`);
    const zipCore = entries.get('shared/core.js');
    const zipCoreText = zipCore ? zipCore.toString('utf8') : '';
    const mZipCore = zipCoreText.match(/^\s*(?:const|let|var)\s+VERSION\s*=\s*['"]([^'"]+)['"]\s*;/m);
    if (!mZipCore || mZipCore[1] !== EXPECTED_VERSION) bad(`发行包内 shared/core.js 版本为 ${mZipCore ? mZipCore[1] : '(缺失)'}，期望 ${EXPECTED_VERSION}`);
    // 与磁盘源文件比对（防止改了源码没重打包）：二进制文件逐字节比对；
    // 文本文件允许 CRLF/LF 行尾差异（Windows 打包、Linux CI 检出时行尾可能不同）
    const isTextEntry = (rel) => /[.](?:js|mjs|html|css|json|md|txt)$/i.test(rel) || /^(?:LICENSE|NOTICE)(?:[.]md)?$/.test(rel);
    const sameContent = (rel, diskBuf, packedBuf) => {
      if (diskBuf.equals(packedBuf)) return true;
      if (!isTextEntry(rel)) return false;
      const norm = (b) => b.toString('utf8').replace(/\r\n/g, '\n');
      return norm(diskBuf) === norm(packedBuf);
    };
    for (const rel of whitelist) {
      const disk = path.join(extDir, rel);
      const packed = entries.get(rel);
      if (fs.existsSync(disk) && packed && !sameContent(rel, fs.readFileSync(disk), Buffer.from(packed))) {
        bad(`发行包内文件与源码不一致（改后未重打包）：${rel}`);
      }
    }
    // 根目录许可文件：与仓库根文件比对（文本行尾归一化），并核对许可类型 / 作者署名标记
    for (const rel of rootLicenseFiles) {
      const disk = path.join(root, rel);
      const packed = entries.get(rel);
      if (fs.existsSync(disk) && packed && !sameContent(rel, fs.readFileSync(disk), Buffer.from(packed))) {
        bad(`发行包内许可文件与源码不一致（改后未重打包）：${rel}`);
      }
    }
    const zipLicenseText = entries.get('LICENSE') ? entries.get('LICENSE').toString('utf8') : '';
    if (zipLicenseText && !/Apache License/.test(zipLicenseText)) bad('发行包内 LICENSE 不是 Apache-2.0 全文');
    const zipLicenseDocsText = entries.get('LICENSE-DOCS.md') ? entries.get('LICENSE-DOCS.md').toString('utf8') : '';
    if (zipLicenseDocsText && !/CC BY 4\.0|Creative Commons Attribution 4\.0/.test(zipLicenseDocsText)) bad('发行包内 LICENSE-DOCS.md 缺少 CC BY 4.0 声明');
    const zipNoticeText = entries.get('NOTICE.md') ? entries.get('NOTICE.md').toString('utf8') : '';
    if (zipNoticeText && (!/Gideon Wang/.test(zipNoticeText) || !/gideonwj/.test(zipNoticeText))) bad('发行包内 NOTICE.md 缺少作者署名 Gideon Wang (gideonwj)');
    // SHA256.txt：格式「<64位小写hex>  <zip 文件名>」，且与实际 zip 字节的 SHA256 一致
    const shaPath = path.join(distDir, 'SHA256.txt');
    const actualHash = crypto.createHash('sha256').update(zipBuf).digest('hex');
    if (!fs.existsSync(shaPath)) bad('缺少 dist/SHA256.txt');
    else {
      const shaText = fs.readFileSync(shaPath, 'utf8').trim();
      const mSha = shaText.match(/^([0-9a-f]{64})\s+\*?(\S+)$/);
      if (!mSha) bad(`dist/SHA256.txt 格式异常：${JSON.stringify(shaText.slice(0, 120))}`);
      else {
        if (mSha[2] !== zipName) bad(`dist/SHA256.txt 指向 ${mSha[2]}，期望 ${zipName}`);
        if (mSha[1] !== actualHash) bad(`dist/SHA256.txt 哈希与实际 zip 不一致（记录 ${mSha[1]}，实际 ${actualHash}）`);
      }
    }
    if (!problems.some((p) => p.includes('发行包') || p.includes('SHA256'))) distOk = true;
  }
} catch (e) {
  bad(`发行包校验异常：${e.message}`);
}

// ---- 输出 ----
const perms = sortedArr(manifest.permissions);
const hosts = sortedArr(manifest.host_permissions);
console.log('引用文件数：' + referenced.size + '，白名单数：' + whitelist.size);
console.log('content_scripts 顺序：' + jsList.join(' → '));
console.log('权限：' + JSON.stringify(perms) + '  host：' + JSON.stringify(hosts));
console.log('许可证：代码 Apache-2.0（LICENSE）｜文档与预览素材 CC BY 4.0（LICENSE-DOCS.md）｜旧口径残留 ' + licenseHits.length + ' 处');
console.log('归属与元数据（D-1）：@author=Gideon Wang (gideonwj)｜@namespace 自有命名｜旧文案与本机路径残留 ' + attributionHits.length + ' 处');
console.log(`统一版本号：v${EXPECTED_VERSION}（manifest / core.js / user.js @version+VERSION / options.html / ext-pack.ps1 / ${VERSION_DOCS.length} 份文档 ${versionChecks} 项检查${distOk ? ' ｜ 发行包 ' + zipName + ' 与 SHA256.txt 一致' : ''}）`);
if (fail) {
  console.error('\n打包一致性校验未通过：');
  for (const p of problems) console.error('  ✗ ' + p);
  process.exit(1);
}
console.log('\n打包一致性校验通过：manifest / HTML / 打包白名单 / 加载顺序 / 权限基线 / 许可证一致性 / 归属与元数据 / 统一版本号与发行包 全部一致。');
