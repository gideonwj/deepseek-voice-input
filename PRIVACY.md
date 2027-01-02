# 隐私政策 / Privacy Policy

**生效日期 / Effective date：** 2027-01-02

## 中文版

本隐私政策适用于「DeepSeek 语音输入」浏览器扩展（Manifest V3，v2.1.0）及其对应的 Tampermonkey 油猴脚本版本（v2.1.0，两者统一版本号，两端为独立实现）。

### 1. 我们不收集个人数据

本扩展与脚本不收集、不存储、不上传任何可识别个人身份的信息，包括但不限于姓名、账号、联系方式、对话记录、网页浏览历史、设备标识或定位信息。产品内**没有**遥测、统计上报、广告 SDK 或第三方分析服务。

### 2. 本机保存的数据

你在设置页主动填写的讯飞开放平台凭证（AppID、APIKey、APISecret）与偏好设置（识别语言、静音自动结束时长、自动发送开关、主题档位、更新检查开关、已忽略提交记录），仅保存在你本机浏览器的本地存储中：

- 扩展版：`chrome.storage.local`；
- 油猴脚本版：优先写入 `GM_setValue`（脚本管理器未提供该接口时，退回页面源 `localStorage`）。

**明文存储风险（请务必知悉）：** 上述凭证以**明文 JSON** 落盘，**未做加密、未接入系统钥匙串，也未做混淆**。同一操作系统账户下运行的其他程序、浏览器扩展或脚本，以及能访问该用户浏览器配置目录 / 页面同源存储的人均可读取落盘内容；这些数据不会同步到云端，也不会被本项目的开发者读取或转发到任何第三方服务器。请仅在个人专用设备上保存密钥，离席锁屏，定期在讯飞控制台轮换 APIKey / APISecret，不要在公共 / 共享电脑上填写或保存。

设置面板的三项密钥输入框默认均为 `password` 类型（不回显），带「显示 / 隐藏」切换；关闭或保存面板后输入框重置为隐藏。

### 3. 麦克风音频的处理

只有在你**主动点击麦克风按钮**开始录音时，产品才会采集麦克风音频，并将音频流直接发送到科大讯飞听写接口 `wss://iat-api.xfyun.cn/v2/iat`，用于语音转文字。产品**不持久化保存**任何录音文件或音频数据；为完成本次流式转写，音频只在本机内存中暂存（等待发送的 PCM 缓冲，且仅在用户授权录音后创建），会话结束、取消或关闭页面时立即释放。除此之外，产品不读取、不录制你的麦克风音频，开发者不接收也不存储任何录音文件或语音内容。

页面加载或输入框聚焦时，扩展会预热后台服务进程与离屏文档，但不会访问麦克风、不会采集音频；除第 3.5 节所述可选的每日更新检查外，不会发起其他网络请求。

音频在本机经 AudioWorklet 分帧处理（16 kHz / 16 bit / 单声道，每帧 1280 字节 / 40 ms），输出保持静音、不回放。音频转写结果仅写入你当前打开的 DeepSeek 网页版输入框，由你自行决定是否发送。

#### 3.5 可选的每日更新检查

产品提供一项可选的每日更新检查，用于比对本项目 GitHub 公开仓库 `main` 分支的最新版本与提交：

- **目的**：仅比较远端版本号与最新提交摘要 / URL，判断是否有新版本或新提交；不下载、不执行任何远程代码，页面上只显示版本、提交摘要与仓库链接。
- **频率**：开启后最多每日访问一次 `api.github.com`。扩展版由 `chrome.alarms` 每 24 小时触发，安装（`onInstalled`）/ 浏览器启动（`onStartup`）后做一次首次检查；油猴版在打开页面时按 24 小时节流触发。你也可以点「立即检查」手动触发一次。
- **发送内容**：请求不包含你的讯飞密钥、麦克风音频、聊天内容或其他个人数据；仅为访问 GitHub 公开 API 的常规 HTTPS 请求，其中附带的 IP、User-Agent 等网络元数据由 GitHub 按其自身隐私政策处理。
- **失败处理**：网络请求失败或解析失败时静默跳过，不影响语音输入功能。
- **控制方式**：更新检查默认可在设置中关闭；关闭后不再访问 `api.github.com`，相关开关与已忽略提交记录仍保存在本机。可随时在扩展设置页 / 油猴设置面板重新勾选「启用每日更新检查」恢复。

> 说明：仓库代码已推送至 GitHub `main`；上述更新检查通过 GitHub 公开 API 读取远端 `main` 的版本号与最新提交摘要做比对。

### 4. 权限用途

#### 4.1 浏览器扩展（Manifest V3）

| 权限 | 用途 |
| --- | --- |
| `storage` | 在本机保存你填写的密钥与偏好设置（含主题档位、更新检查开关、已忽略提交记录）。 |
| `offscreen` | 在后台 offscreen 文档中采集麦克风音频以适配 Manifest V3；不用于截图、录屏或读取其他页面内容。 |
| `alarms` | 仅用于可选的每日更新检查：后台 `chrome.alarms` 每 24 小时（1440 分钟）触发一次；安装 / 启动后做首次检查。不用于录音或其他定时任务。 |
| 麦克风权限（扩展源 `chrome-extension://<扩展ID>`） | 仅在你主动录音时采集音频。扩展首次安装后需在设置页（options.html）点「授权麦克风」并允许一次，之后 DeepSeek 页面的麦克风才能录音；可随时在 `edge://settings/content/microphone`（Chrome：`chrome://settings/content/microphone`）的“允许使用麦克风”里移除本扩展来撤销。 |
| `https://chat.deepseek.com/*` | 仅在 DeepSeek 网页版注入按钮并把识别文字写回输入框。 |
| `https://iat-api.xfyun.cn/*` | 仅与讯飞听写接口建立鉴权 WebSocket，传输音频与识别结果。 |
| `https://api.github.com/*` | 仅用于可选的每日更新检查：读取 GitHub 公开仓库 `main` 的最新提交与版本号做比对；不下载、不执行远程代码。 |

#### 4.2 Tampermonkey 油猴脚本

| 元数据 | 用途 |
| --- | --- |
| `@match https://chat.deepseek.com/*` | 脚本仅在 DeepSeek 网页版运行。 |
| `@grant GM_getValue` / `GM_setValue` | 配置与更新状态优先读写 Tampermonkey 存储；管理器未提供时退回页面源 `localStorage`。 |
| `@grant GM_registerMenuCommand` | 在脚本管理器菜单注册设置入口。 |
| `@grant GM_xmlhttpRequest` | 仅用于可选的每日更新检查，跨域请求 GitHub 公开 API。 |
| `@grant unsafeWindow` | 仅把自检入口暴露到页面控制台，不向页面回传密钥明文。 |
| `@connect iat-api.xfyun.cn` | 仅与讯飞听写接口建立鉴权 WebSocket。 |
| `@connect api.github.com` | 仅用于可选的每日更新检查；未使用 `@connect *`。 |
| `@run-at document-idle` / `@noframes` | DOM 就绪后挂载；不在 iframe 内运行。 |

### 5. 数据的删除与撤销

- **删除本机数据**：卸载扩展（或删除油猴脚本）后，保存在本机的密钥与偏好设置一并清除；也可以在设置页手动清空填写的密钥。
- **撤销麦克风权限（扩展版）**：麦克风权限归属于本扩展自身（`chrome-extension://<扩展ID>`），而不是 `chat.deepseek.com` 站点。打开 `edge://settings/content/microphone`（Chrome：`chrome://settings/content/microphone`），在“允许使用麦克风 / Allow”列表里找到本扩展并移除（或改为阻止）。撤销后录音会提示需要重新到设置页点「授权麦克风」。
- **停止使用**：停用或卸载扩展、删除油猴脚本即停止全部相关数据处理。

### 6. 第三方服务

识别功能由科大讯飞「语音听写（流式版）」提供。音频与识别文字发往讯飞接口时，受讯飞开放平台服务条款与隐私政策约束；本项目不控制讯飞侧的数据处理。开启更新检查后，产品会访问 GitHub 公开 API（`api.github.com`）读取本项目仓库 `main` 的版本与提交，该访问受 GitHub 服务条款与隐私政策约束；关闭更新检查后不再访问。

### 7. 联系我们

如有隐私相关问题，请到仓库 Issues 区提交反馈：
<https://github.com/gideonwj/deepseek-voice-input/issues>

项目整体定位、审核整改对照与测试体系见根目录 `项目说明-审核与实现逻辑.md`；仓库总览与发布流程见 `docs/项目总说明.md`。

---

## English Version

This privacy policy applies to the "DeepSeek Voice Input" browser extension (Manifest V3, v2.1.0) and its Tampermonkey userscript counterpart (v2.1.0, unified version number; the two are independently implemented).

### 1. We do not collect personal data

This product does not collect, store, or upload any personally identifiable information, including but not limited to your name, accounts, contact details, chat messages, browsing history, device identifiers, or location. It contains **no** telemetry, usage reporting, advertising SDK, or third-party analytics service.

### 2. Data kept on your device

The iFlytek (Xunfei) Open Platform credentials you enter in the settings (AppID, APIKey, APISecret) and your preferences (recognition language, silence auto-stop duration, auto-send toggle, theme mode, update-check toggle, and ignored-commit records) are stored only in the local storage of your own browser:

- Extension: `chrome.storage.local`;
- Userscript: `GM_setValue` first; if the userscript manager does not provide it, it falls back to page-origin `localStorage`.

**Plaintext storage risk (please read carefully):** the credentials are persisted as **plaintext JSON** — **not encrypted, not stored in a system keychain, and not obfuscated**. Other programs, browser extensions or scripts running under the same OS account, as well as anyone who can access your browser profile directory or page-origin storage, can read the persisted values. This data is not synced to the cloud and is never read or forwarded by the developer to any third-party server. Please save keys only on a personal dedicated device, lock the screen when you step away, rotate your APIKey / APISecret in the iFlytek console periodically, and never enter or save them on a public / shared computer.

The three credential fields in the settings panel are `password` inputs by default (masked), with a show / hide toggle; they reset to masked after the panel is closed or saved.

### 3. How microphone audio is handled

The product accesses the microphone **only when you click the microphone button to start recording**. The audio stream is sent directly to the iFlytek dictation endpoint `wss://iat-api.xfyun.cn/v2/iat` for speech-to-text. It **never persists** any audio recording: to perform the streaming transcription, audio is buffered only in local memory (PCM frames waiting to be sent, created only after you grant microphone access) and is released immediately when the session ends, is cancelled, or the page is closed. At all other times it does not read or record your microphone audio; the developer receives and stores neither audio recordings nor voice content.

When a page loads or the input box gains focus, the extension pre-warms its background service worker and offscreen document, but it does not access the microphone or capture audio. Apart from the optional daily update check described in Section 3.5, it makes no other network request.

Audio is framed locally by an AudioWorklet (16 kHz / 16 bit / mono, 1280-byte frame / 40 ms); the output stays muted and is not played back. Transcribed text is written only into the input box of the DeepSeek web page you currently have open, and you decide whether to send it.

#### 3.5 Optional daily update check

The product provides an optional daily update check that compares the latest version and commits on the `main` branch of this project's public GitHub repository:

- **Purpose**: it only compares the remote version number and the latest commit summary / URL to determine whether a new version or commit exists. It does not download or execute any remote code; the page shows only the version, commit summary, and repository link.
- **Frequency**: when enabled, it accesses `api.github.com` at most once per day. In the extension, a background `chrome.alarms` triggers every 24 hours, with a first check after installation (`onInstalled`) and browser startup (`onStartup`); the userscript triggers on page open under a 24-hour throttle. You can also click "Check now" to trigger one manual check.
- **Data sent**: the request does not include your iFlytek keys, microphone audio, chat messages, or other personal data. It is a regular HTTPS request to a public GitHub API; network metadata such as IP address and User-Agent is handled by GitHub under its own privacy policy.
- **Failure handling**: a failed or unparseable network request is skipped silently and does not affect the voice input feature.
- **Control**: the update check can be turned off in settings; when off, it no longer accesses `api.github.com`, while the toggle state and ignored-commit records stay on your device. You can re-enable "Enable daily update check" at any time in the extension options page or the userscript settings panel.

> Note: the code has been pushed to GitHub `main`; the update check compares the version and latest commit summary on the remote `main` via the public GitHub API.

### 4. Permissions and their uses

#### 4.1 Browser extension (Manifest V3)

| Permission | Purpose |
| --- | --- |
| `storage` | Save your entered credentials and preferences locally on your device (including theme mode, update-check toggle, and ignored-commit records). |
| `offscreen` | Capture microphone audio in a background offscreen document to comply with Manifest V3; it is not used for screenshots, screen recording, or reading other pages. |
| `alarms` | Used only for the optional daily update check: a background `chrome.alarms` triggers once every 24 hours (1440 minutes), with a first check after installation / startup. It is not used for recording or any other scheduled task. |
| Microphone access (extension origin `chrome-extension://<extension ID>`) | Collect audio only while you actively record. After installation, you must open the settings page (options.html), click "Authorize microphone" and allow once before the microphone on the DeepSeek page can record. You can revoke it at any time in `edge://settings/content/microphone` (Chrome: `chrome://settings/content/microphone`) by removing this extension from the "Allow" list. |
| `https://chat.deepseek.com/*` | Inject the button and write transcribed text back into the DeepSeek web page only. |
| `https://iat-api.xfyun.cn/*` | Establish an authenticated WebSocket with the iFlytek dictation endpoint to transmit audio and results. |
| `https://api.github.com/*` | Used only for the optional daily update check: it reads the latest commit and version from this project's public GitHub repository `main` for comparison; it does not download or execute remote code. |

#### 4.2 Tampermonkey userscript

| Metadata | Purpose |
| --- | --- |
| `@match https://chat.deepseek.com/*` | The script runs only on the DeepSeek web page. |
| `@grant GM_getValue` / `GM_setValue` | Read and write configuration and update state in Tampermonkey storage first; falls back to page-origin `localStorage` when the manager does not provide it. |
| `@grant GM_registerMenuCommand` | Register the settings entry in the userscript manager menu. |
| `@grant GM_xmlhttpRequest` | Used only for the optional daily update check, making cross-origin requests to the public GitHub API. |
| `@grant unsafeWindow` | Expose self-check entry points to the page console only; it never returns plaintext keys to the page. |
| `@connect iat-api.xfyun.cn` | Establish an authenticated WebSocket only with the iFlytek dictation endpoint. |
| `@connect api.github.com` | Used only for the optional daily update check; `@connect *` is not used. |
| `@run-at document-idle` / `@noframes` | Mount after the DOM is ready; do not run inside iframes. |

### 5. Deleting your data and revoking consent

- **Delete local data**: Uninstalling the extension (or deleting the userscript) removes the locally stored credentials and preferences. You can also clear the entered keys manually on the settings page.
- **Revoke microphone access (extension)**: Microphone access belongs to the extension itself (`chrome-extension://<extension ID>`), not to the `chat.deepseek.com` site. Open `edge://settings/content/microphone` (Chrome: `chrome://settings/content/microphone`) and remove (or block) this extension in the "Allow" list. After revocation, recording will ask you to click "Authorize microphone" on the settings page again.
- **Stop processing**: Disabling or uninstalling the extension, or deleting the userscript, stops all related data processing.

### 6. Third-party services

Speech recognition is provided by iFlytek "Voice Dictation (Streaming Edition)". Audio and transcript text sent to iFlytek's endpoint are governed by iFlytek Open Platform terms and privacy policy; this project has no control over data handling on iFlytek's side. When the update check is enabled, it accesses the public GitHub API (`api.github.com`) to read versions and commits from this project repository `main`; this access is governed by GitHub's terms and privacy policy, and stops once the update check is disabled.

### 7. Contact

For privacy questions, please open an issue in the repository:
<https://github.com/gideonwj/deepseek-voice-input/issues>

For the overall project positioning, audit-to-fix traceability, and testing overview, see `项目说明-审核与实现逻辑.md` in the repository root; for the repository overview and release process, see `docs/项目总说明.md`.
