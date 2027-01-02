# 贡献指南（Contributing Guide）

感谢你对 **DeepSeek 语音输入** 的关注与贡献。本仓库包含两条互相独立的产品线：

- **浏览器扩展（Manifest V3）**：源码位于 `extension/`，包根目录含 `manifest.json`；
- **Tampermonkey 油猴脚本**：单文件 `deepseek-voice.user.js`，与扩展代码互不引用、互不依赖。

两端功能口径一致（主题档位、讯飞识别协议、更新判断规则相同），但代码各自实现。改动前请先确认影响的是哪一端，必要时两端同步修改并在 PR 中说明对应关系。

## 1. 开发环境

- **Node.js 22**（CI 使用 `actions/setup-node@v7`，`node-version: 22`，见 `.github/workflows/ci.yml`；Action 本体运行在 Node 24 运行时）；
- **npm**（测试依赖为 `ws ^8.18.0`，仅本地测试与 E2E 无头浏览器链路使用，不进入扩展运行包，MIT 许可）；
- E2E 无头浏览器：Chromium / Chrome for Testing / Microsoft Edge。注意：品牌版 Google Chrome 自 137 起默认不再支持 `--load-extension` 加载未打包扩展，自动化 E2E 请使用 Chromium / Chrome for Testing / Edge。

初始化测试依赖：

```powershell
npm install --prefix 测试
```

## 2. 运行测试

测试脚本与依赖全部位于 `测试/` 目录。CI 在 Ubuntu 上依次运行以下命令；本地开发请在提交前至少跑通单元测试与打包一致性门禁。

### 2.1 离线单元测试与打包门禁

| 命令 | 对应脚本 | 说明 |
| --- | --- | --- |
| `npm --prefix 测试 run test:unit` | `测试/unit-test.mjs` | 油猴脚本离线单元测试 |
| `npm --prefix 测试 run test:ext-unit` | `测试/ext-unit-test.mjs` | 扩展离线单元测试（含两端错误码、版本号等交叉比对） |
| `npm --prefix 测试 run test:pack` | `测试/verify-pack.mjs` | 打包一致性 + 许可证 + 权限基线 + 统一版本号门禁 |

`npm --prefix 测试 test` 会顺序执行上述三项。

### 2.2 端到端（E2E）测试

| 命令 | 对应脚本 | 说明 |
| --- | --- | --- |
| `npm --prefix 测试 run test:e2e:user` | `测试/e2e-test.mjs` | 油猴脚本端到端测试 |
| `npm --prefix 测试 run test:e2e:ext` | `测试/ext-e2e-test.mjs` | 扩展端到端测试 |
| `npm --prefix 测试 run test:responsive` | `测试/ext-responsive-test.mjs` | 手机 / 平板 / 折叠屏 / 软键盘响应式矩阵 |

E2E 环境变量：

- `DSV_BROWSER`：指定浏览器可执行文件路径（Chromium / Chrome for Testing / Chrome / Microsoft Edge）；不设时脚本按平台依次查找可用浏览器；
- `DSV_NO_SANDBOX`：无头沙箱参数开关；CI 中设为 `1`（Ubuntu 容器环境需要），本机 Windows 通常无需设置。

### 2.3 打包与校验

- 重新打包扩展（生成 `dist/deepseek-voice-input-v<版本>.zip` 并更新 `dist/SHA256.txt`）：

  ```powershell
  pwsh -File 测试/ext-pack.ps1
  ```

- 打包一致性校验：`测试/verify-pack.mjs` 会核对 manifest / HTML 引用 ↔ `extension/` 实际文件 ↔ `ext-pack.ps1` 白名单三方一致、共享模块加载顺序、权限基线、许可证一致性、归属元数据与统一版本号；改动运行文件后必须通过该脚本。

> 截图脚本（`test:screenshot` / `test:screenshot:user`）仅用于界面预览与商店素材，默认不要求贡献者运行；如需改动界面样式，请在本地渲染后核对深浅两档主题。

## 3. 改动注意事项

### 3.1 通用原则

- **不添加运行时依赖**：扩展与油猴脚本的运行包不引入第三方 npm 包、不加载远程脚本或样式；测试目录新增依赖需在 PR 中说明用途。
- **不引入远程代码**：更新检查（可选）只读 GitHub 公开仓库的版本号与提交摘要，不下载、不执行任何远程代码；任何 `eval`、远程脚本注入、动态加载远程模块的改动都需要单独评审。
- **隐私边界**：讯飞 AppID / APIKey / APISecret 只保存在本机浏览器本地存储（扩展 `chrome.storage.local`，油猴 `GM_setValue` 优先、`localStorage` 兜底），不得以任何形式上报、转发或写入仓库文件；PR 中不得提交真实密钥、测试密钥或包含密钥的日志 / 截图。
- **两端口径一致**：主题档位、识别语言、静音结束时长、自动发送、错误码文案、更新判断规则等共用行为，两端实现须保持一致；如有差异需在 PR 中说明理由。
- 文档面向用户使用中文撰写；代码注释与提交信息同样以中文为主。

### 3.2 扩展（MV3）改动

- 修改 `extension/manifest.json` 前，先核对 `测试/verify-pack.mjs` 第 6 节的权限基线：
  - `permissions` 基线为 `["alarms", "offscreen", "storage"]`；
  - `host_permissions` 基线为 `https://api.github.com/*`、`https://chat.deepseek.com/*`、`https://iat-api.xfyun.cn/*`；
  - `content_scripts` 的 `matches` 基线为 `https://chat.deepseek.com/*`。
- 新增权限或主机访问范围必须在 PR 中说明用途，并同步更新 `verify-pack.mjs` 基线与 `PRIVACY.md` 权限表；权限遵循最小化原则，不申请 `optional_permissions` / `optional_host_permissions` 之外的冗余范围。
- 新增运行文件时，必须同时加入 `测试/ext-pack.ps1` 的 `$runtimeFiles` 白名单，否则打包门禁会报「漏打包」或「磁盘孤儿文件」。
- 共享模块加载顺序固定为 `shared/core.js` → `shared/selectors.js` → `shared/layout.js` → `content/content.js`，不得随意调换。
- 服务工作进程（`background.js`）与离屏文档（`offscreen.js`）职责边界：离屏文档内以 AudioWorklet 采集 PCM，不用于截图、录屏或读取其他页面；`alarms` 仅用于可选的每日更新检查。

### 3.3 油猴脚本改动

- 修改 `deepseek-voice.user.js` 元数据块前，核对最小权限口径：
  - `@match https://chat.deepseek.com/*`；`@run-at document-idle`；`@noframes`；
  - `@grant` 仅含 `GM_getValue`、`GM_setValue`、`GM_registerMenuCommand`、`GM_xmlhttpRequest`、`unsafeWindow`；
  - `@connect` 仅含 `iat-api.xfyun.cn`、`api.github.com`，不使用 `@connect *`。
- `unsafeWindow` 仅用于把自检入口暴露到页面控制台，不得通过它向页面上下文回传密钥明文。
- 新增 `@grant` / `@connect` 指令需在 PR 中说明用途，并同步更新 `PRIVACY.md` 元数据表与 `verify-pack.mjs` 的元数据校验项。
- 油猴端为单文件独立实现，不得 `require` / 引用 `extension/` 目录下的文件。

### 3.4 版本号与文档

- 扩展与油猴脚本使用同一语义化版本号（SemVer 2.0.0）；版本号在 `manifest.json`、`shared/core.js`、`deepseek-voice.user.js`（`@version` 与 `const VERSION`）、`options.html`、`测试/ext-pack.ps1` 等处保持一致，由 `verify-pack.mjs` 统一门禁。
- 面向用户的变更按 [Keep a Changelog 1.1.0](https://keepachangelog.com/zh-CN/1.1.0/) 记录在 `CHANGELOG.md`，条目前缀标注【扩展】【油猴】【共用】【工程】；测试脚本应从 `manifest.json` 动态读取版本号，不要硬编码具体版本。

## 4. 分支与提交信息规范

### 4.1 分支

- 从 `main` 拉出功能 / 修复分支，分支名建议格式：`<type>/<简短中文或英文摘要>`，例如 `fix/（offscreen）终态会话静默返回`、`docs/补全贡献指南`。
- 直接向 `main` 提交小改动时请保持提交粒度清晰；fork 贡献者请从 `main` 拉出功能 / 修复分支并在 PR 中说明关联 Issue。

### 4.2 提交信息

参考仓库现有 `git log` 风格，采用 Conventional Commits 式结构：

```
<type>(<scope>): <中文摘要>
```

- **type**：`feat`（新功能）、`fix`（修复）、`refactor`（重构）、`docs`（文档）、`test`（测试）、`chore`（工程 / 杂项）、`build`（打包 / 构建）；
- **scope**：受影响范围，如 `content`、`offscreen`、`background`、`userscript`、`options`、`pack`、`ci` 等；
- **摘要**：中文说明本次提交做了什么，一句概括；正文可补充动机与影响范围。

现有提交示例：`fix(userscript): 对齐扩展端流式写入基准保护，避免覆盖用户中途输入`、`refactor(content): 移除重复的 window resize 监听，避免重复布局读取`、`chore(offscreen): worklet 采样数据判空对齐`。

## 5. Pull Request 流程

1. 确认改动已在本地对应分支完成，跑通第 2.1 节的单元测试与打包门禁；涉及界面 / 链路改动的，尽量附上 E2E 结果。
2. 提交 PR 时按 `.github/pull_request_template.md` 填写：改动类型、测试运行清单、隐私 / 权限影响、关联 Issue；模板中的复选框逐项勾选。
3. PR 描述需说明：改动动机、影响哪一端（扩展 / 油猴 / 共用）、是否改动权限或网络请求、是否需要用户重新配置或重新授权。
4. 评审通过后由维护者合入；分支推送、打 tag、创建 Release、上传附件等远端写操作，须由维护者在获得明确授权后执行，贡献者无需也不应自行操作。

## 6. 行为准则与安全

- 参与本仓库交流请遵守 [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)。
- 安全漏洞请按 [SECURITY.md](SECURITY.md) 的私下渠道报告，不要公开 Issue 披露未修复的漏洞。
- 隐私相关问题可先阅读 [PRIVACY.md](PRIVACY.md)。
