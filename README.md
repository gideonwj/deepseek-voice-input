<p align="center">
  <img src="预览/icon-300x300.png" width="104" height="104" alt="DeepSeek 语音输入图标">
</p>

<h1 align="center">DeepSeek 语音输入</h1>

<p align="center"><b>在 DeepSeek 网页版输入框里直接说话，讯飞实时把文字流进来。</b></p>

<p align="center">
  <img src="https://img.shields.io/badge/version-v2.1.0-4d6bfe?style=flat-square" alt="version v2.1.0">
  <img src="https://img.shields.io/badge/Manifest-V3-2ea44f?style=flat-square" alt="Manifest V3">
  <img src="https://img.shields.io/badge/Edge%20%7C%20Chrome-supported-0ea5e9?style=flat-square" alt="Edge / Chrome">
  <a href="LICENSE"><img src="https://img.shields.io/badge/Code%20License-Apache--2.0-blue?style=flat-square" alt="Code License Apache-2.0"></a>
  <a href="LICENSE-DOCS.md"><img src="https://img.shields.io/badge/Docs%20%26%20Media-CC%20BY%204.0-f59e0b?style=flat-square" alt="Docs & Media License CC BY 4.0"></a>
</p>

<p align="center">
  <a href="https://github.com/gideonwj/deepseek-voice-input/raw/main/dist/deepseek-voice-input-v2.1.0.zip"><b>⬇ 下载扩展 v2.1.0</b></a>
  &nbsp;·&nbsp;
  <a href="#安装方式"><b>安装方式</b></a>
  &nbsp;·&nbsp;
  <a href="#界面预览"><b>界面预览</b></a>
  &nbsp;·&nbsp;
  <a href="PRIVACY.md"><b>隐私政策</b></a>
  &nbsp;·&nbsp;
  <a href="CHANGELOG.md"><b>更新日志</b></a>
  &nbsp;·&nbsp;
  <a href="LICENSE"><b>许可证</b></a>
</p>

---

在 [DeepSeek 网页版](https://chat.deepseek.com/) 的输入框里内嵌一个麦克风按钮，调用科大讯飞「语音听写（流式版）」把你说的话 **实时转成文字并流入输入框**，说完可以改完再发送；支持完成 / 取消 / 快捷键 / 静音自动结束。密钥仅保存在本机浏览器本地存储（明文 JSON、未加密，风险与建议见 [PRIVACY.md](PRIVACY.md)）。

- **浏览器扩展（Manifest V3，推荐）**：支持 Microsoft Edge 与 Google Chrome；带「第一步：授权麦克风」设置页卡片、页面预热提速、关页自动释放麦克风、右键面板权限状态行等能力。
- **Tampermonkey 油猴脚本（备选）**：v2.1.0，无需加载解压扩展，导入脚本即可使用。
- **隐私友好**：仅作用于 `https://chat.deepseek.com/*`；音频直连讯飞听写接口，不经过第三方中转；不收集任何个人数据，无遥测、无广告（详见 [PRIVACY.md](PRIVACY.md)）。

> **当前版本：** 扩展 v2.1.0 ｜ 油猴脚本 v2.1.0（两者统一版本号）｜ 更新时间 2027-01-02  
> **更新日志：** 见 [CHANGELOG.md](CHANGELOG.md)  
> **商店状态：** Microsoft Edge 加载项商店尚未提交 / 审核，当前请按下方「安装方式 A」加载使用。

---

## 界面预览

| 空闲状态：输入框内的麦克风按钮 | 录音中：声波胶囊，文字实时流入 |
| --- | --- |
| ![空闲-输入框内麦克风](预览/1-空闲-输入框内麦克风.png) | ![录音中-声波胶囊-文字实时流入](预览/2-录音中-声波胶囊-文字实时流入.png) |
| **右键设置面板（含权限状态行）** | **设置页「第一步：授权麦克风」** |
| ![设置面板](预览/3-设置面板.png) | ![设置页-授权麦克风](预览/4-设置页-授权麦克风.png) |

<p align="center">
  <img src="预览/icon-300x300.png" width="140" height="140" alt="300×300 商店徽标">
  <br>
  <sub>商店徽标：300×300 PNG，透明圆角</sub>
</p>

> 以上 4 张截图均为 v2.1.0 在独立临时 profile + 本地模拟 DeepSeek 页面中由真实扩展界面截取，尺寸均为 **1280×800**（符合 Microsoft Edge 加载项商店截图规格，单张均小于 100 KB），示例密钥为演示占位值，不含真实账号或密钥。可使用 `测试/ext-screenshot.mjs` 重新生成。

---

## 功能特性

- **内嵌麦克风按钮**：麦克风图标直接出现在 DeepSeek 输入框工具栏内，和页面深色主题风格一致，不是悬浮球。
- **边听边上字**：讯飞每返回一段识别结果，文字就实时写回输入框，接着光标位置排版，原有文字保留。
- **动态修正最终文本**：中文（zh_cn）听写首帧按官方协议携带 `dwa:"wpgs"`，按返回的 `pgs`（apd/rpl）与 `rg` 闭区间做替换 / 回填，最终文本以服务端动态修正为准；英文（en_us）不携带该参数。
- **暗色声波胶囊**：录音时输入框上方悬浮声波胶囊，显示「正在听…」、计时、声波动画，以及完成 / 取消 / 设置按钮。
- **多种结束方式**：点「✓ 完成」、再点一次麦克风、按 `Alt+M`，或静音后自动结束；识别定稿留在输入框，**不会自动发送**。
- **可取消还原**：说话途中点「✕」或按 `Esc`，输入框内容原样还原，不留半句话。
- **设置面板**：填写 / 修改讯飞 AppID、APIKey、APISecret，切换识别语言（中文普通话 / 英文）、静音自动结束时长、自动发送开关，并可先「测试连接」再保存。
- **首次授权引导**：安装后首次打开设置页，顶部有「第一步：授权麦克风」卡片与状态徽标，点「授权麦克风」并允许一次即可；右键麦克风打开的面板里也会显示权限状态和「去授权」按钮。
- **点开即录、尽快出字**：页面加载 / 输入框聚焦时预热后台与离屏文档（不碰麦克风）；点击麦克风后立即显示「正在听…」，麦克风采集与讯飞建连并行进行，建连期间缓存的音频在握手成功后立刻补发。
- **错误提示本地化**：讯飞错误码直接照录官方《语音听写（流式版）WebAPI 文档》错误码表原文，提示「错误描述 + 处理方式」（如 11200 总调用量超过上限、功能未授权或授权已过期；11201 日流控超限）；麦克风权限失败会给出准确的操作指引。
- **自动发送不谎报**：开启「自动发送」后会检查输入框是否真的被清空，确认发出才提示「已填入并发送」，否则如实提示「已填入输入框，请手动按回车发送」。
- **单次时长保护**：单次听写上限 60 秒，脚本在 55 秒自动收尾；关闭标签页或刷新页面时立即取消会话、释放麦克风。

---

## 安装方式

### 方式 A：浏览器扩展（推荐）

Manifest V3 扩展包，支持 Microsoft Edge 与 Google Chrome。

> **⬇ 立即下载：** [`deepseek-voice-input-v2.1.0.zip`](https://github.com/gideonwj/deepseek-voice-input/raw/main/dist/deepseek-voice-input-v2.1.0.zip)（校验值见 [`dist/SHA256.txt`](dist/SHA256.txt)；历史版本 `v1.1.0` / `v1.0.0` 仍保留在 `dist/`）

**现在即可通过开发人员模式加载解压版：**

1. 打开扩展源码目录 `extension/`（或解压 `dist/deepseek-voice-input-v2.1.0.zip`，zip 根目录即为 `manifest.json`）。
2. 在浏览器地址栏打开：
   - Edge：`edge://extensions`
   - Chrome：`chrome://extensions`
3. 打开页面右上角的「**开发人员模式**」（开发者模式）开关。
4. 点击「**加载解压缩的扩展**」，选择上面的 `extension/` 文件夹（解压 zip 后选择解压出的文件夹）。
5. 加载成功后，工具栏出现本扩展图标；点击图标即可打开设置页。

> **Microsoft Edge 加载项商店版本**：审核通过后，用户可直接在 Edge 加载项商店搜索安装。当前商店版本尚未提交 / 审核，请勿以商店链接为准。

### 方式 B：Tampermonkey 油猴脚本（备选）

1. 在浏览器安装 [Tampermonkey](https://www.tampermonkey.net/)。
2. 打开 Tampermonkey 面板 →「添加新脚本」，把仓库中的 `deepseek-voice.user.js` 全部内容粘贴进去并保存；或在 Tampermonkey 中导入该文件。
3. 脚本仅在 `https://chat.deepseek.com/*` 生效。

---

## 首次配置：获取并填写讯飞密钥

本扩展使用你自己的讯飞开放平台凭证，需要先申请：

1. 打开讯飞控制台 [语音听写（流式版）服务页](https://console.xfyun.cn/services/iat)，登录讯飞开放平台账号并完成个人实名认证。
2. 创建一个 WebAPI 应用，并在该应用中**添加「语音听写（流式版）」服务**。
3. 在应用详情页复制三个值：**AppID**、**APIKey**、**APISecret**（均为字符串，注意不要带空格）。
4. 填写位置（二选一）：
   - 点击浏览器工具栏的扩展图标，打开暗色设置页；
   - 或在 DeepSeek 页面**右键输入框里的麦克风图标**打开设置面板。
5. 把三个值粘进设置页，先点「**测试连接**」验证密钥有效，通过后再点「**保存**」。保存后已打开的 DeepSeek 页面即时生效，无需刷新。

**计费与额度（以讯飞控制台实时公示为准）：** 新开通用户每天有 500 次免费调用额度；单次听写上限 60 秒，本扩展在 55 秒自动收尾。具体剩余次数、并发限制与收费标准以讯飞控制台为准。

**密钥存储（请注意明文风险）：** 三项密钥仅保存在本机浏览器本地存储——扩展版写入 `chrome.storage.local`，油猴脚本版优先写入 `GM_setValue`（脚本管理器未提供该接口时退回页面源 `localStorage`）；**以明文 JSON 存储，未加密、未接入系统钥匙串，也未做混淆**。同一操作系统账户下运行的其他程序、浏览器扩展、脚本，或能访问该用户浏览器配置目录 / 页面同源存储的人均可读取落盘内容；密钥不会上传到本扩展开发者的任何服务器，也不会写入仓库文件。请仅在个人专用设备上保存密钥，离席锁屏，定期在讯飞控制台轮换 APIKey / APISecret，勿在公共 / 共享电脑上填写保存。扩展版与油猴版设置面板的三项密钥输入框默认均为 `password` 类型（不回显），带「显示 / 隐藏」切换，关闭或保存面板后重置为隐藏。

---

## 怎么用

1. 打开 <https://chat.deepseek.com/>，输入框工具栏内出现麦克风按钮（悬停提示「DeepSeek 语音输入」）。
2. **首次使用先授权麦克风（只需一次）**：点击浏览器工具栏的扩展图标打开设置页，在顶部「第一步：授权麦克风」卡片点「**授权麦克风**」，在浏览器弹出的提示里选「**允许**」。授权归属本扩展（`chrome-extension://<扩展ID>`）；浏览器要求先在可见的扩展页面完成这一步，之后 DeepSeek 页面里的麦克风才能直接录音。授权成功后本页可关闭。
3. **点一下麦克风**（或按 `Alt+M`）：立即进入「正在听…」并出现声波胶囊，直接说话即可；如果还没授权，会弹出提示并自动打开设置页引导授权。
4. **直接说话**：识别出的文字实时流入输入框，光标跟随；你原本打好的文字会保留。
5. **结束录音**，任选其一：
   - 点胶囊里的「✓ 完成」；
   - 再点一次输入框里的麦克风；
   - 按 `Alt+M`；
   - 静音一段时间后自动结束（时长在设置里可调）。
6. 收尾完成后文字定稿留在输入框，**你可以继续修改，再按回车发送**。想说完自动发出，在设置面板勾选「识别完成后自动发送」并保存；扩展会检查输入框是否真的被清空，没确认发出时会提示你手动回车。
7. **反悔取消**：说话途中点胶囊里的「✕」或按 `Esc`（启动 / 连接阶段再点一次麦克风也可以取消），输入框还原为说话前的内容。

---

## 权限与隐私说明

| 权限 / 主机 | 用途 |
| --- | --- |
| `storage`（`chrome.storage.local`） | 在本机保存你填写的讯飞 AppID / APIKey / APISecret 与偏好设置（识别语言、静音时长、自动发送开关）；**明文 JSON 存储、未加密、未接入系统钥匙串**，不同步到云端；同账户本机程序 / 脚本可读取落盘内容，风险与缓解建议见 [PRIVACY.md](PRIVACY.md) 第 2 节。 |
| `offscreen` | Manifest V3 的后台服务工作进程无法直接持有麦克风音频流，扩展通过 offscreen 文档在后台以 AudioWorklet（处理器名 `dsv-pcm-capture`，统一下采样帧长 1024 帧）采集麦克风 PCM 音频；不用于页面截图、录屏或读取其他页面内容。 |
| 麦克风权限（扩展源 `chrome-extension://<扩展ID>`） | 扩展首次安装后需在**设置页（options.html）点「授权麦克风」**并允许一次（浏览器不允许 offscreen 离屏文档弹权限提示）。仅在你主动点击录音时采集麦克风音频；可随时打开 `edge://settings/content/microphone`（Chrome 为 `chrome://settings/content/microphone`），在“允许使用麦克风”里移除本扩展来撤销。 |
| host：`https://chat.deepseek.com/*` | 内容脚本只在 DeepSeek 网页版注入：把麦克风按钮嵌入输入框、把识别文字写回输入框。 |
| host：`https://iat-api.xfyun.cn/*` | 仅与讯飞听写接口 `wss://iat-api.xfyun.cn/v2/iat` 建立鉴权 WebSocket，传输麦克风音频与识别结果。 |

### 隐私与安全

- 不收集姓名、账号、对话内容、录音文件等任何个人数据；无遥测、无统计、无广告。
- 密钥以明文保存在本机浏览器本地存储（未加密、未接系统钥匙串），同账户本机程序 / 脚本可读取落盘；请勿在公共 / 共享电脑保存，离席锁屏并定期轮换密钥（详见 [PRIVACY.md](PRIVACY.md) §2）。
- 麦克风音频在本机经 AudioWorklet 分帧处理（40 ms / 1280 B），输出保持静音、不回放；音频流只在录音期间直连发往讯飞听写接口用于转写，不持久化保存，仅在本机内存中暂存用于本次转写（会话结束 / 取消即释放）；开发者不接收、不存储你的音频与识别文字。
- 扩展不加载远程代码，所有逻辑在本地包内运行。
- 完整政策见 [PRIVACY.md](PRIVACY.md)。

---

## 常见问题

- **提示「11200 总调用量超过上限、功能未授权或授权已过期」**：官方错误码表给的处理方式是「查看当前套餐用量是否已到上线」。请到讯飞控制台核对当前套餐用量是否到上限、应用是否已添加「语音听写（流式版）」服务、所选语种/方言是否已授权，逐项核对后重新「测试连接」。
- **提示「11201 日流控超限」**：官方错误码表给的处理方式是「可联系商务提高每日调用次数」。
- **提示「11202 秒级流控超限」/「11203 授权过期」**：官方处理方式分别是「可联系商务提高每日调用次数」「查看当前套餐授权日期是否已到上限」。完整官方错误码表见讯飞文档：https://www.xfyun.cn/doc/asr/voicedictation/API.html#错误码 （代码内 `ERROR_TEXT` 逐条照录该表）。
- **提示「连接讯飞接口失败（握手被拒）」**：握手阶段的拒绝按讯飞官方文档「鉴权结果」排查——AppID/APIKey/APISecret 是否填错、签名参数是否按协议拼接、本机系统时间偏差是否超过 5 分钟、IP 白名单是否限制；浏览器不暴露握手失败的 HTTP 状态码，因此只给通用提示，详见讯飞官方文档的「鉴权结果」一节。
- **点麦克风提示「麦克风权限被拒绝」/ 没反应**：扩展源的麦克风权限需要先在可见的扩展页授权。点浏览器工具栏的扩展图标（或右键麦克风 → 设置 → 去授权）打开设置页，点顶部「**授权麦克风**」并在弹窗里选「允许」。如果不再弹出提示，请打开 `edge://settings/content/microphone`（Chrome：`chrome://settings/content/microphone`），在“允许使用麦克风”里允许本扩展后重试；确认扩展（油猴版确认 Tampermonkey 脚本）处于启用状态。注意：修改 `chat.deepseek.com` 的站点麦克风权限对扩展录音无效。
- **右键麦克风没弹出设置**：确认点的是输入框里的麦克风图标，不是附件或发送按钮；扩展版可直接点工具栏图标打开设置页。
- **如何暂时停用 / 卸载**：扩展在 `edge://extensions` / `chrome://extensions` 中关闭或移除；油猴版在 Tampermonkey 面板关闭或删除脚本。卸载 / 删除后，本机保存的密钥与偏好一并清除。
- **勾选了「自动发送」却提示「已填入输入框，请手动按回车发送」**：扩展先派发回车，再检查输入框是否真的被页面清空；DeepSeek 页面若未接受该按键（例如页面改版），会如实降级提示，不会谎报已发送。这时文字已在输入框里，直接按回车即可。
- **需要联网吗**：需要。识别通过讯飞云端 WebSocket 完成；不录音时不发起任何网络请求（页面加载 / 输入框聚焦只预热后台与离屏文档，不碰麦克风、不联网）。

---

## 目录结构

```
DeepSeek语音输入/
├── .github/workflows/ci.yml            # GitHub Actions CI（ubuntu 环境运行全量测试）
├── extension/                          # Manifest V3 浏览器扩展源码（manifest.json 在根）
│   └── shared/pcm-worklet.js           # AudioWorklet PCM 采集处理器（dsv-pcm-capture）
├── dist/                               # 打包产物与校验值
│   ├── deepseek-voice-input-v2.1.0.zip # 当前版本（扩展与油猴统一版本号；根目录含 LICENSE / LICENSE-DOCS.md / NOTICE.md）
│   ├── deepseek-voice-input-v1.1.0.zip # 上一版（历史留存）
│   ├── deepseek-voice-input-v1.0.0.zip # 首发版（历史留存）
│   └── SHA256.txt                      # 当前版本 zip 的 SHA-256
├── 发布资料/                           # 扩展版使用说明 / Edge 加载项上架资料 / 提审清单与真实截图拍摄清单
├── 预览/                               # v2.1.0 界面截图（4 张 1280×800）与 300×300 商店徽标
├── 测试/                               # Node 测试脚本、跨平台浏览器工具与预览截图生成脚本（单元 / 端到端 / 真机校验）
│   └── browser-utils.mjs               # 跨平台浏览器探测 / 启动工具（DSV_BROWSER）
├── deepseek-voice.user.js              # Tampermonkey 油猴脚本 v2.1.0（备选安装方式）
├── 使用说明-油猴版.md                  # 油猴版详细说明
├── README.md                           # 本文件
├── CHANGELOG.md                        # 版本更新日志
├── PRIVACY.md                          # 隐私政策（中英双语）
├── LICENSE                             # Apache License 2.0 全文（代码：extension/、deepseek-voice.user.js、测试/ 脚本）
├── LICENSE-DOCS.md                     # CC BY 4.0 适用范围与署名要求（文档与预览素材）
└── NOTICE.md                           # 分层许可说明与第三方声明
```

## 开发与测试

测试脚本位于 `测试/` 目录，需要本机装有 Node.js；脚本已改为跨平台（Windows / macOS / Linux），可用环境变量 `DSV_BROWSER` 指定浏览器可执行文件（Chromium / Chrome for Testing / Chrome / Microsoft Edge）；不设时按平台依次查找可用浏览器，Linux 下使用 Chromium / Chrome for Testing。GitHub Actions CI（`.github/workflows/ci.yml`）在 ubuntu 环境运行全量测试。

> **自动化浏览器说明：** 品牌版 Google Chrome 自 137 起默认不再支持 `--load-extension` 加载未打包扩展；自动化 E2E 请使用 Chromium / Chrome for Testing / Microsoft Edge，或通过 `DSV_BROWSER` 指定可用浏览器路径。

```powershell
# 进入测试目录，首次运行先安装依赖（ws）
cd 测试
npm install

# 语法检查（扩展 8 个 js + 油猴脚本）
node --check ../extension/background.js
node --check ../extension/offscreen.js
node --check ../extension/options.js
node --check ../extension/shared/core.js
node --check ../extension/shared/selectors.js
node --check ../extension/shared/layout.js
node --check ../extension/shared/pcm-worklet.js
node --check ../extension/content/content.js
node --check ../deepseek-voice.user.js

# 油猴脚本离线单元测试（11 项）：HMAC-SHA256 签名、鉴权 URL、重采样、PCM 编码、结果拼接、错误码映射、
# 动态修正业务参数（dwa=wpgs）与 pgs/rpl/rg 累加器、AudioWorklet 源码门禁
node unit-test.mjs

# 油猴脚本端到端测试（34 项）：无头浏览器加载 deepseek-voice.user.js + test-page.html，走本地 mock 讯飞服务
node e2e-test.mjs

# 扩展离线单元测试（35 项）：core 签名/错误归类/动态修正 + selectors 选择器策略 + layout 设备形态/锚点矩阵 + AudioWorklet 架构门禁
node ext-unit-test.mjs

# 扩展端到端测试（81 项）：无头浏览器解压加载 MV3 扩展 + 本地 mock 讯飞 WebSocket，
# 覆盖 ok / silent / error / robust（用户改字与输入框被替换）/ autosendok / autosendfail（自动发送不谎报）/
# lifecycle（pagehide 与关标签释放麦克风）/ slowhs（握手中取消清理）/ options（授权按钮 + 保存 + 测试连接 + manifest 校验）
node ext-e2e-test.mjs

# 移动端 / 平板 / 折叠屏响应式矩阵测试（58 条断言，9 档设备 + 折叠跃迁 + 软键盘可视区）
node ext-responsive-test.mjs

# 打包一致性 + 许可证一致性 + 统一版本号门禁（manifest / 白名单 / 加载顺序 / 权限基线 / 分层许可 / 版本与发行包 SHA256）
node verify-pack.mjs

# 重新打包扩展（生成 dist/deepseek-voice-input-v2.1.0.zip 并更新 dist/SHA256.txt）
pwsh -File ext-pack.ps1

# 重新生成 预览/ 中的 v2.1.0 界面截图（4 张 1280×800；独立临时 profile + 无头 Edge + 本地模拟页）
node ext-screenshot.mjs

# 真机校验（可选）：用真实讯飞密钥走同一套鉴权与分帧协议做一次真实识别
# 密钥仅经环境变量传入，不落盘；真实密钥与真实登录态只在本机或由本人执行，不上传、不进仓库
# XFY_APPID=... XFY_APIKEY=... XFY_APISECRET=... node real-xfyun-check.mjs <wav 文件> [zh_cn|en_us]
```

跨平台示例：`DSV_BROWSER=/usr/local/bin/chromium node ext-e2e-test.mjs`（`e2e-test.mjs`、`ext-responsive-test.mjs` 同理；macOS / Linux 均可通过 `DSV_BROWSER` 指定 Chromium / Chrome for Testing / Edge 路径）。

**界面刷新监听实现：** 扩展与油猴版主刷新不再使用每秒 `setInterval`，改为 `MutationObserver` + `ResizeObserver` + `IntersectionObserver` + `requestAnimationFrame` 合并刷新，并保留 5 秒低频兜底；页面隐藏时暂停，恢复可见后刷新；SPA 重挂载与内嵌按钮重挂保持有效。

## 免责声明

- 本项目**不是** DeepSeek（深度求索）官方出品，也**不是**科大讯飞官方出品；与两家公司无隶属或授权关系。
- 识别功能依赖科大讯飞「语音听写（流式版）」接口，接口使用受[讯飞开放平台服务条款](https://www.xfyun.cn/doc/asr/voicedictation/API.html)约束；DeepSeek 网页版界面可能随版本更新而变化，本扩展以页面实际 DOM 为准做适配。
- 使用者自行承担密钥保管、额度消耗与使用行为的责任。

## 许可证与声明

本项目采用**分层许可**（自 2027-01-01 起）：

| 范围 | 适用对象 | 许可 |
| --- | --- | --- |
| **代码** | `extension/**`（含 `extension/icons/**` 图标）、`deepseek-voice.user.js`、`测试/**` 下的 `.js` / `.mjs` / `.ps1` 与测试页面 `.html` | **[Apache License 2.0](LICENSE)**（SPDX：`Apache-2.0`） |
| **文档与预览素材** | `README.md`、`PRIVACY.md`、`NOTICE.md`、`LICENSE-DOCS.md`、`使用说明-油猴版.md`、`发布资料/**`、`CHANGELOG.md`、`预览/**`（含 `icon-300x300.png`） | **[CC BY 4.0](LICENSE-DOCS.md)**（SPDX：`CC-BY-4.0`） |
| **第三方商标 / 服务** | DeepSeek（深度求索）、科大讯飞（iFLYTEK）、Microsoft Edge、Google Chrome、Tampermonkey 等名称与商标 | 归各自权利人所有 |
| **测试依赖** | `测试/` 目录使用的 `ws` | MIT（仅开发测试用，不进入扩展运行包） |

- **代码（Apache-2.0）**：可商用、可修改、可再分发；须保留版权与许可声明、注明修改；贡献者授予明确的专利许可。源码文件顶部带 Apache-2.0 许可头与版权行。详见 [LICENSE](LICENSE) 与 [NOTICE.md](NOTICE.md)。
- **发行包许可文件**：`dist/deepseek-voice-input-v2.1.0.zip` 根目录除 `manifest.json` 与运行文件外，纳入 `LICENSE`、`LICENSE-DOCS.md`、`NOTICE.md` 三个许可文件（由 `测试/verify-pack.mjs` 校验）。
- **文档与预览素材（CC BY 4.0）**：可复制、转载、改编与商用；须署名 **Gideon Wang（gideonwj）**、附[原仓库链接](https://github.com/gideonwj/deepseek-voice-input)与 [CC BY 4.0 许可链接](https://creativecommons.org/licenses/by/4.0/)，并说明是否作过修改。详见 [LICENSE-DOCS.md](LICENSE-DOCS.md)。
- **原创声明**：本项目全部代码、文档与预览素材均由作者 **Gideon Wang（gideonwj）** 独立原创完成，不含任何第三方项目代码。详见 [NOTICE.md](NOTICE.md) §2.3。
- **第三方声明**：本项目与上述公司/产品无隶属、合作或背书关系，相关服务的使用另受其各自服务条款约束。

Copyright (c) 2027 Gideon Wang (gideonwj)

- 代码许可全文（Apache License 2.0 官方英文原文）：[LICENSE](LICENSE)
- 文档与预览素材许可声明（CC BY 4.0 范围与署名要求）：[LICENSE-DOCS.md](LICENSE-DOCS.md)
- 分层许可、原创与第三方声明（含原创声明、历史构建包说明）：[NOTICE.md](NOTICE.md)
- Apache License 2.0 官方页：<https://www.apache.org/licenses/LICENSE-2.0>
- CC BY 4.0 协议主页：<https://creativecommons.org/licenses/by/4.0/>
- CC BY 4.0 官方简体中文：<https://creativecommons.org/licenses/by/4.0/legalcode.zh-hans>

## 参考文件

- [讯飞开放平台 · 语音听写（流式版）服务控制台](https://console.xfyun.cn/services/iat)（校验可访问：2027-01-01 HTTP 200）
- [讯飞语音听写（流式版）WebAPI 文档](https://www.xfyun.cn/doc/asr/voicedictation/API.html)（校验可访问：2027-01-01 HTTP 200）
- [Microsoft Learn · Publish a Microsoft Edge extension](https://learn.microsoft.com/en-us/Microsoft-edge/extensions/publish/publish-extension)（校验可访问：2027-01-01）
- 仓库地址：<https://github.com/gideonwj/deepseek-voice-input>（问题反馈：<https://github.com/gideonwj/deepseek-voice-input/issues>；隐私政策：<https://github.com/gideonwj/deepseek-voice-input/blob/main/PRIVACY.md>）

<h1 align="center">PS：我愛张芸菲 ❤️</h1>
