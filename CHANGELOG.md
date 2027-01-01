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

- `node 测试/unit-test.mjs`（6/6）、`node 测试/ext-unit-test.mjs`（31/31）、`node 测试/e2e-test.mjs`（29/29）、`node 测试/ext-e2e-test.mjs`（76/76）、`node 测试/ext-responsive-test.mjs`（58/58）、`node 测试/verify-pack.mjs` 全部通过（2027-01-02）。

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
