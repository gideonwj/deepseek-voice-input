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
  <a href="#两种形态"><b>两种形态</b></a>
  &nbsp;·&nbsp;
  <a href="#界面预览"><b>界面预览</b></a>
  &nbsp;·&nbsp;
  <a href="#浏览器扩展manifest-v3"><b>扩展版</b></a>
  &nbsp;·&nbsp;
  <a href="#tampermonkey-油猴脚本"><b>油猴版</b></a>
  &nbsp;·&nbsp;
  <a href="PRIVACY.md"><b>隐私政策</b></a>
  &nbsp;·&nbsp;
  <a href="CHANGELOG.md"><b>更新日志</b></a>
</p>

<p align="center">
  📖 总览：[项目说明-审核与实现逻辑.md](项目说明-审核与实现逻辑.md) ｜ [docs/项目总说明.md](docs/项目总说明.md)
  🔧 技术说明：[扩展实现说明](docs/扩展实现说明.md) ｜ [油猴脚本实现说明](docs/油猴脚本实现说明.md)
</p>

---

在 [DeepSeek 网页版](https://chat.deepseek.com/) 的输入框里内嵌一个麦克风按钮，调用科大讯飞「语音听写（流式版）」把你说的话 **实时转成文字并流入输入框**，说完可以改完再发送。识别用你自己的讯飞开放平台凭证，密钥只保存在本机浏览器（明文 JSON，风险与建议见 [PRIVACY.md](PRIVACY.md)）。

本项目有两条**互相独立**的产品线：浏览器扩展（Manifest V3）与 Tampermonkey 油猴脚本。两者功能口径一致（主题档位、识别协议、更新判断规则相同），但代码各自实现、互不引用、互不依赖；安装方式、权限模型和存储位置也分别在各自章节说明，不要混为一谈。

> **当前版本：** v2.1.0（扩展与油猴脚本统一版本号，非不兼容变更）｜ 更新时间 2027-01-02
> **仓库状态：** 代码已合入 `main` 并推送至 GitHub `main`；版本标签与发行包以 [Releases](https://github.com/gideonwj/deepseek-voice-input/releases) 页为准，仓库页面、Issues 与线上文档以 GitHub 远端 `main` 为准。
> **商店状态：** Microsoft Edge 加载项商店尚未提交 / 审核；当前请按下文各形态的本地加载方式使用。

---

## 两种形态

| 形态 | 获取方式 | 适合谁 | 详细说明 |
| --- | --- | --- | --- |
| **浏览器扩展（推荐，Manifest V3）** | 解压加载 `extension/` 目录（或解压发行 zip）；商店版本待审核通过后可直接安装 | 习惯用 Edge / Chrome，愿意在浏览器里装一个扩展的用户 | [docs/扩展实现说明.md](docs/扩展实现说明.md) ｜ [发布资料/扩展版使用说明.md](发布资料/扩展版使用说明.md) |
| **Tampermonkey 油猴脚本（备选）** | 在 Tampermonkey（或兼容管理器）中导入 `deepseek-voice.user.js` 单文件 | 不想装扩展、已有脚本管理器，或在其他 Chromium 内核浏览器上使用 | [docs/油猴脚本实现说明.md](docs/油猴脚本实现说明.md) ｜ [使用说明-油猴版.md](使用说明-油猴版.md) |

> 两者只是同一套产品口径的两种落地形态；安装、权限、存储、更新机制分别见下面两个独立章节，文末有一张简要对照表。

## 共有能力

两端实现一致的行为（细节以各自技术说明为准）：

- **内嵌麦克风按钮**：麦克风图标直接出现在 DeepSeek 输入框工具栏内，与当前主题风格一致，不是悬浮球。
- **边听边上字**：讯飞每返回一段结果，文字实时写回输入框，接着光标位置排版，原有文字保留。
- **动态修正最终文本**：中文听写首帧按官方协议携带 `dwa:"wpgs"`，按返回的 `pgs`（apd/rpl）与 `rg` 闭区间做替换 / 回填，最终文本以服务端动态修正为准；英文不带该参数。
- **三档主题**：自动 / 浅色 / 深色，默认跟随系统 `prefers-color-scheme` 并实时响应切换；手动选择持久化保存。
- **多种结束方式**：点「✓ 完成」、再点一次麦克风、按 `Alt+M`，或静音后自动结束；定稿留在输入框，**不会自动发送**。
- **可取消还原**：说话途中点「✕」或按 `Esc`，输入框内容原样还原，不留半句话。
- **可选每日更新检查**：可开启每日一次的 GitHub 公开仓库版本比对；检查失败静默处理，不影响语音输入；可在设置中关闭。
- **错误提示本地化**：讯飞错误码照录官方错误码表原文（错误描述 + 处理方式），麦克风权限失败给出准确指引。

---

## 界面预览

两端各自独立实现界面，视觉契约与档位行为一致。下面深色 4 张为 v2.1.0 在真实 Microsoft Edge + 登录态 `https://chat.deepseek.com` 页面上的实拍（1280×800，单张均小于 1 MB，可直接用于 Edge 商店提审），浅色 4 张为本地渲染的浅色主题界面预览（仅作主题对照，不用于提审）；截图中的密钥输入框均为密码圆点，不含真实密钥、账号或聊天内容。

### 深色主题

| 空闲状态：输入框内的麦克风按钮 | 录音中：声波胶囊，文字实时流入 |
| --- | --- |
| ![空闲-输入框内麦克风](预览/1-空闲-输入框内麦克风.png) | ![录音中-声波胶囊-文字实时流入](预览/2-录音中-声波胶囊-文字实时流入.png) |
| **右键设置面板（含权限状态行）** | **设置页「第一步：授权麦克风」** |
| ![设置面板](预览/3-设置面板.png) | ![设置页-授权麦克风](预览/4-设置页-授权麦克风.png) |

### 浅色主题

| 空闲状态：输入框内的麦克风按钮 | 录音中：声波胶囊，文字实时流入 |
| --- | --- |
| ![浅色-空闲-输入框内麦克风](预览/浅色-1-空闲-输入框内麦克风.png) | ![浅色-录音中-声波胶囊-文字实时流入](预览/浅色-2-录音中-声波胶囊-文字实时流入.png) |
| **右键设置面板（含权限状态行）** | **设置页「第一步：授权麦克风」** |
| ![浅色-设置面板](预览/浅色-3-设置面板.png) | ![浅色-设置页-授权麦克风](预览/浅色-4-设置页-授权麦克风.png) |

<p align="center">
  <img src="预览/icon-300x300.png" width="140" height="140" alt="300×300 商店徽标">
  <br>
  <sub>商店徽标：300×300 PNG，透明圆角</sub>
</p>

> 深色 4 张为真实 Edge + 真实 DeepSeek 页面实拍，拍摄清单与验收记录见 [发布资料/真实截图拍摄清单-v2.1.0.md](发布资料/真实截图拍摄清单-v2.1.0.md)；浅色 4 张仍由无头浏览器在本地模拟页渲染，仅作浅色主题界面参考，不作为商店提审截图。

---

## 浏览器扩展（Manifest V3）

> 本节只讲扩展版。权限、架构、数据流与测试细节见 [docs/扩展实现说明.md](docs/扩展实现说明.md)。

### 安装

Manifest V3 扩展包，支持 Microsoft Edge、Google Chrome 及其他 Chromium 内核浏览器（最低要求 Chrome/Edge 109）。

1. 打开扩展源码目录 `extension/`（或解压 `dist/deepseek-voice-input-v2.1.0.zip`，zip 根目录即为 `manifest.json`）。
2. 在浏览器地址栏打开：Edge 为 `edge://extensions`，Chrome 为 `chrome://extensions`。
3. 打开页面右上角的「**开发人员模式**」开关。
4. 点「**加载解压缩的扩展**」，选择上面的 `extension/` 文件夹（解压 zip 后选解压出的文件夹）。
5. 加载成功后工具栏出现本扩展图标；点击图标打开设置页。

> 发行包下载：优先使用 [Releases](https://github.com/gideonwj/deepseek-voice-input/releases) 页对应版本的 zip 附件；仓库 `dist/` 目录同样保留 `deepseek-voice-input-v2.1.0.zip` 与校验值（[dist/SHA256.txt](dist/SHA256.txt)）。
>
> Microsoft Edge 加载项商店版本审核通过后，可直接在商店搜索安装；当前尚未提交 / 审核，请勿以商店链接为准。

### 使用与配置要点

- 首次使用先在**扩展设置页**完成麦克风授权：MV3 离屏文档不能弹权限提示，授权归属扩展源（`chrome-extension://<扩展ID>`），须先在可见的设置页点「第一步：授权麦克风」并允许一次。
- 点麦克风（或 `Alt+M`）进入录音；识别文字实时流入输入框，改完再回车发送。
- 密钥、识别语言、静音结束时长、自动发送开关、主题档位、更新检查开关与已忽略提交记录都存在本机 `chrome.storage.local`。

### 权限与主机

| 权限 / 主机 | 用途 |
| --- | --- |
| `storage` | 在本机保存密钥与偏好设置；明文 JSON 存储、未加密、未接系统钥匙串，风险见 [PRIVACY.md](PRIVACY.md) |
| `offscreen` | MV3 服务工作进程无法直接持有麦克风音频流，扩展在离屏文档内以 AudioWorklet 采集 PCM；不用于截图、录屏或读取其他页面 |
| `alarms` | 仅用于可选的每日更新检查：24 小时周期闹钟 + 安装 / 启动后首检；不用于录音或其他定时任务 |
| 麦克风权限（扩展源） | 仅在主动点击录音时采集；可随时在浏览器站点设置里移除扩展来撤销 |
| `https://chat.deepseek.com/*` | 内容脚本仅在 DeepSeek 网页版注入按钮、写回识别文字 |
| `https://iat-api.xfyun.cn/*` | 仅与讯飞听写接口 `wss://iat-api.xfyun.cn/v2/iat` 建立鉴权 WebSocket |
| `https://api.github.com/*` | 仅用于可选的更新检查：读取公开仓库版本号与提交摘要；不下载、不执行远程代码 |

### 更新检查（可选）

后台 `chrome.alarms` 每 24 小时触发一次，安装（`onInstalled`）/ 启动（`onStartup`）后做首检；通过 GitHub 公开 API 读取仓库 `main` 的版本号与最新提交摘要，做版本 / 提交比对。有更新时在页面影子面板与扩展设置页显示非侵入横幅，提供「去更新」「本次忽略」「不再提示」。请求不含密钥、音频或聊天内容；失败静默；在设置页关闭后不再发起检查。比对对象为远端 `main` 的版本号与最新提交摘要。

### 扩展版测试

| 测试 | 文件 | 结果（Windows 本机，无头 Edge） |
| --- | --- | --- |
| 扩展单元测试 | `测试/ext-unit-test.mjs` | 44/44 通过 |
| 扩展端到端测试 | `测试/ext-e2e-test.mjs` | 108/108 通过 |
| 响应式矩阵（手机 / 平板 / 折叠屏 / 软键盘） | `测试/ext-responsive-test.mjs` | 58/58 通过 |

---

## Tampermonkey 油猴脚本

> 本节只讲油猴脚本。元数据、GM API 与沙箱边界细节见 [docs/油猴脚本实现说明.md](docs/油猴脚本实现说明.md)。

### 安装

1. 在浏览器安装 [Tampermonkey](https://www.tampermonkey.net/)（Violentmonkey 等兼容管理器亦可，行为以实际管理器为准）。
2. 打开 Tampermonkey 面板 →「添加新脚本」，把仓库中的 `deepseek-voice.user.js` 全部内容粘贴进去并保存；或在管理器中导入该文件。
3. 脚本仅在 `https://chat.deepseek.com/*` 生效；油猴版本不经过浏览器扩展机制，也不读取 `extension/` 目录下的任何文件。

> 脚本文件随仓库 `main` 分发；Releases 页提供与版本标签对应的发行附件（以该页实际列出的文件为准）。本脚本为脚本内自检公开仓库的更新检查，未配置 Tampermonkey 原生自动更新通道（`@updateURL` / `@downloadURL`），属最小权限取舍。

### 元数据与权限

| 元数据 | 用途 |
| --- | --- |
| `@match https://chat.deepseek.com/*` | 脚本只在 DeepSeek 网页版运行 |
| `@grant GM_getValue` / `GM_setValue` | 配置与更新状态优先写入 Tampermonkey 存储；管理器未提供时退回页面源 `localStorage` |
| `@grant GM_registerMenuCommand` | 在管理器菜单注册设置入口 |
| `@grant GM_xmlhttpRequest` | 可选更新检查跨域请求 GitHub 公开 API |
| `@grant unsafeWindow` | 仅把自检入口暴露到页面控制台，不向页面回传密钥明文 |
| `@connect iat-api.xfyun.cn` | 仅与讯飞听写接口建立鉴权 WebSocket |
| `@connect api.github.com` | 仅用于可选更新检查；未使用 `@connect *` |
| `@run-at document-idle` / `@noframes` | DOM 就绪后挂载；不在 iframe 内运行 |

### 使用与配置要点

- 右键输入框里的麦克风图标，或通过 Tampermonkey 菜单打开设置面板，填写讯飞 AppID / APIKey / APISecret，可切换识别语言、静音结束时长、自动发送、主题档位与更新检查开关。
- 三项密钥输入框默认 `password` 类型（不回显），带「显示 / 隐藏」切换；关闭或保存面板后重置为隐藏。
- 音频采集、重采样、讯飞鉴权与结果累加逻辑都在这一个单文件内独立实现，与扩展版代码互不引用。

### 更新检查（可选）

页面加载后按 24 小时节流触发一次，面板「立即检查」可绕过节流手动比对；`GM_xmlhttpRequest` 读取 GitHub 公开仓库的版本号与提交摘要。判断规则、忽略记录与失败静默口径与扩展版一致；在面板关闭后不再访问 `api.github.com`。

### 油猴版测试

| 测试 | 文件 | 结果（Windows 本机，无头 Edge） |
| --- | --- | --- |
| 油猴单元测试 | `测试/unit-test.mjs` | 21/21 通过 |
| 油猴端到端测试 | `测试/e2e-test.mjs` | 56/56 通过 |

---

## 扩展版与油猴版简要对照

> 下表只做入口级对照；每条的实现说明分别链接到各自技术说明，两端代码不共享、不互引。

| 维度 | 浏览器扩展（MV3） | Tampermonkey 油猴脚本 |
| --- | --- | --- |
| 加载方式 | 浏览器加载解压扩展，独立扩展源 | 管理器在页面沙箱内注入单文件 userscript |
| 权限声明 | manifest `permissions` / `host_permissions` | 元数据块 `@grant` / `@connect` |
| 界面载体 | 内容脚本 Shadow DOM + 扩展设置页 | 页面内 Shadow DOM，面板 / 胶囊 / 提示条均在影子内 |
| 音频采集 | 独立 AudioWorklet 模块文件，离屏文档内运行 | 内嵌 AudioWorklet 源码（Blob URL 加载），页面上下文运行 |
| 识别协议 | HMAC-SHA256 鉴权、`dwa=wpgs`、pgs/rpl/rg 状态机 | 同契约、独立代码 |
| 存储 | `chrome.storage.local` | `GM_setValue` 优先，`localStorage` 兜底 |
| 更新检查 | `chrome.alarms` + 扩展 fetch 访问 `api.github.com` | `GM_xmlhttpRequest` 访问 `api.github.com`，24h 节流 |
| 技术说明 | [docs/扩展实现说明.md](docs/扩展实现说明.md) | [docs/油猴脚本实现说明.md](docs/油猴脚本实现说明.md) |

---

## 首次配置：获取并填写讯飞密钥

两端都使用你自己的讯飞开放平台凭证，需要先申请：

1. 打开讯飞控制台 [语音听写（流式版）服务页](https://console.xfyun.cn/services/iat)，登录并完成个人实名认证。
2. 创建一个 WebAPI 应用，并在应用中**添加「语音听写（流式版）」服务**。
3. 在应用详情页复制三个值：**AppID**、**APIKey**、**APISecret**（均为字符串，注意不要带空格）。
4. 填到对应形态的设置入口：扩展版点工具栏图标打开设置页，或右键麦克风打开面板；油猴版右键麦克风或用 Tampermonkey 菜单打开面板。
5. 先点「**测试连接**」验证密钥有效，通过后再点「**保存**」。保存后已打开的 DeepSeek 页面即时生效，无需刷新。

**计费与额度（以讯飞控制台实时公示为准）：** 新开通用户每天有免费调用额度；单次听写上限 60 秒，本产品在 55 秒自动收尾。具体剩余次数、并发限制与收费标准以讯飞控制台为准。

**密钥存储（请注意明文风险）：** 三项密钥仅保存在本机浏览器本地存储——扩展版写入 `chrome.storage.local`，油猴版优先写入 `GM_setValue`（未提供该接口时退回页面源 `localStorage`）；**以明文 JSON 存储，未加密、未接入系统钥匙串，也未做混淆**。同一操作系统账户下运行的其他程序、扩展、脚本，或能访问浏览器配置目录 / 页面同源存储的人均可读取落盘内容；密钥不会上传到本项目开发者的任何服务器，也不会写入仓库文件。请仅在个人专用设备上保存密钥，离席锁屏，定期轮换 APIKey / APISecret，勿在公共 / 共享电脑上填写保存。完整政策见 [PRIVACY.md](PRIVACY.md)。

---

## 常见问题

- **提示「11200 总调用量超过上限、功能未授权或授权已过期」**：官方错误码表给的处理方式是查看当前套餐用量是否到上限。请到讯飞控制台核对用量、应用是否已添加听写服务、所选语种是否已授权，逐项核对后重新「测试连接」。
- **提示「11201 日流控超限」/「11202 秒级流控超限」**：官方处理方式分别为联系商务提高每日调用次数、提高秒级并发上限。完整官方错误码表见 [讯飞文档](https://www.xfyun.cn/doc/asr/voicedictation/API.html#错误码)。
- **点麦克风提示「麦克风权限被拒绝」/ 没反应**：扩展版须先在可见的扩展设置页点「授权麦克风」；油猴版确认 Tampermonkey 脚本处于启用状态。修改 `chat.deepseek.com` 站点的麦克风权限对扩展录音无效。
- **勾选了「自动发送」却提示「已填入输入框，请手动按回车发送」**：扩展先派发回车，再检查输入框是否真的被页面清空；页面若未接受该按键（例如改版），会如实降级提示，不谎报已发送。
- **需要联网吗**：语音识别需要联网，音频经讯飞云端 WebSocket 完成；扩展版页面加载 / 聚焦只预热后台与离屏文档，不碰麦克风、不联网。开启更新检查后才会按每日一次频率访问 `api.github.com`，与录音无关；关闭后不再发起。
- **主题怎么切换**：在设置面板或扩展设置页 / 油猴面板的主题选择项选「自动 / 浅色 / 深色」；自动档跟随系统并实时响应，手动选择持久化保存。
- **如何停用 / 卸载**：扩展在 `edge://extensions` / `chrome://extensions` 中关闭或移除；油猴版在 Tampermonkey 面板关闭或删除脚本。卸载 / 删除后，本机保存的密钥与偏好一并清除。

---

## 目录结构

```
DeepSeek语音输入/
├── .github/workflows/ci.yml            # GitHub Actions CI（ubuntu 环境运行全量测试；云端触发状态以 Actions 页为准）
├── docs/
│   ├── 项目总说明.md                    # 仓库总览：定位、架构对照、版本与发布流程、测试总览
│   ├── 扩展实现说明.md                   # MV3 扩展架构、权限、数据流与测试细节
│   └── 油猴脚本实现说明.md               # userscript 元数据、GM API、沙箱边界与测试细节
├── extension/                          # Manifest V3 浏览器扩展源码（包根目录含 manifest.json）
│   ├── shared/core.js                  # 纯契约层：常量、主题、鉴权签名、错误码、动态修正累加器
│   ├── shared/selectors.js             # 输入框 / 工具栏 / 发送按钮定位规则
│   ├── shared/layout.js                # 面板与按钮布局度量、锚点与视口夹取
│   ├── shared/pcm-worklet.js           # AudioWorklet PCM 采集处理器（dsv-pcm-capture）
│   └── ...
├── dist/                               # 打包产物与校验值（历史包留存；发布版本以 Release 附件分发）
│   ├── deepseek-voice-input-v2.1.0.zip
│   └── SHA256.txt
├── 发布资料/                           # 扩展版使用说明 / Edge 上架资料 / 提审清单 / 真实截图拍摄清单
├── 真实截图/                           # 4 张已验收真实实拍（SHA-256 与 预览/ 同名文件一致）
├── 预览/                               # v2.1.0 界面截图（深色 4 张 + 浅色 4 张）与 300×300 商店徽标
├── 测试/                               # Node 测试脚本、跨平台浏览器工具与截图生成脚本（单元 / E2E / 响应式 / 门禁）
├── deepseek-voice.user.js              # Tampermonkey 油猴脚本 v2.1.0（独立单文件）
├── 使用说明-油猴版.md                   # 油猴版面向使用者的操作说明
├── 项目说明-审核与实现逻辑.md           # 六份审计报告问题→整改→验证对照表与测试体系
├── README.md                           # 本文件
├── CHANGELOG.md                        # 版本更新日志
├── PRIVACY.md                          # 隐私政策（中英双语）
├── LICENSE                             # Apache License 2.0 全文（代码）
├── LICENSE-DOCS.md                      # CC BY 4.0 适用范围与署名要求（文档与预览素材）
└── NOTICE.md                            # 分层许可说明与第三方声明
```

## 开发与测试

测试脚本位于 `测试/` 目录，需要本机装有 Node.js 与依赖（`npm install` 安装 `ws`）。脚本按跨平台写法编写（Windows / Linux / macOS），可用环境变量 `DSV_BROWSER` 指定浏览器可执行文件（Chromium / Chrome for Testing / Chrome / Microsoft Edge）；不设时按平台依次查找可用浏览器。

> **自动化浏览器说明：** 品牌版 Google Chrome 自 137 起默认不再支持 `--load-extension` 加载未打包扩展；自动化 E2E 请使用 Chromium / Chrome for Testing / Microsoft Edge，或通过 `DSV_BROWSER` 指定可用浏览器路径。

```powershell
cd 测试
npm install

# 油猴脚本离线单元测试（21 项）
node unit-test.mjs
# 油猴脚本端到端测试（56 项）
node e2e-test.mjs
# 扩展离线单元测试（44 项）
node ext-unit-test.mjs
# 扩展端到端测试（108 项）
node ext-e2e-test.mjs
# 移动端 / 平板 / 折叠屏响应式矩阵测试（58 条断言）
node ext-responsive-test.mjs
# 打包一致性 + 许可证 + 统一版本号门禁
node verify-pack.mjs
# 重新打包扩展（生成 dist/deepseek-voice-input-v2.1.0.zip 并更新 SHA256.txt）
pwsh -File ext-pack.ps1
# 重新生成自动化界面预览（写到 测试输出/自动截图/，不覆盖 预览/ 中已验收的真实商店截图）
node ext-screenshot.mjs
```

**测试现状（2027-01-02）：**

- **Windows 本机（无头 Edge）：** 油猴单测 21/21、油猴 E2E 56/56、扩展单测 44/44、扩展 E2E 108/108、响应式 58/58，`verify-pack.mjs` 门禁通过；发行包 `deepseek-voice-input-v2.1.0.zip` 80,426 字节，SHA-256 `97fb12d275f9a2f1b26302baee3b25aca925cc313448012e7ef9ff7dc1c3b70f`。
- **Linux 云主机（Ubuntu + Chromium 146，Node 22）：** 同一最终提交代码全量复验通过：油猴单测 21/21、油猴 E2E 56/56、扩展单测 44/44、扩展 E2E 108/108、响应式 58/58，`verify-pack.mjs` 通过；zip 字节数与 SHA-256 与 Windows 包一致。脚本按跨平台写法兼容 macOS，但 **macOS 尚未实测**。
- **真实页面与真实讯飞链路（Windows 本机 Edge）：** 扩展 v2.1.0 已在真实 Microsoft Edge + 登录态 `https://chat.deepseek.com` 页面完成录音、实时写词、完成定稿与右键设置面板实测，`真实截图/` 四张 1280×800 实拍已替换 `预览/` 深色 4 张并通过验收；真实讯飞链路用离线 TTS WAV（不经扬声器播放）+ 真实测试密钥完成验证（`real-xfyun-check.mjs` 握手 166 ms、19 字逐字一致；`real-link-benchmark.mjs` 扩展/油猴各 12 次全部拿到非空转写，扩展按键→首字 P50 1054 ms / P95 1149 ms，油猴 P50 1073 ms / P95 1105 ms），测试后已用非密钥占位符 CLEARED 覆盖扩展中三项密钥并保存，且删除本地测试密钥文件。真实链路统计属补充测量，不与 mock 前后对比混算。
- **CI 状态：** `.github/workflows/ci.yml` 配置在 ubuntu 环境运行全量测试；GitHub Actions 云端触发与通过情况以仓库 Actions 页实际运行记录为准。

**界面刷新监听实现：** 两端主刷新都不再使用每秒 `setInterval`，改为 `MutationObserver` + `ResizeObserver` + `IntersectionObserver` + `requestAnimationFrame` 合并刷新，并保留 5 秒低频兜底；页面隐藏时暂停，恢复可见后刷新；SPA 重挂载与内嵌按钮重挂保持有效。

## 免责声明

- 本项目**不是** DeepSeek（深度求索）官方出品，也**不是**科大讯飞官方出品；与两家公司无隶属或授权关系。
- 识别功能依赖科大讯飞「语音听写（流式版）」接口，接口使用受[讯飞开放平台服务条款](https://www.xfyun.cn/doc/asr/voicedictation/API.html)约束；DeepSeek 网页版界面可能随版本更新而变化，本产品以页面实际 DOM 为准做适配。
- 使用者自行承担密钥保管、额度消耗与使用行为的责任。

## 参与贡献

- [CONTRIBUTING.md](CONTRIBUTING.md)：开发环境、测试命令、分支与提交信息规范、Pull Request 流程。
- [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)：社区行为准则（Contributor Covenant 2.1）。
- [SECURITY.md](SECURITY.md)：支持版本与安全漏洞私下报告渠道；请勿在公开 Issue 中披露未修复漏洞或任何密钥。
- 提交问题时请使用仓库的 Issue 模板，并先阅读 [PRIVACY.md](PRIVACY.md) 与 [CHANGELOG.md](CHANGELOG.md)。

## 许可证与声明

本项目采用**分层许可**（自 2027-01-01 起）：

| 范围 | 适用对象 | 许可 |
| --- | --- | --- |
| **代码** | `extension/**`（含 `extension/icons/**` 图标）、`deepseek-voice.user.js`、`测试/**` 下的 `.js` / `.mjs` / `.ps1` 与测试页面 `.html` | **[Apache License 2.0](LICENSE)**（SPDX：`Apache-2.0`） |
| **文档与预览素材** | `README.md`、`PRIVACY.md`、`NOTICE.md`、`LICENSE-DOCS.md`、`CODE_OF_CONDUCT.md`、`CONTRIBUTING.md`、`SECURITY.md`、`使用说明-油猴版.md`、`项目说明-审核与实现逻辑.md`、`docs/**`、`.github/ISSUE_TEMPLATE/**`、`.github/pull_request_template.md`、`性能基准/**`（基准脚本输出、性能报告与前后对比数据）、`发布资料/**`、`CHANGELOG.md`、`预览/**`（含 `icon-300x300.png`） | **[CC BY 4.0](LICENSE-DOCS.md)**（SPDX：`CC-BY-4.0`） |
| **第三方商标 / 服务** | DeepSeek（深度求索）、科大讯飞（iFLYTEK）、Microsoft Edge、Google Chrome、Tampermonkey 等名称与商标 | 归各自权利人所有 |
| **测试依赖** | `测试/` 目录使用的 `ws` | MIT（仅开发测试用，不进入扩展运行包） |

- **代码（Apache-2.0）**：可商用、可修改、可再分发；须保留版权与许可声明、注明修改；贡献者授予明确的专利许可。详见 [LICENSE](LICENSE) 与 [NOTICE.md](NOTICE.md)。
- **发行包许可文件**：`dist/deepseek-voice-input-v2.1.0.zip` 根目录除 `manifest.json` 与运行文件外，纳入 `LICENSE`、`LICENSE-DOCS.md`、`NOTICE.md` 三个许可文件（由 `测试/verify-pack.mjs` 校验）。
- **文档与预览素材（CC BY 4.0）**：可复制、转载、改编与商用；须署名 **Gideon Wang（gideonwj）**、附[原仓库链接](https://github.com/gideonwj/deepseek-voice-input)与 [CC BY 4.0 许可链接](https://creativecommons.org/licenses/by/4.0/)，并说明是否作过修改。详见 [LICENSE-DOCS.md](LICENSE-DOCS.md)。
- **原创声明**：本项目全部代码、文档与预览素材均由作者 **Gideon Wang（gideonwj）** 独立原创完成，不含任何第三方项目代码。详见 [NOTICE.md](NOTICE.md) §2.3。

Copyright (c) 2027 Gideon Wang (gideonwj)

- 代码许可全文（Apache License 2.0 官方英文原文）：[LICENSE](LICENSE)
- 文档与预览素材许可声明（CC BY 4.0 范围与署名要求）：[LICENSE-DOCS.md](LICENSE-DOCS.md)
- 分层许可、原创与第三方声明（含历史构建包说明）：[NOTICE.md](NOTICE.md)
- Apache License 2.0 官方页：<https://www.apache.org/licenses/LICENSE-2.0>
- CC BY 4.0 协议主页：<https://creativecommons.org/licenses/by/4.0/>
- CC BY 4.0 官方简体中文：<https://creativecommons.org/licenses/by/4.0/legalcode.zh-hans>

## 参考文件

- [讯飞开放平台 · 语音听写（流式版）服务控制台](https://console.xfyun.cn/services/iat)（访问日期 2027-01-02，HTTP 200）
- [讯飞语音听写（流式版）WebAPI 文档](https://www.xfyun.cn/doc/asr/voicedictation/API.html)（访问日期 2027-01-02，HTTP 200）
- [GitHub Docs · About the repository README file](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-readmes)（访问日期 2027-01-02，HTTP 200）
- [GitHub Docs · Best practices for repositories](https://docs.github.com/en/repositories/creating-and-managing-repositories/best-practices-for-repositories)（访问日期 2027-01-02，HTTP 200）
- 仓库地址：<https://github.com/gideonwj/deepseek-voice-input>（问题反馈：<https://github.com/gideonwj/deepseek-voice-input/issues>；隐私政策：<https://github.com/gideonwj/deepseek-voice-input/blob/main/PRIVACY.md>）

<h1 align="center">PS：我愛张芸菲 ❤️</h1>
