# 更新日志 / Changelog

本文件记录「DeepSeek 语音输入」的版本发布历史。自 **v2.1.0** 起，浏览器扩展（Manifest V3）与 Tampermonkey 油猴脚本统一使用**同一个语义化版本号**；此前两者分轨（扩展 `1.x`，油猴脚本 `2.0.0`），在下文历史条目中分别标注。

格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循 [语义化版本 SemVer](https://semver.org/lang/zh-CN/)。

## [2.1.0] - 2027-01-02

**统一版本号发布**：浏览器扩展与 Tampermonkey 油猴脚本统一为 `2.1.0`（此前扩展 v1.1.0、油猴脚本 v2.0.0 分轨）。本版同时包含自 v1.1.0 以来尚未单独发版的全部改动。

### 新增

- `CHANGELOG.md`（本文件），补齐仓库此前缺少的版本更新日志。
- `测试/verify-pack.mjs` 新增「统一版本号门禁」：锁定 `EXPECTED_VERSION`，逐项校验 `extension/manifest.json`、`extension/shared/core.js`、`deepseek-voice.user.js`（`@version` 与 `const VERSION`）、`extension/options.html` 版本展示、`测试/ext-pack.ps1`、发布文档中的版本号一致，并校验 `dist/deepseek-voice-input-v<版本>.zip` 存在、包内文件与源码逐字节一致、包内 `manifest.json` 与 `shared/core.js` 版本正确、包内条目与打包白名单一致、`dist/SHA256.txt` 哈希与实际 zip 一致。
- `extension/shared/selectors.js`（选择器策略）与 `extension/shared/layout.js`（布局适配层），覆盖移动端 / 平板 / 折叠屏形态与软键盘可视区；新增 `测试/ext-responsive-test.mjs` 响应式矩阵测试（58 条断言）。

### 变更

- 版本号统一升级为 `2.1.0`：`extension/manifest.json`、`extension/shared/core.js`、`deepseek-voice.user.js`、`extension/options.html`（设置页显示 `v2.1.0`）、`测试/ext-pack.ps1`、`测试/ext-unit-test.mjs`、`测试/ext-e2e-test.mjs`、`测试/ext-screenshot.mjs`、`README.md`、`PRIVACY.md`、`NOTICE.md`、`使用说明-油猴版.md`、`发布资料/扩展版使用说明.md`、`发布资料/Edge加载项上架资料.md`。
- 测试脚本改为从 `extension/manifest.json` 动态读取版本号做断言（不再硬编码），下次发版无需逐处改测试字面量。
- 预览截图（`预览/` 4 张 1280×800 PNG）按 v2.1.0 重新生成；`发布资料/Edge加载项上架资料.md` 6.2 素材尺寸/大小表同步更新。
- `dist/` 新增 `deepseek-voice-input-v2.1.0.zip` 并更新 `dist/SHA256.txt`；`v1.1.0.zip`、`v1.0.0.zip` 保留为历史包。
- 分层许可自 2027-01-01 起生效：代码 Apache-2.0，文档与预览素材 CC BY 4.0（详见 `LICENSE`、`LICENSE-DOCS.md`、`NOTICE.md`）；v2.1.0 为当前分层许可下的首个统一版本发布包。

### 修复

- 讯飞错误码提示全面校正：`ERROR_TEXT`（`extension/shared/core.js` 与 `deepseek-voice.user.js`）逐条照录科大讯飞官方《语音听写（流式版）WebAPI 文档》错误码表原文（33 行 34 个错误码，提示格式「讯飞错误 <code>：<错误描述>。处理方式：<处理方式>」），修正此前 10313（appid为空）、11200、11201、10700、10005 等 10 条错位或自编文案；`测试/ext-unit-test.mjs` 第 6 项断言两份错误码表逐条全等。官方原文笔误亦照录（如 11200 处理方式「查看当前套餐用量是否已到上线」、11202 错误描述「秒级流控超限」）。
- 归属与元数据修正（D-1）：`@author Gideon Wang (gideonwj)`、`@namespace gideonwj.deepseek-voice-input`，旧产品名文案与本机绝对路径清理，`verify-pack.mjs` 增加归属/元数据扫描。

### 验证

- 2027-01-02 审查修订后复核（Windows 无头 Edge）：`node 测试/unit-test.mjs`（11/11）、`node 测试/ext-unit-test.mjs`（35/35）、`node 测试/e2e-test.mjs`（34/34）、`node 测试/ext-e2e-test.mjs`（81/81）、`node 测试/ext-responsive-test.mjs`（58/58）、`node 测试/verify-pack.mjs` 全部通过；`dist/deepseek-voice-input-v2.1.0.zip` 已重新打包（含 `shared/pcm-worklet.js` 与根目录三份许可文件）并通过 SHA256 校验。
- 2027-01-02 审查修订后复核（Linux 云主机，Node 22.24 + Chromium 146.0.7680.31，不依赖 PowerShell/Edge）：`unit-test.mjs`（11/11）、`ext-unit-test.mjs`（35/35）、`e2e-test.mjs`（34/34）、`ext-e2e-test.mjs`（81/81）、`ext-responsive-test.mjs`（58/58）、`verify-pack.mjs` 全部通过，`ext-screenshot.mjs` 与 `screenshot.mjs` 可正常生成 1280×800 截图。真实页面核验：Chromium 可打开 `https://chat.deepseek.com/` 并跳转到 `/sign_in` 登录页，内容脚本输出 `[DeepSeek语音] v2.1.0 已加载` 并挂载 `#dsv-root`；因未登录、页面无聊天输入框，内嵌麦克风未挂载，未在云主机进行真实账号识别（待本机登录态真机复测）。

### 2027-01-02 审查修订

> 同一版本号 `2.1.0` 下的审查后修订，未发新版本；以下条目对应本次代码 / 文档审查发现的问题。

- **讯飞动态修正**：中文（zh_cn）听写首帧 `business` 按官方协议携带 `dwa:"wpgs"`，按返回的 `pgs`（apd/rpl）与 `rg` 闭区间做替换 / 回填，最终文本以服务端动态修正为准；英文（en_us）不携带该参数；错误码仍照录官方 34 码。
- **音频采集改为 AudioWorklet**：弃用已废弃的 `ScriptProcessorNode` + `gain=0` 静音 hack，改用 AudioWorklet 处理器 `dsv-pcm-capture`；两端统一下采样帧长 1024 帧（16 kHz 下 64 ms），40 ms（1280 B）分帧 / 发送不变，输出保持静音、不回放。
- **密钥存储披露与输入框**：扩展存 `chrome.storage.local`、油猴优先 `GM_setValue`（`localStorage` 兜底），均为明文 JSON、未加密、未接系统钥匙串；README / PRIVACY（中英文）补充明文风险、可读主体与使用建议；三端设置面板三项密钥默认 `password` 输入，带「显示 / 隐藏」切换，关闭 / 保存后重置为隐藏。
- **界面刷新监听优化**：主刷新从每秒 `setInterval` 改为 `MutationObserver` + `ResizeObserver` + `IntersectionObserver` + `requestAnimationFrame` 合并，保留 5 秒低频兜底；页面隐藏暂停、恢复可见刷新，SPA 重挂载与内嵌按钮重挂保持有效。
- **跨平台测试与 CI**：E2E / 截图脚本改为跨平台（Windows / macOS / Linux），环境变量 `DSV_BROWSER` 可指定 Chromium / Chrome for Testing / Chrome / Edge；新增 GitHub Actions CI（`.github/workflows/ci.yml`）在 ubuntu 运行全量测试。`verify-pack.mjs` 比对发行包内文本文件时忽略 CRLF/LF 行尾差异（二进制文件仍逐字节比对），E2E 的音频时长断言改为先等待 mock 讯飞实际收到 >0.5 秒 PCM 再点「完成」，避免 Windows 打包 / Linux 检出或慢机下的时序抖动。
- **许可落地**：`extension/**`、测试脚本、油猴脚本源文件顶部加 Apache-2.0 许可头；`dist/deepseek-voice-input-v2.1.0.zip` 根目录纳入 `LICENSE`、`LICENSE-DOCS.md`、`NOTICE.md`，由 `verify-pack.mjs` 校验。
- **文档勘误**：油猴 E2E 加载脚本更正为 `deepseek-voice.user.js`（原误写 `ui-tail.js`）；许可清单删除不存在的 `docs/**`；NOTICE 历史包表述更正（旧包未内嵌许可文本）；目录结构补齐 `测试/browser-utils.mjs`、`.github/workflows/ci.yml`、`extension/shared/pcm-worklet.js` 等实际文件。

## [2.0.0]（油猴脚本） - 2027-01-01

- 油猴脚本改为**内嵌式语音输入界面**：输入框右下角工具栏内嵌麦克风按钮（`#dsv-inline-mic`），替换旧版 v1.0.1 悬浮球 + 白气泡。
- 识别文字实时流入输入框（保留原有文字与光标位置）；暗色声波胶囊（声波动画、计时、取消 / 完成 / 设置）；`Alt+M` 开始结束、`Esc` 取消并还原原文；右键麦克风打开暗色设置面板。
- 讯飞鉴权（HMAC-SHA256）、16k/16bit 单声道 PCM、40ms/1280B 分帧、`status 0→1→2` 协议保持不变。

## [1.1.0]（浏览器扩展） - 2027-01-01

- 新增设置页「第一步：授权麦克风」卡片（状态徽标 + 授权按钮），右键设置面板新增权限状态行与「去授权 / 设置页」按钮；未授权时点麦克风给出引导并自动打开设置页。
- 启动提速：页面加载 / 输入框聚焦预热后台与离屏文档（不碰麦克风）；点击即显示「正在听…」；麦克风采集与讯飞建连并行；握手期间缓冲的 PCM 连接成功后立即补发；采集缓冲 4096 → 2048 采样。
- 关闭标签页 / 刷新页面立即取消会话并释放麦克风与讯飞连接；握手阶段取消立即清理定时器。
- 自动发送不谎报：校验输入框是否真的被清空，否则降级提示「已填入输入框，请手动按回车发送」。
- 输入框写入更稳：校验输入框仍在页面且内容一致，用户中途改字或页面重渲染替换输入框时写当前输入框，不覆盖用户新输入；中文输入法组合输入期间延迟写入。
- 设置面板改用 closed Shadow DOM；修正麦克风权限失败文案；隐私政策补充「不持久化保存音频，仅内存暂存用于本次转写」。

## [1.0.0]（浏览器扩展） - 2027-01-01

- 首个 Manifest V3 公开发布版本，由油猴脚本移植为浏览器扩展。
- 输入框内嵌麦克风按钮；识别文字实时流入输入框；暗色声波胶囊（计时、声波动画、完成 / 取消 / 设置）。
- 完成 / 再点麦克风 / `Alt+M` / 静音自动结束；`✕` / `Esc` 取消还原。
- 扩展设置页：密钥填写、语言、静音时长、自动发送、测试连接、保存；密钥仅存 `chrome.storage.local`；无远程代码、无遥测、无广告。
