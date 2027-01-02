# Microsoft Edge 加载项商店 · 上架材料包（v2.1.0）

> 用途：照着本文件在 Microsoft Partner Center 提交「DeepSeek 语音输入」扩展。
> 仓库：<https://github.com/gideonwj/deepseek-voice-input>
> 隐私政策 URL：<https://github.com/gideonwj/deepseek-voice-input/blob/main/PRIVACY.md>
> 打包文件：`dist/deepseek-voice-input-v2.1.0.zip`（zip 根目录即 `manifest.json`，除运行文件外纳入 `LICENSE`、`LICENSE-DOCS.md`、`NOTICE.md` 三个许可文件；旧 `dist/deepseek-voice-input-v1.1.0.zip`、`dist/deepseek-voice-input-v1.0.0.zip` 仅留作历史备份）
>
> **状态说明：本扩展尚未提交审核、尚未在 Edge 加载项商店上架。** 以下材料为提交前准备，不代表已通过 Microsoft 审核；Partner Center 账号是否已注册、开发者身份是否已认证，以实际登录状态为准。

---

## 1. 产品基本信息

| 字段 | 中文（简体） | English (United States) |
| --- | --- | --- |
| 产品名称 | DeepSeek 语音输入 | DeepSeek Voice Input |
| 类别（Category） | Productivity（效率） | Productivity |
| 价格（Price） | 免费 | Free |
| 支持网站（Website） | https://github.com/gideonwj/deepseek-voice-input | https://github.com/gideonwj/deepseek-voice-input |
| 联系 / 支持（Support contact） | https://github.com/gideonwj/deepseek-voice-input/issues | https://github.com/gideonwj/deepseek-voice-input/issues |
| 隐私政策 URL | https://github.com/gideonwj/deepseek-voice-input/blob/main/PRIVACY.md | Same URL |
| 年龄分级（Age rating） | 不含成人内容，适合所有年龄段（Mature content 复选框**不勾选**） | No mature content; suitable for all ages (leave the Mature content checkbox **unchecked**) |
| 默认语言 | 中文（简体），English (United States) 双语填写 | Bilingual: zh-CN and en-US |

## 2. 简短描述（Short description，≤250 字符）

> 简短描述取自 manifest `description` 字段；商店一览顶部展示。以下两条均控制在 250 字符以内。
>
> **对齐状态：已对齐**（`extension/manifest.json` 的 `description` 与下方中文简短描述逐字一致）。该字段在商店页面只读；若日后要改文案，必须改 manifest 后重新打包 zip。

**中文：**

> 在 DeepSeek 网页版输入框内嵌麦克风按钮，调用讯飞语音听写实时把说话转成文字并流入输入框，支持完成、取消、快捷键与静音自动结束，密钥只保存在本机浏览器。

**English：**

> Adds a microphone button to the DeepSeek web chat box. Speech is transcribed in real time by iFlytek and typed into the input box, with finish, cancel, shortcut keys and silence auto-stop; your keys stay on-device.

## 3. 详细描述（Description，可直接复制粘贴）

> Partner Center 的 Description 字段要求 250–10000 字符；以下两条均满足下限。

### 3.1 中文详细描述

**DeepSeek 语音输入 —— 说话就能打字，边听边上字**

在 DeepSeek 网页版（chat.deepseek.com）的输入框里内嵌一个麦克风按钮，调用科大讯飞「语音听写（流式版）」实时把语音转成文字，识别结果随说随写流入输入框，你改完再发送。

**功能亮点**

- 内嵌麦克风按钮：麦克风图标直接位于输入框工具栏内，与当前主题风格一致，不是悬浮球。
- 实时流式转写：讯飞每返回一段结果，文字就实时写回输入框，原有文字与光标位置保留。
- 声波胶囊：录音时显示「正在听…」、计时与声波动画，附带完成、取消、设置按钮，配色随当前主题变化。
- 浅色 / 深色主题：扩展界面（设置面板、声波胶囊、内嵌麦克风、提示条、options 设置页）在扩展代码内实现主题样式，提供「自动 / 浅色 / 深色」三档；默认自动跟随系统 `prefers-color-scheme` 并实时响应系统切换，手动选择持久化保存。
- 每日更新检查（可选）：可开启每日一次的 GitHub 仓库版本 / 提交比对，有更新时显示非侵入横幅，可「去更新」「本次忽略」或「不再提示」；检查失败静默，不影响语音输入。
- 多种结束方式：点「✓ 完成」、再点麦克风、按 `Alt+M`，或静音后自动结束；定稿留在输入框，不会自动发送。
- 可取消还原：说话途中点「✕」或按 `Esc`，输入框还原为说话前内容，不留半句话。
- 设置面板：填写讯飞 AppID / APIKey / APISecret，切换中文普通话 / 英文、静音结束时长、自动发送开关，可先「测试连接」再保存。
- 首次授权引导：设置页顶部「第一步：授权麦克风」卡片与状态徽标，点一次「授权麦克风」并允许即完成；右键面板显示权限状态与「去授权」按钮。
- 点开即录：页面加载 / 输入框聚焦时预热后台与离屏文档（不碰麦克风）；点击后立即显示「正在听…」，麦克风采集与讯飞建连并行，握手期间缓存的音频连接成功即补发。
- 自动发送不谎报：开启自动发送后会检查输入框是否真的被清空，未确认发出时提示手动按回车发送。
- 关页释放：关闭标签页或刷新页面时立即取消会话、释放麦克风与讯飞连接。
- 错误提示本地化：讯飞错误码直接照录官方《语音听写（流式版）WebAPI 文档》错误码表原文，提示「错误描述 + 处理方式」（如 11200 总调用量超过上限、功能未授权或授权已过期，11201 日流控超限）；麦克风权限失败给出准确操作指引。

**使用步骤**

1. 安装后先打开扩展设置页，点顶部「第一步：授权麦克风」并选「允许」（浏览器要求首次授权必须在可见的扩展页面完成，只需一次）。
2. 在设置页填入你自己的讯飞开放平台凭证（AppID、APIKey、APISecret），点「测试连接」通过后保存。
3. 打开 chat.deepseek.com，点输入框里的麦克风（或按 `Alt+M`），立即进入「正在听…」。
4. 直接说话，识别文字实时流入输入框。
5. 说完点「✓ 完成」（或再点麦克风 / `Alt+M` / 静音自动结束），文字留在输入框，修改后再发送；不想发送可点「✕」或按 `Esc` 还原。

**权限说明**

- `storage`：在本机保存你填写的讯飞密钥与偏好设置（含主题档位、更新检查开关、已忽略提交记录），不同步云端。
- `offscreen`：Manifest V3 下用于后台采集麦克风音频，不截图、不录屏、不读取其他页面。
- `alarms`：仅用于可选的每日更新检查，后台定时每 24 小时触发一次版本 / 提交比对，不用于录音或其他定时任务。
- 麦克风权限（扩展源 `chrome-extension://<扩展ID>`）：需在设置页点「授权麦克风」并允许一次；仅主动录音时采集音频，可在 `edge://settings/content/microphone` 的“允许使用麦克风”里移除本扩展撤销。
- 主机权限 `https://chat.deepseek.com/*`：仅在 DeepSeek 网页版注入按钮并写回文字。
- 主机权限 `https://iat-api.xfyun.cn/*`：仅与讯飞听写接口建立加密 WebSocket 传输音频与结果。
- 主机权限 `https://api.github.com/*`：仅用于可选的每日更新检查，读取本项目公开仓库 `main` 的最新提交与版本号做比对；不下载、不执行远程代码，页面上仅显示版本、提交摘要与仓库链接。
- 密钥只存本机浏览器，以明文 JSON 落盘（未加密、未接系统钥匙串）；同账户本机程序 / 脚本可读取落盘内容，仅限个人专用设备使用，离席锁屏、定期轮换密钥。音频不持久化保存，仅在内存暂存用于本次转写（会话结束 / 取消即释放）；更新检查请求不含密钥、音频或聊天内容，最多每日访问一次 `api.github.com`，可在设置中关闭。扩展不收集个人数据，无遥测、无广告。详见隐私政策。

**v2.1.0 更新日志**

- 版本号：本扩展语义化版本 `2.1.0`；`测试/verify-pack.mjs` 版本门禁校验 manifest、core.js、设置页、打包脚本、发布文档与发行包 SHA256 一致。
- 讯飞错误码提示全面校正：错误码映射逐条照录科大讯飞官方《语音听写（流式版）WebAPI 文档》错误码表原文（33 行 34 个错误码，提示「错误描述 + 处理方式」）；修正此前 10313（appid为空）、11200、11201、10700、10005 等 10 条错位或自编文案。
- 页面适配增强：新增 `shared/selectors.js` 选择器策略与 `shared/layout.js` 布局适配层，覆盖移动端 / 平板 / 折叠屏形态与软键盘可视区。
- 审查修订：音频采集改用 AudioWorklet（处理器 `dsv-pcm-capture`，统一 640 帧 / 40ms 聚块，40 ms 分帧发送，输出静音不回放）；中文听写按官方协议携带 `dwa:"wpgs"` 动态修正最终文本；界面刷新改用观察器 + rAF 合并刷新（5 秒低频兜底）；测试脚本跨平台并接入 GitHub Actions CI。
- 延时修订：聚块与发送帧对齐；音频块到达与手动停止立即发帧，不再等下一个 40 ms 定时 tick；油猴脚本麦克风采集与 WebSocket 建连并行；自动发送在最终文本定稿后立即派发回车，保留延迟校验输入框是否清空。mock 链路前后对比见 `性能基准/性能基准报告-v2.1.0.md`。
- 界面美化与主题：设置面板、声波胶囊、内嵌麦克风、提示条、设置页采用一套 CSS 设计变量；新增「自动 / 浅色 / 深色」三档主题，默认自动跟随系统 `prefers-color-scheme` 并实时响应系统切换，手动选择持久化；预览补齐浅色 4 张截图。
- 每日 GitHub 更新检查（可选）：扩展经 `alarms` 每 24 小时检查一次（安装 / 启动后首次检查）；比对公开仓库 `main` 的版本与提交，非侵入横幅提供「去更新」「本次忽略」「不再提示」；失败静默，不下载 / 不执行远程代码，可在设置中关闭。
- 保留 v1.1.0 全部能力（首次授权引导、预热提速、自动发送不谎报、关页释放麦克风、closed Shadow DOM 设置面板等），设置页版本号显示 v2.1.0，预览截图按 v2.1.0 重新生成，发行包更新为 `deepseek-voice-input-v2.1.0.zip` 并同步 `dist/SHA256.txt`，包根目录含 `LICENSE`、`LICENSE-DOCS.md`、`NOTICE.md`。
- 阶段二发布前复查（稳健性加固，用户可见功能不变）：后台测试连接记录 9 秒超时清理；离屏会话进入终态后释放引用，终态会话再收到停止 / 取消静默返回、不补发取消事件，worklet 样本判空后再聚合；内容脚本去除重复 resize 监听；油猴流式写入补光标区间与进入前快照容错。

**v1.1.0 更新日志**

- 新增设置页「第一步：授权麦克风」卡片（状态徽标 + 授权按钮），右键设置面板新增权限状态行与「去授权 / 设置页」按钮；未授权时点麦克风给出专门引导并自动打开设置页。
- 启动提速：页面加载 / 输入框聚焦预热后台与离屏文档（不碰麦克风）；点击即显示「正在听…」；麦克风采集与讯飞建连并行；握手期间缓冲的 PCM 在连接成功后立即补发；采集缓冲改为 640 帧（40 ms，与发送帧对齐）。
- 关闭标签页 / 刷新页面立即取消会话并释放麦克风与讯飞连接；握手阶段取消立即清理定时器。
- 自动发送不谎报：校验输入框是否真的被清空，否则降级提示「已填入输入框，请手动按回车发送」。
- 输入框写入更稳：校验输入框仍在页面且内容一致，用户中途改字或页面重渲染替换输入框时写当前输入框，不覆盖用户新输入；中文输入法组合输入期间延迟写入。
- 设置面板改用 closed Shadow DOM，页面脚本读不到面板内部与输入的密钥。
- 修正麦克风权限失败文案，准确说明扩展源权限与 `edge://settings/content/microphone`；隐私政策补充「不持久化保存音频，仅内存暂存用于本次转写」。

**v1.0.0 更新日志**

- 首个 Manifest V3 公开发布版本，由油猴脚本移植为浏览器扩展。
- 输入框内嵌麦克风按钮；识别文字实时流入输入框。
- 暗色声波胶囊：计时、声波动画、完成 / 取消 / 设置。
- 完成 / 再点麦克风 / `Alt+M` / 静音自动结束；`✕` / `Esc` 取消还原。
- 扩展设置页：密钥填写、语言、静音时长、自动发送、测试连接、保存。
- 密钥仅存 `chrome.storage.local`；无远程代码、无遥测、无广告。

### 3.2 English Detailed Description

**DeepSeek Voice Input — Speak to type, words appear as you talk**

Adds a microphone button inside the input box of the DeepSeek web app (chat.deepseek.com). It uses the iFlytek "Voice Dictation (Streaming Edition)" service to transcribe your speech in real time and type the result into the input box as you talk; review and edit before sending.

**Features**

- Inline microphone button: the mic icon sits in the input box toolbar, matching the current theme — not a floating ball.
- Real-time streaming transcription: each result segment from iFlytek is written back into the input box immediately; existing text and cursor position are preserved.
- Sound-wave capsule: while recording it shows "Listening…", a timer, an audio waveform, and Finish / Cancel / Settings buttons, tinted to the current theme.
- Light / dark themes: the UI (settings panel, capsule, inline mic, toast messages, options page) shares one set of theme variables with an Auto / Light / Dark choice; Auto follows the system `prefers-color-scheme` and reacts live to system theme changes, while a manual choice persists.
- Optional daily update check: you can enable a once-daily check against the public GitHub repository for new versions or commits; a non-intrusive banner offers "Go to update", "Ignore this time", and "Don't show again". Check failures are silent and never affect voice input.
- Multiple ways to finish: click "✓ Done", click the mic again, press `Alt+M`, or stop automatically on silence; the final text stays in the box and is not sent automatically.
- Cancel and revert: click "✕" or press `Esc` during recording to restore the input box to its previous content; no half sentence is left behind.
- Settings panel: enter your iFlytek AppID / APIKey / APISecret, switch between Mandarin Chinese and English, set the silence auto-stop duration and the auto-send toggle; test the connection before saving.
- First-run microphone authorization: the settings page has a "Step 1: Authorize microphone" card with a status badge and an "Authorize microphone" button (allow once); the right-click settings panel shows the permission status with a "Go authorize" button.
- Instant start: the background worker and offscreen document are pre-warmed on page load / input focus without touching the microphone; clicking the mic immediately shows "Listening…", microphone capture and the iFlytek WebSocket connect in parallel, and audio buffered during the handshake is flushed right after the socket opens.
- Honest auto-send: when auto-send is enabled, the extension checks whether the input box was actually cleared and only reports "Inserted and sent" when confirmed, otherwise it tells you to press Enter manually.
- Release on close: closing the tab or reloading the page cancels the session immediately and releases the microphone and the WebSocket.
- Localized error messages: iFlytek error codes are shown with the official error description and handling text from the iFlytek "Speech Dictation (Streaming) WebAPI" documentation (e.g. 11200: total calls over limit, feature unauthorized or authorization expired; 11201: daily rate limit exceeded); microphone permission failures give accurate guidance.

**How to use**

1. After installing, open the extension settings page, click "Authorize microphone" at the top and choose "Allow" (the browser requires this first authorization to happen on a visible extension page; it is needed only once).
2. Enter your own iFlytek Open Platform credentials (AppID, APIKey, APISecret) on the settings page, click "Test connection", and save after it passes.
3. Open chat.deepseek.com and click the microphone in the input box (or press `Alt+M`); it immediately shows "Listening…".
4. Speak naturally; transcribed text flows into the input box in real time.
5. When done, click "✓ Done" (or click the mic again / press `Alt+M` / let silence auto-stop). The text stays in the box — edit, then send. To back out, click "✕" or press `Esc` to revert.

**Permissions**

- `storage`: stores your iFlytek credentials and preferences locally on the device (including theme mode, update-check toggle, and ignored-commit records); nothing is synced to the cloud.
- `offscreen`: used to capture microphone audio in the background under Manifest V3; no screenshots, no screen recording, no access to other pages.
- `alarms`: used only for the optional daily update check, which schedules one version / commit comparison every 24 hours; it is not used for recording or any other scheduled task.
- Microphone access (extension origin `chrome-extension://<extension ID>`): granted once by clicking "Authorize microphone" on the settings page; audio is captured only while you actively record, and you can revoke it by removing the extension from the "Allow" list in `edge://settings/content/microphone`.
- Host `https://chat.deepseek.com/*`: injects the button and writes text back only on the DeepSeek web page.
- Host `https://iat-api.xfyun.cn/*`: opens an encrypted WebSocket only with the iFlytek dictation endpoint to transmit audio and results.
- Host `https://api.github.com/*`: used only for the optional daily update check, reading the latest commit and version from this project's public repository `main` for comparison; no remote code is downloaded or executed, and the UI shows only the version, commit summary, and repository link.
- Keys stay in your local browser as plaintext JSON (not encrypted, not stored in a system keychain); programs / scripts under the same OS account can read the persisted values — use on a personal dedicated device only, lock the screen when away, and rotate keys periodically. Audio is never persisted (it is buffered in memory only for the current transcription and released when the session ends or is cancelled). Update-check requests contain no keys, audio, or chat content and reach `api.github.com` at most once a day; they can be disabled in settings. The extension collects no personal data and contains no telemetry or ads. See the privacy policy for details.

**v2.1.0 Changelog**

- Version: this extension is semantic version `2.1.0`; `测试/verify-pack.mjs` version gate checks manifest, core.js, options page, pack script, release documents and the dist zip SHA256 are consistent.
- iFlytek error messages corrected: the error-code map is copied verbatim from the official iFlytek "Speech Dictation (Streaming) WebAPI" error-code table (33 rows, 34 codes; "error description + handling"); 10 previously misaligned or invented entries (including 10313 "appid is empty", 11200, 11201, 10700, 10005) are fixed.
- Page adaptation: added `shared/selectors.js` selector strategy and `shared/layout.js` layout adapter covering mobile / tablet / foldable form factors and soft-keyboard viewport.
- Review revision: audio capture now uses an AudioWorklet (processor `dsv-pcm-capture`, unified 640-frame / 40 ms block aligned to the 1280-byte send frame, silent output, no playback); Mandarin dictation carries `dwa:"wpgs"` per the official protocol for server-side dynamic correction; page refresh uses observers + rAF coalescing (5 s low-frequency fallback); test scripts are cross-platform and run in GitHub Actions CI.
- Latency revision: worklet chunks and send frames are aligned; incoming PCM chunks and manual stop send immediately without waiting for the next 40 ms timer tick; userscript starts capture and WebSocket connection in parallel; auto-send dispatches Enter immediately after the final text and keeps the delayed clear-input verification. Mock-link before/after measurements are in `性能基准/性能基准报告-v2.1.0.md`.
- UI polish and themes: the settings panel, capsule, inline mic, toast messages, and options page use one set of CSS design variables. An Auto / Light / Dark theme selector defaults to following the system `prefers-color-scheme` live, and a manual choice persists; four light-theme preview screenshots are included.
- Optional daily GitHub update check: the extension uses `alarms` to check once every 24 hours (first check after install / startup). It compares the public repository `main` version and commits; a non-intrusive banner offers "Go to update", "Ignore this time", "Don't show again". Failures are silent, no remote code is downloaded or executed, and the check can be disabled in settings.
- Keeps all v1.1.0 capabilities (first-run authorization card, pre-warm speed-up, honest auto-send, release on close, closed Shadow DOM settings panel, etc.); options page shows v2.1.0; preview screenshots regenerated for v2.1.0; dist package is now `deepseek-voice-input-v2.1.0.zip` with updated `dist/SHA256.txt`, and the zip root includes `LICENSE`, `LICENSE-DOCS.md` and `NOTICE.md`.
- Pre-release stage-two hardening (no user-visible change): background test-connection records are cleaned up after a 9 s timeout; offscreen sessions release their reference after reaching a terminal state, ignore late stop/cancel without re-emitting a cancel event, and guard against empty worklet samples; the content script removes a duplicate resize listener; the userscript's streaming write guards the cursor range and the pre-entry snapshot.

**v1.1.0 Changelog**

- New "Step 1: Authorize microphone" card on the settings page (status badge + button); the right-click panel now shows permission status and a "Go authorize / Settings" button; clicking the mic without permission shows dedicated guidance and opens the settings page.
- Faster start: pre-warm the background worker and offscreen document on page load / input focus (without touching the microphone); clicking shows "Listening…" immediately; microphone capture and the WebSocket handshake run in parallel; PCM buffered during the handshake is flushed immediately after the socket opens; capture buffer reduced from 4096 to 2048 samples.
- Closing the tab or reloading cancels the session immediately and releases the microphone and WebSocket; cancelling during the handshake clears timers immediately.
- Honest auto-send: verifies the input box was actually cleared, otherwise falls back to "Inserted into the input box, please press Enter to send".
- More robust input-box writing: checks the input box is still connected and unchanged; if the user edited it or the page re-rendered a new input, the text is written into the current input without overwriting user edits; writing is deferred during IME composition.
- The settings panel now uses closed Shadow DOM so page scripts cannot read its internal DOM or typed credentials.
- Corrected microphone permission error text (extension origin and `edge://settings/content/microphone`); privacy policy now states audio is never persisted and only buffered in memory for the current transcription.

**v1.0.0 Changelog**

- First public Manifest V3 release, ported from the Tampermonkey userscript.
- Inline microphone button; transcribed text flows into the input box in real time.
- Dark sound-wave capsule: timer, waveform animation, Finish / Cancel / Settings.
- Finish via button, second mic click, `Alt+M`, or silence auto-stop; `✕` / `Esc` cancels and reverts.
- Extension settings page: credentials, language, silence duration, auto-send, connection test, save.
- Keys stored only in `chrome.storage.local`; no remote code, no telemetry, no ads.

## 4. 权限理由（Permission Justification，供审核员阅读）

> 在 Partner Center → Privacy 页面，按 manifest 声明的权限逐条填写理由；以下英文为提交给审核员的正文，中文为对照说明。

### 4.1 `storage`（chrome.storage.local）

**English (reviewer-facing):**
> The extension stores the user's own iFlytek Open Platform credentials (AppID, APIKey, APISecret) and UI preferences (recognition language, silence auto-stop duration, auto-send toggle) in `chrome.storage.local`. These values are persisted as **plaintext JSON** — not encrypted, not stored in a system keychain, not obfuscated. Other programs, extensions or scripts running under the same OS account, and anyone with access to the browser profile directory, can read the persisted values; the values are entered and used only by the user on this device, never uploaded, synced, or read by the developer. The storage permission is required so that settings survive browser restarts. Users should save keys only on a personal dedicated device, lock the screen when they step away, and rotate the APIKey / APISecret periodically.

**中文对照：**
> 扩展把用户自行填写的讯飞开放平台凭证（AppID、APIKey、APISecret）和界面偏好（识别语言、静音自动结束时长、自动发送开关）保存在 `chrome.storage.local`，以**明文 JSON** 落盘：未加密、未接入系统钥匙串、未做混淆。同一操作系统账户下的其他程序、扩展或脚本，以及能访问浏览器配置目录的人均可读取落盘内容；这些数据仅在本机由用户本人使用，不上传、不同步、开发者不读取；需要 storage 权限才能让设置在浏览器重启后保留。请仅在个人专用设备保存密钥，离席锁屏并定期轮换 APIKey / APISecret。

### 4.2 `offscreen`

**English (reviewer-facing):**
> Under Manifest V3, the service worker cannot hold a microphone audio stream directly. The extension creates a short-lived offscreen document solely to capture microphone PCM audio and forward it to the iFlytek WebSocket connection. The offscreen document does not take screenshots, record the screen, render other websites, or access page content beyond the extension's own UI.

**中文对照：**
> Manifest V3 的后台服务工作进程无法直接持有麦克风音频流。扩展创建一个短期 offscreen 文档，仅用于采集麦克风 PCM 音频并转发给讯飞 WebSocket 连接；该文档不截图、不录屏、不渲染其他网站，也不读取扩展自身 UI 之外的页面内容。

### 4.3 `alarms`

**English (reviewer-facing):**
> The `alarms` permission is used only for the optional daily update check. The background service worker schedules one `chrome.alarms` trigger every 24 hours (1440 minutes), with a first check after installation (`onInstalled`) and browser startup (`onStartup`). It does not schedule any recording, background data collection, or other recurring task. The check can be disabled by the user in settings, after which no alarm is registered for this purpose.

**中文对照：**
> `alarms` 权限仅用于可选的每日更新检查：后台服务工作进程用 `chrome.alarms` 每 24 小时（1440 分钟）触发一次，安装（`onInstalled`）与浏览器启动（`onStartup`）后做首次检查。该权限不用于录音、后台数据采集或其他定时任务；用户在设置中关闭更新检查后，不再为该目的注册定时器。

### 4.4 麦克风权限（扩展源 `chrome-extension://<extension ID>`）

**English (reviewer-facing):**
> The microphone is captured only while the user actively records (after clicking the in-page microphone button). Because the capture happens in an MV3 offscreen document, which cannot show a permission prompt, the extension provides an explicit "Authorize microphone" button on its own options page: clicking it calls getUserMedia in that visible extension page (showing the browser permission prompt), then immediately stops the returned audio tracks so the microphone is not held. The granted permission belongs to the extension origin; users can revoke it at any time in the browser settings (edge://settings/content/microphone, "Allow" list). Audio is sent only to the iFlytek dictation WebSocket during recording, is never persisted, and is buffered in memory only for the current transcription.

**中文对照：**
> 麦克风仅用户主动录音（点击页面内麦克风按钮）时采集。由于采集发生在 MV3 offscreen 文档中，而离屏文档无法弹出权限提示，扩展在自身设置页（options.html）提供明确的「授权麦克风」按钮：点击后在可见的扩展页面调用 getUserMedia（弹出浏览器授权提示），拿到音频流后立刻停止所有音轨，不占用麦克风。权限归属扩展源，用户可随时在浏览器设置（edge://settings/content/microphone 的“允许使用麦克风”列表）撤销。音频仅在录音期间发往讯飞听写 WebSocket，不持久化保存，仅在本机内存暂存用于本次转写。

### 4.5 host permission：`https://chat.deepseek.com/*`

**English (reviewer-facing):**
> The content script is injected only on chat.deepseek.com. It inserts the microphone button into the DeepSeek input toolbar and writes transcribed text back into the existing input box. The extension does not read or modify other websites, and this host pattern covers only the DeepSeek web app.

**中文对照：**
> 内容脚本仅注入 chat.deepseek.com：把麦克风按钮插入 DeepSeek 输入框工具栏，并把识别文字写回原有输入框。扩展不读取、不修改其他网站；该主机匹配模式只覆盖 DeepSeek 网页版。

### 4.6 host permission：`https://iat-api.xfyun.cn/*`

**English (reviewer-facing):**
> The extension opens an authenticated WSS connection to the iFlytek dictation endpoint `wss://iat-api.xfyun.cn/v2/iat` to transmit captured microphone audio and receive transcription results. No data is sent to any other external host; this pattern is required to complete speech recognition.

**中文对照：**
> 扩展仅与讯飞听写接口 `wss://iat-api.xfyun.cn/v2/iat` 建立鉴权 WSS 连接，传输采集到的麦克风音频并接收识别结果；不向任何其他外部主机发送数据。该主机权限是完成语音识别所必需的。

### 4.7 host permission：`https://api.github.com/*`

**English (reviewer-facing):**
> This host is used only by the optional daily update check. The extension fetches the latest commit summary and URL from the public repository `gideonwj/deepseek-voice-input` (`repos/.../commits/main`) and the `extension/manifest.json` version (`contents/extension/manifest.json?ref=main`) to compare against the installed version and commit. It does not download or execute any remote code; the banner shows only the version, commit summary, and repository link. The request carries no iFlytek keys, microphone audio, or chat content — only normal HTTPS network metadata handled by GitHub. The check runs at most once a day (plus a first check after install / startup or a manual "Check now"), and can be disabled in settings, after which this host is not contacted.

**中文对照：**
> 该主机权限仅用于可选的每日更新检查：扩展读取公开仓库 `gideonwj/deepseek-voice-input` 的 `main` 最新提交摘要 / URL（`repos/.../commits/main`）与 `extension/manifest.json` 版本（`contents/extension/manifest.json?ref=main`），与本机版本和提交做比对。不下载、不执行远程代码；横幅仅显示版本、提交摘要与仓库链接。请求不含讯飞密钥、麦克风音频或聊天内容，仅携带 GitHub 处理的常规 HTTPS 网络元数据。检查最多每日一次（另在安装 / 启动后或手动「立即检查」时触发），可在设置中关闭，关闭后不再访问该主机。

### 4.8 其他 Privacy 页面勾选项

- **Remote code（是否使用远程代码）：** 选 **No, I am not using remote code**。Manifest V3 包内不含任何远程脚本 / Wasm / eval，所有逻辑在本地包内运行。
- **Data usage（用户数据类别）：** 以下类别**全部不勾选**——个人身份信息、健康信息、财务信息、认证信息、个人通信、位置、浏览历史、用户活动、网站内容；音频仅在录音期间直连发往讯飞接口用于转写，开发者不接收不存储。
- **三项认证声明：** 勾选「我不向第三方出售或转让用户数据」「我不将用户数据用于与本扩展单一目的无关的用途」「我不将用户数据用于信用评估或贷款目的」。
- **Single Purpose Description（单一目的说明，≤1000 字符）：**
  - English: "This extension adds a speech-to-text microphone to the DeepSeek web app (chat.deepseek.com). It uses the user's own iFlytek dictation credentials to transcribe spoken audio into the DeepSeek input box in real time; it has no other purpose."
  - 中文：「本扩展只为 DeepSeek 网页版（chat.deepseek.com）增加语音转文字的麦克风输入：使用用户本人的讯飞听写凭证，把语音实时转写到 DeepSeek 输入框，除此之外没有其他用途。」

## 5. 搜索关键词（Search terms，选填）

> 规则：最多 7 个词 / 词组，每个 ≤30 字符，合计不超过 21 个独立单词。

- 中文建议：`DeepSeek 语音输入`、`讯飞听写`、`语音转文字`、`语音输入`、`输入法`、`说话打字`、`AI 聊天`
- English suggestions: `speech to text`, `voice input`, `dictation`, `DeepSeek`, `iFlytek`, `voice typing`, `microphone`

## 6. 商店图片素材规格与现有截图核对

### 6.1 官方规格（依据 Microsoft Learn 发布文档，2027-01-01 核对）

| 素材 | 是否必需 | 规格 |
| --- | --- | --- |
| 扩展徽标（Extension logo） | 必需 | PNG，1:1；推荐 **300×300** 像素，最小 128×128 像素；每种语言一张 |
| 截图（Screenshots） | 可选，建议提供 | PNG；尺寸 **640×480** 或 **1280×800**；最多 **6** 张 |
| 小型促销磁贴（Small promotional tile） | 可选 | **440×280** 像素 |
| 大型促销磁贴（Large promotional tile） | 可选 | PNG，**1400×560** 像素 |

> 说明：任务筹备阶段曾参考 1366×768 / 1–10 张的旧口径；以 Microsoft Learn 当前文档为准，截图采用 640×480 或 1280×800、上限 6 张。

### 6.2 已制作的 v2.1.0 商店素材（2027-01-02 用 PowerShell 读取 PNG 宽高并核对）

| 文件 | 实测尺寸 | 大小（实测） | 内容 | 是否符合商店规格 |
| --- | --- | --- | --- | --- |
| `预览/1-空闲-输入框内麦克风.png` | 1280×800 | 43,500 B | 深色主题（真实 Edge + 真实 DeepSeek 页面）：输入框工具栏内嵌麦克风按钮 | 符合，可直接提审 |
| `预览/2-录音中-声波胶囊-文字实时流入.png` | 1280×800 | 38,849 B | 深色主题（真实 Edge + 真实 DeepSeek 页面录音中）：「正在听… 00:04」声波胶囊与完成/取消/设置按钮，输入框显示真实转写文字 | 符合，可直接提审 |
| `预览/3-设置面板.png` | 1280×800 | 195,315 B | 深色主题（真实 DeepSeek 页面）：右键麦克风打开的设置面板，含权限状态行与「设置页」按钮，密钥框为密码圆点 | 符合，可直接提审 |
| `预览/4-设置页-授权麦克风.png` | 1280×800 | 164,596 B | 扩展设置页：顶部「第一步：授权麦克风」已授权卡片，密钥框为密码圆点，页脚版本 v2.1.0 | 符合，可直接提审 |
| `预览/浅色-1-空闲-输入框内麦克风.png` | 1280×800 | 36,843 B | 浅色主题：输入框工具栏内嵌麦克风按钮 | 符合（1280×800） |
| `预览/浅色-2-录音中-声波胶囊-文字实时流入.png` | 1280×800 | 48,168 B | 浅色主题：声波胶囊「正在听…」，文字实时流入输入框 | 符合（1280×800） |
| `预览/浅色-3-设置面板.png` | 1280×800 | 61,028 B | 浅色主题：右键麦克风打开的设置面板（含权限状态行与「设置页」按钮） | 符合（1280×800） |
| `预览/浅色-4-设置页-授权麦克风.png` | 1280×800 | 61,222 B | 浅色主题：扩展设置页「第一步：授权麦克风」卡片（页脚显示 v2.1.0） | 符合（1280×800） |
| `预览/icon-300x300.png` | 300×300 | 37,321 B | 商店徽标（透明圆角、蓝紫渐变白色麦克风） | 符合（300×300 PNG） |

- 上述深色 4 张为 2027-01-02 在**真实桌面版 Microsoft Edge + 登录态 `https://chat.deepseek.com`** 上用解压版 `extension/`（v2.1.0）实拍，已通过《真实截图拍摄清单-v2.1.0.md》逐项验收并覆盖原 `预览/` 占位图，可直接用于 Edge 商店提审；浅色 4 张为无头 Edge + 本地模拟页面渲染的浅色主题补充预览，只作主题对照，不作为提审截图。单张均小于 1 MB；商店截图上限 6 张，提审使用深色 4 张。
- 四张实拍中的密钥输入框均为密码圆点（未点「显示」），画面无真实 AppID / APIKey / APISecret 明文、无账号名/邮箱/手机号、无历史聊天记录；场景 2 输入框文字为用户本人本次真实录音的中性日常口语转写，不涉及姓名、地点、账号或联系方式。
- 验收记录、SHA-256、环境与步骤见同目录《真实截图拍摄清单-v2.1.0.md》。
- 提审规则与自查清单见同目录《Edge加载项上架要求与提审清单-2027-01-02.md》；正式提审前的真实页面拍摄步骤见《真实截图拍摄清单-v2.1.0.md》（同目录，文件名以仓库实际产出为准）。
- 可选促销素材（440×280 小磁贴、1400×560 大磁贴）未制作，商店不强制要求。

## 7. 提交步骤（Partner Center）

1. **登录开发者中心**：打开 <https://partner.microsoft.com/dashboard/microsoftedge/overview>，使用 Microsoft 账号登录；如未注册 Edge 扩展开发者，按页面提示完成开发者注册与身份认证（注册费用与认证要求以 Partner Center 当时页面为准）。
2. **新建扩展提交**：进入 Edge 工作区（Workspace）→「Create new extension」（创建新扩展）。
3. **上传包（Packages）**：上传 `dist/deepseek-voice-input-v2.1.0.zip`；确认 zip 根目录直接是 `manifest.json`（manifest 内 name / version / permissions 与本材料一致，version 为 2.1.0，short_name 为「DeepSeek语音」，minimum_chrome_version 为 109）。
4. **Availability（可用性）**：选择上架市场与可见性，保存并继续。
5. **Properties（属性）**：类别选 Productivity；Website 填仓库 URL；Support contact 填 Issues URL；Mature content 不勾选；保存并继续。
6. **Privacy（隐私）**：填写 Single Purpose Description；逐条填写第 4 节的权限理由（storage、offscreen、alarms、麦克风权限、三条 host 权限：chat.deepseek.com、iat-api.xfyun.cn、api.github.com）；Remote code 选 No；Data usage 全部不勾选并完成三项认证；填写隐私政策 URL（`https://github.com/gideonwj/deepseek-voice-input/blob/main/PRIVACY.md`，以远端 `main` 线上版本为准）。
7. **Store listings（商店一览）**：添加中文（简体）与 English (United States)；逐语言填写产品名称、简短描述、详细描述，上传 `预览/icon-300x300.png` 徽标与 `预览/` 四张 1280×800 截图，填搜索关键词；保存草稿。
8. **提交审核**：在 Store listings / Submit 页面填写 Notes for certification（见第 8 节），点击 Publish / Submit 提交。审核结果与时长由 Microsoft 决定，期间不要对外声称「已上架」。

## 8. 审核备注（Notes for certification，<2000 字符，顾客不可见）

**English:**

> This extension has a single purpose: add speech-to-text input to the DeepSeek web app at chat.deepseek.com.
>
> **First-run microphone permission (important):** the microphone is captured in an MV3 offscreen document, which cannot show a permission prompt. So after installing, first open the extension's options page (click the extension icon), click the **"Authorize microphone"** button at the top under "Step 1: Authorize microphone" and choose **Allow** in the prompt (one time only). Then enter your own iFlytek (Xunfei) Open Platform credentials (AppID, APIKey, APISecret) for the "Voice Dictation (Streaming Edition)" service and click "Test connection". No developer test account or secret is provided; the extension cannot transcribe audio without the reviewer's own iFlytek credentials. If you click the in-page microphone on chat.deepseek.com before authorizing, the extension shows guidance and opens the options page automatically.
>
> The extension runs only on chat.deepseek.com and connects to wss://iat-api.xfyun.cn/v2/iat for dictation. An optional daily update check contacts api.github.com at most once a day (plus a first check after install/startup or a manual "Check now") to compare the public repository version and commit; it sends no keys, audio, or chat content and can be disabled in settings. It uses Manifest V3, contains no remote code, no eval, no analytics and no advertising. Credentials and preferences are stored locally as plaintext JSON in chrome.storage.local (not encrypted, not in a system keychain) and are never uploaded. The microphone is accessed only while the user actively records; audio is never persisted (only buffered in memory for the current transcription). The permission can be revoked in edge://settings/content/microphone. Privacy policy: https://github.com/gideonwj/deepseek-voice-input/blob/main/PRIVACY.md
>
> Support: https://github.com/gideonwj/deepseek-voice-input/issues

**中文对照：**

> 本扩展单一用途：为 chat.deepseek.com 的 DeepSeek 网页版增加语音转文字输入。
> 测试方式：安装扩展后先打开扩展设置页（点工具栏扩展图标），在顶部「第一步：授权麦克风」卡片点「授权麦克风」并在弹出提示里选「允许」（只需一次；麦克风采集在 MV3 offscreen 文档中完成，离屏文档无法弹权限提示，因此需在可见的扩展设置页授权）；再填入审核员本人的讯飞开放平台凭证（AppID、APIKey、APISecret，对应「语音听写（流式版）」服务），点「测试连接」。开发者不提供测试账号或密钥；没有本人讯飞凭证时扩展无法转写。若未授权就在 chat.deepseek.com 点页面内麦克风，扩展会给出引导并自动打开设置页。
> 扩展仅在 chat.deepseek.com 运行，语音识别连接 wss://iat-api.xfyun.cn/v2/iat。可选的每日更新检查最多每日访问一次 api.github.com（另在安装 / 启动后或手动「立即检查」时触发），仅比对公开仓库版本与提交，不发送密钥、音频或聊天内容，可在设置中关闭。Manifest V3，无远程代码、无 eval、无统计、无广告；凭证与偏好以明文 JSON 存本机 chrome.storage.local（未加密、未接系统钥匙串），不上传；麦克风仅在用户主动录音时访问，音频不持久化保存（仅内存暂存用于本次转写）；可在 edge://settings/content/microphone 撤销麦克风权限。

## 9. 提交前检查清单

- [x] `extension/` 源码与 `dist/deepseek-voice-input-v2.1.0.zip` 一致（`测试/verify-pack.mjs` 统一版本号门禁逐文件比对 + SHA256 核对通过）；解压后 zip 根目录即 `manifest.json`；zip 根目录除运行文件外纳入 `LICENSE`、`LICENSE-DOCS.md`、`NOTICE.md` 三个许可文件（`verify-pack.mjs` 校验）。
- [x] manifest 中 name 为「DeepSeek 语音输入」、short_name 为「DeepSeek语音」、version 为 `2.1.0`、minimum_chrome_version 为 `109`；permissions 仅 `storage`、`offscreen`、`alarms`；host_permissions 仅 `https://chat.deepseek.com/*`、`https://iat-api.xfyun.cn/*`、`https://api.github.com/*`；content script 仅匹配 `https://chat.deepseek.com/*`；仅保留 options_ui（无冗余 options_page）。
- [x] 全新安装首次打开设置页有「第一步：授权麦克风」卡片、状态徽标与授权按钮；未授权时点麦克风有专门引导并打开设置页；右键设置面板有权限状态行与「去授权 / 设置页」按钮（已通过本地自动化 e2e 验证；v1.1.0 时期的真实 Edge 真机复测为历史记录，非 v2.1.0 复测）。
- [x] v2.1.0 已在真实 Edge 完成人工真机复测（录音、文字实时流入、完成定稿、右键设置面板、授权麦克风）；自动化基线：无头 Edge 扩展端到端 108 项、扩展单元测试 44 项全部通过；真实 DeepSeek 页面四张实拍已验收并替换 `预览/` 深色 4 张（见《真实截图拍摄清单-v2.1.0.md》）。
- [x] manifest `description`（商店只读的简短描述）已与第 2 节中文简短描述逐字一致；若日后改文案，改 manifest 后重新打包。
- [x] 包内无远程脚本、无外部 CDN 引用、无 eval / 远程 Wasm。
- [x] 本机 Edge 开发人员模式实测通过（v1.1.0 时期历史记录）：加载扩展 → 填密钥 → 测试连接 → 录音 → 文字流入 → 完成定稿；取消 / Esc 还原正常；自动发送开关可用。
- [x] 徽标 300×300 PNG 已制作（`预览/icon-300x300.png`）；截图规格为 1280×800 PNG：`预览/` 深色 4 张为真实 Edge + 真实 DeepSeek 页面实拍（43,500 / 38,849 / 195,315 / 164,596 B，可直接提审），浅色 4 张为本地渲染的浅色主题补充预览（不用于提审）；单张均小于 1 MB，图片无真实密钥、账号与隐私内容。
- [x] 隐私政策与权限理由已写明密钥明文 JSON 存储、可读主体（同账户本机程序 / 脚本）与使用建议（专用设备、离席锁屏、定期轮换）。
- [x] 隐私政策 URL 可公开访问：`https://github.com/gideonwj/deepseek-voice-input/blob/main/PRIVACY.md`（代码已推送至 GitHub `main`；提审前复核线上版本号 v2.1.0、生效日期 2027-01-02 与本地一致）。
- [ ] 商店一览双语填写完整：名称、简短描述、详细描述、徽标、截图、类别、搜索词。
- [ ] Privacy 页面：单一目的说明、七条权限理由（storage / offscreen / alarms / 麦克风权限 / 三条 host：chat.deepseek.com、iat-api.xfyun.cn、api.github.com）、Remote code = No、数据类别全不勾选、三项认证声明、隐私政策 URL。
- [ ] 一览文案不含 DeepSeek / 讯飞商标侵权表述，保留「非官方出品」免责说明；不出现「已上架 / 已审核通过」字样。
- [ ] 提交前在 Partner Center 预览各语言页面，确认描述、徽标、截图展示正常。

<h1 align="center">PS：我愛张芸菲 ❤️</h1>
