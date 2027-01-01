# 隐私政策 / Privacy Policy

**生效日期 / Effective date：** 2027-01-02

## 中文版

本隐私政策适用于「DeepSeek 语音输入」浏览器扩展（Manifest V3，v2.1.0）及其对应的 Tampermonkey 油猴脚本版本（v2.1.0，两者统一版本号）。

### 1. 我们不收集个人数据

本扩展不收集、不存储、不上传任何可识别个人身份的信息，包括但不限于姓名、账号、联系方式、对话记录、网页浏览历史、设备标识或定位信息。扩展内**没有**遥测、统计上报、广告 SDK 或第三方分析服务。

### 2. 本机保存的数据

你在设置页主动填写的讯飞开放平台凭证（AppID、APIKey、APISecret）与偏好设置（识别语言、静音自动结束时长、自动发送开关），仅保存在你本机浏览器的本地存储中：

- 扩展版：`chrome.storage.local`；
- 油猴脚本版：优先写入 `GM_setValue`（脚本管理器未提供该接口时，退回页面源 `localStorage`）。

**明文存储风险（请务必知悉）：** 上述凭证以**明文 JSON** 落盘，**未做加密、未接入系统钥匙串，也未做混淆**。同一操作系统账户下运行的其他程序、浏览器扩展或脚本，以及能访问该用户浏览器配置目录 / 页面同源存储的人均可读取落盘内容；这些数据不会同步到云端，也不会被本扩展的开发者读取或转发到任何第三方服务器。请仅在个人专用设备上保存密钥，离席锁屏，定期在讯飞控制台轮换 APIKey / APISecret，不要在公共 / 共享电脑上填写或保存。

设置面板的三项密钥输入框默认均为 `password` 类型（不回显），带「显示 / 隐藏」切换；关闭或保存面板后输入框重置为隐藏。

### 3. 麦克风音频的处理

只有在你**主动点击麦克风按钮**开始录音时，扩展才会采集麦克风音频，并将音频流直接发送到科大讯飞听写接口 `wss://iat-api.xfyun.cn/v2/iat`，用于语音转文字。扩展**不持久化保存**任何录音文件或音频数据；为完成本次流式转写，音频只在本机内存中暂存（等待发送的 PCM 缓冲，且仅在用户授权录音后创建），会话结束、取消或关闭页面时立即释放。除此之外，扩展不读取、不录制你的麦克风音频，开发者不接收也不存储任何录音文件或语音内容。

页面加载或输入框聚焦时，扩展会预热后台服务进程与离屏文档，但不会访问麦克风、不会采集音频、也不会发起任何网络请求。

音频转写结果仅写入你当前打开的 DeepSeek 网页版输入框，由你自行决定是否发送。

### 4. 权限用途

| 权限 | 用途 |
| --- | --- |
| `storage` | 在本机保存你填写的密钥与偏好设置。 |
| `offscreen` | 在后台 offscreen 文档中采集麦克风音频以适配 Manifest V3；不用于截图、录屏或读取其他页面内容。 |
| 麦克风权限（扩展源 `chrome-extension://<扩展ID>`） | 仅在你主动录音时采集音频。扩展首次安装后需在设置页（options.html）点「授权麦克风」并允许一次，之后 DeepSeek 页面的麦克风才能录音；可随时在 `edge://settings/content/microphone`（Chrome：`chrome://settings/content/microphone`）的“允许使用麦克风”里移除本扩展来撤销。 |
| `https://chat.deepseek.com/*` | 仅在 DeepSeek 网页版注入按钮并把识别文字写回输入框。 |
| `https://iat-api.xfyun.cn/*` | 仅与讯飞听写接口建立鉴权 WebSocket，传输音频与识别结果。 |

### 5. 数据的删除与撤销

- **删除本机数据**：卸载扩展（或删除油猴脚本）后，保存在本机的密钥与偏好设置一并清除；也可以在设置页手动清空填写的密钥。
- **撤销麦克风权限**：麦克风权限归属于本扩展自身（`chrome-extension://<扩展ID>`），而不是 `chat.deepseek.com` 站点。打开 `edge://settings/content/microphone`（Chrome：`chrome://settings/content/microphone`），在“允许使用麦克风 / Allow”列表里找到本扩展并移除（或改为阻止）；也可以在地址栏左侧站点图标 → 麦克风权限里把本扩展改为阻止。撤销后录音会提示需要重新到设置页点「授权麦克风」。
- **停止使用**：停用或卸载扩展即停止全部相关数据处理。

### 6. 第三方服务

识别功能由科大讯飞「语音听写（流式版）」提供。音频与识别文字发往讯飞接口时，受讯飞开放平台服务条款与隐私政策约束；本扩展不控制讯飞侧的数据处理。

### 7. 联系我们

如有隐私相关问题，请到仓库 Issues 区提交反馈：
<https://github.com/gideonwj/deepseek-voice-input/issues>

---

## English Version

This privacy policy applies to the "DeepSeek Voice Input" browser extension (Manifest V3, v2.1.0) and its Tampermonkey userscript counterpart (v2.1.0, unified version number for both).

### 1. We do not collect personal data

This extension does not collect, store, or upload any personally identifiable information, including but not limited to your name, accounts, contact details, chat messages, browsing history, device identifiers, or location. The extension contains **no** telemetry, usage reporting, advertising SDKs, or third-party analytics services.

### 2. Data kept on your device

The iFlytek (Xunfei) Open Platform credentials you enter in the settings (AppID, APIKey, APISecret) and your preferences (recognition language, silence auto-stop duration, auto-send toggle) are stored only in the local storage of your own browser:

- Extension: `chrome.storage.local`;
- Userscript: `GM_setValue` first; if the userscript manager does not provide it, it falls back to page-origin `localStorage`.

**Plaintext storage risk (please read carefully):** the credentials are persisted as **plaintext JSON** — **not encrypted, not stored in a system keychain, and not obfuscated**. Other programs, browser extensions or scripts running under the same OS account, as well as anyone who can access your browser profile directory or page-origin storage, can read the persisted values. This data is not synced to the cloud and is never read or forwarded by the extension developer to any third-party server. Please save keys only on a personal dedicated device, lock the screen when you step away, rotate your APIKey / APISecret in the iFlytek console periodically, and never enter or save them on a public / shared computer.

The three credential fields in the settings panel are `password` inputs by default (masked), with a show / hide toggle; they reset to masked after the panel is closed or saved.

### 3. How microphone audio is handled

The extension accesses the microphone **only when you click the microphone button to start recording**. The audio stream is sent directly to the iFlytek dictation endpoint `wss://iat-api.xfyun.cn/v2/iat` for speech-to-text. The extension **never persists** any audio recording: to perform the streaming transcription, audio is buffered only in local memory (PCM frames waiting to be sent, created only after you grant microphone access) and is released immediately when the session ends, is cancelled, or the page is closed. At all other times the extension does not read or record your microphone audio; the developer receives and stores neither audio recordings nor voice content.

When a page loads or the input box gains focus, the extension pre-warms its background service worker and offscreen document, but it does not access the microphone, capture audio, or make any network request.

Transcribed text is written only into the input box of the DeepSeek web page you currently have open, and you decide whether to send it.

### 4. Why each permission is used

| Permission | Purpose |
| --- | --- |
| `storage` | Save your entered credentials and preferences locally on your device. |
| `offscreen` | Capture microphone audio in a background offscreen document to comply with Manifest V3; it is not used for screenshots, screen recording, or reading other pages. |
| Microphone access (extension origin `chrome-extension://<extension ID>`) | Collect audio only while you actively record. After installation, you must open the settings page (options.html), click "Authorize microphone" and allow once before the microphone on the DeepSeek page can record. You can revoke it at any time in `edge://settings/content/microphone` (Chrome: `chrome://settings/content/microphone`) by removing this extension from the "Allow" list. |
| `https://chat.deepseek.com/*` | Inject the button and write transcribed text back into the DeepSeek web page only. |
| `https://iat-api.xfyun.cn/*` | Establish an authenticated WebSocket with the iFlytek dictation endpoint to transmit audio and results. |

### 5. Deleting your data and revoking consent

- **Delete local data**: Uninstalling the extension (or deleting the userscript) removes the locally stored credentials and preferences. You can also clear the entered keys manually on the settings page.
- **Revoke microphone access**: Microphone access belongs to the extension itself (`chrome-extension://<extension ID>`), not to the `chat.deepseek.com` site. Open `edge://settings/content/microphone` (Chrome: `chrome://settings/content/microphone`) and remove (or block) this extension in the "Allow" list; alternatively use the site icon in the address bar → microphone → block this extension. After revocation, recording will ask you to click "Authorize microphone" on the settings page again.
- **Stop processing**: Disabling or uninstalling the extension stops all related data processing.

### 6. Third-party services

Speech recognition is provided by iFlytek "Voice Dictation (Streaming Edition)". Audio and transcript text sent to iFlytek's endpoint are governed by iFlytek Open Platform terms and privacy policy; this extension has no control over data handling on iFlytek's side.

### 7. Contact

For privacy questions, please open an issue in the repository:
<https://github.com/gideonwj/deepseek-voice-input/issues>

<h1 align="center">PS：我愛张芸菲 ❤️</h1>
