// 跨平台浏览器工具：供 e2e / 截图 / 响应式脚本共用。
// 统一处理：浏览器可执行文件查找（DSV_BROWSER 优先）、进程结束（Win taskkill / POSIX 进程组）、
// Linux 无头启动参数与 spawn 选项。所有脚本不再各自硬编码 Edge 路径或 taskkill 分支。
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';

/**
 * 查找可用浏览器可执行文件路径。
 * 优先使用环境变量 DSV_BROWSER（不存在则报错提示并返回 null）；
 * Windows 依次查 Edge / Chrome 默认安装路径；macOS 依次查 Chrome / Chromium / Edge；
 * Linux 先 which 常见发行版包名，再补 Chrome for Testing 常见缓存 / 安装路径。
 * 找不到返回 null，由调用方打印错误并 exit 2。
 * @returns {string|null}
 */
export function findBrowserPath() {
  const envPath = process.env.DSV_BROWSER;
  if (envPath) {
    if (fs.existsSync(envPath)) return envPath;
    console.error(`DSV_BROWSER=${envPath} 不存在，请检查环境变量指向的浏览器可执行文件`);
    return null;
  }

  const candidates = [];
  if (process.platform === 'win32') {
    candidates.push(
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    );
  } else if (process.platform === 'darwin') {
    candidates.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    );
  } else {
    // Linux：发行版包名（which 解析 PATH）
    for (const name of ['chromium', 'chromium-browser', 'google-chrome', 'google-chrome-stable', 'chrome']) {
      try {
        const probe = spawnSync('which', [name], { stdio: ['ignore', 'pipe', 'ignore'] });
        if (probe.status === 0) {
          const p = probe.stdout.toString().trim();
          if (p) candidates.push(p);
        }
      } catch (e) { /* which 不可用时跳过 */ }
    }
    // Chrome for Testing：puppeteer 缓存目录下各版本
    const cacheRoot = path.join(os.homedir(), '.cache', 'puppeteer', 'chrome');
    if (fs.existsSync(cacheRoot)) {
      try {
        for (const ver of fs.readdirSync(cacheRoot)) {
          candidates.push(path.join(cacheRoot, ver, 'chrome-linux64', 'chrome'));
        }
      } catch (e) { /* 缓存目录不可读时跳过 */ }
    }
    candidates.push('/opt/chrome/chrome', '/opt/google/chrome/chrome');
  }

  for (const p of candidates) {
    if (p && fs.existsSync(p)) return p;
  }
  return null;
}

/**
 * 结束浏览器子进程：
 * Windows 用 taskkill /T /F 整树结束；POSIX 先杀 detached 进程组（-pid），
 * 失败再回退杀子进程本身。进程已退出 / 命令不存在均不抛错。
 * @param {import('node:child_process').ChildProcess} child
 */
export function killBrowser(child) {
  if (!child || !child.pid) return;
  try {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch (e) {
        try { child.kill('SIGKILL'); } catch (e2) { /* 子进程可能已退出 */ }
      }
    }
  } catch (e) { /* 进程已退出，忽略 */ }
}

/**
 * 无头浏览器跨平台附加启动参数：
 * Linux 下追加 --disable-dev-shm-usage（避免 /dev/shm 过小导致崩溃）；
 * root 运行或 DSV_NO_SANDBOX=1 时追加 --no-sandbox（CI / 容器环境）。
 * @returns {string[]}
 */
export function extraBrowserArgs() {
  const args = [];
  if (process.platform === 'linux') args.push('--disable-dev-shm-usage');
  const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;
  if (isRoot || process.env.DSV_NO_SANDBOX === '1') args.push('--no-sandbox');
  return args;
}

/**
 * spawn 选项：POSIX 下 detached 启动（便于按进程组结束），stdio 全部忽略。
 * @returns {object}
 */
export function spawnOpts() {
  const opts = { stdio: 'ignore' };
  if (process.platform !== 'win32') opts.detached = true;
  return opts;
}
