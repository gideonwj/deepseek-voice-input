# 许可证与第三方声明 / NOTICE

本项目（`deepseek-voice-input`）自 2027-01-01 起采用**分层许可**：**代码用 Apache License 2.0**，**文档与预览素材用 CC BY 4.0**。以下为便于理解的中文要点，不构成法律意见；如与官方文本有歧义，以官方原文为准。

**Copyright (c) 2027 Gideon Wang (gideonwj)**

## 一、分层许可范围

| 范围 | 文件 / 目录 | 许可 | 全文 / 链接 |
| --- | --- | --- | --- |
| **代码** | `extension/**`（含 `extension/icons/**` 图标）、`deepseek-voice.user.js`、`测试/**` 下的 `.js` / `.mjs` / `.ps1` 及测试页面 `.html` | **Apache License 2.0**（SPDX：`Apache-2.0`） | [LICENSE](LICENSE) |
| **文档与预览素材** | `README.md`、`PRIVACY.md`、`NOTICE.md`、`LICENSE-DOCS.md`、`使用说明-油猴版.md`、`项目说明-审核与实现逻辑.md`、`docs/**`（`项目总说明.md`、`扩展实现说明.md`、`油猴脚本实现说明.md`）、`性能基准/**`（基准脚本输出、性能报告与前后对比数据）、`发布资料/**`（含 Edge 上架资料、提审清单与真实截图拍摄清单）、`CHANGELOG.md`、`预览/**`（含 `icon-300x300.png`） | **CC BY 4.0**（SPDX：`CC-BY-4.0`） | [LICENSE-DOCS.md](LICENSE-DOCS.md) |
| **第三方商标 / 服务** | DeepSeek（深度求索）、科大讯飞（iFLYTEK）、Microsoft Edge、Google Chrome、Tampermonkey 等名称、商标及相关服务 | 归各自权利人所有（见 §三） | 各权利人条款 |
| **测试依赖** | `测试/` 目录使用的 `ws`（npm 包） | MIT | 见 `测试/node_modules/ws/LICENSE`；仅开发测试用，不进入扩展运行包 |

## 二、许可要点

### 2.1 代码（Apache License 2.0）

1. 允许商用、修改、再分发与闭源集成；源码文件顶部保留 Apache-2.0 许可头与版权行，须**保留版权声明、许可文本与 NOTICE 中的相关声明**，并在修改过的文件中**注明已作修改**；
2. 贡献者授予明确的专利权许可；若就本项目提起专利诉讼，相应专利许可终止；
3. 按「现状」提供，不附带任何明示或默示担保（见 LICENSE 第 7、8 节）；
4. 不再附带旧版 CC 许可中的非商业限制或相同方式共享要求，也不再需要另行取得商业使用授权。

### 2.2 文档与预览素材（CC BY 4.0）

1. 允许复制、转载、改编、翻译与商用；
2. 须署名 **Gideon Wang（gideonwj）**、附[原仓库链接](https://github.com/gideonwj/deepseek-voice-input)与 [CC BY 4.0 许可链接](https://creativecommons.org/licenses/by/4.0/)，并说明是否作过修改；详见 [LICENSE-DOCS.md](LICENSE-DOCS.md)。

### 2.3 原创与版权声明（D-1）

- 本项目全部内容——`extension/**`、`deepseek-voice.user.js`、`测试/**` 中的代码，以及全部文档与预览素材——均由作者 **Gideon Wang（gideonwj）** 独立原创完成，**不含任何第三方项目的代码**，不存在复制、改写或基于第三方源码的情况；因此不受任何第三方代码许可约束，也无需保留任何第三方代码署名。
- 版权归作者 **Gideon Wang（gideonwj）** 所有，分别按 Apache License 2.0（代码）与 CC BY 4.0（文档与预览素材）授权（见 §一）。
- 界面为通用的内嵌式语音输入布局（输入框工具栏麦克风按钮、输入框上方录音胶囊、识别文字实时流入输入框），不针对任何特定产品；早期版本元数据中遗留的占位署名与“仿/模仿”类描述性文案属历史命名问题，已统一更正为作者本人署名（`@author Gideon Wang (gideonwj)`、`@namespace gideonwj.deepseek-voice-input`）与中性界面描述，与代码来源无关。

## 三、第三方声明

DeepSeek（深度求索）、科大讯飞（iFLYTEK）、Microsoft Edge、Google Chrome、Tampermonkey、Violentmonkey 等名称、商标及相关服务归其各自权利人所有；本项目与上述公司/产品无隶属、合作或背书关系，相关网页与服务的使用另受其各自服务条款约束。

## 四、历史构建包

`dist/` 下的 `deepseek-voice-input-v1.0.0.zip`、`deepseek-voice-input-v1.1.0.zip` 为分层许可生效前构建的历史二进制发布包：旧包按当时的打包方式构建，**未按现行分层许可打包，包内不含 `LICENSE` / `LICENSE-DOCS.md` / `NOTICE.md` 等许可文本文件**，亦不声称旧包内嵌了当时版本的许可文本。当前统一版本发布包 **`deepseek-voice-input-v2.1.0.zip`**（扩展与油猴脚本统一版本号 v2.1.0，2027-01-02）按「代码 Apache-2.0 + 文档与预览素材 CC BY 4.0」的现行分层许可发布；其 zip 根目录除 `manifest.json` 与运行文件外，明确纳入 `LICENSE`、`LICENSE-DOCS.md`、`NOTICE.md` 三个许可文件（由 `测试/verify-pack.mjs` 校验），许可全文与署名要求见仓库根目录对应文件。

## 五、关于 GitHub 许可识别

根目录 [LICENSE](LICENSE) 为标准 Apache License 2.0 全文，GitHub 会据此把仓库识别为 `Apache-2.0`；文档与预览素材的 CC BY 4.0 授权见 [LICENSE-DOCS.md](LICENSE-DOCS.md)，不在 GitHub 侧栏单独展示。

## 六、官方文本

- Apache License 2.0 官方文本（本仓库 [LICENSE](LICENSE) 即官方英文原文）：<https://www.apache.org/licenses/LICENSE-2.0>
- CC BY 4.0 法律文本（英文）：<https://creativecommons.org/licenses/by/4.0/legalcode>
- CC BY 4.0 法律文本（官方简体中文）：<https://creativecommons.org/licenses/by/4.0/legalcode.zh-hans>
- CC BY 4.0 许可主页：<https://creativecommons.org/licenses/by/4.0/>
