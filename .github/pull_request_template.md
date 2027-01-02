<!--
PR 模板：提交 Pull Request 前请按本模板填写。命令与本仓库 测试/package.json、.github/workflows/ci.yml 保持一致。
-->

## 改动类型

- [ ] 功能（feat）
- [ ] 修复（fix）
- [ ] 重构（refactor）
- [ ] 文档（docs）
- [ ] 测试（test）
- [ ] 工程 / 杂项（chore）
- [ ] 打包 / 构建（build）

**受影响形态：**

- [ ] 浏览器扩展（Manifest V3，`extension/`）
- [ ] 油猴脚本（`deepseek-voice.user.js`）
- [ ] 两端共用 / 口径同步

## 改动说明

<!-- 本次改动做了什么、动机是什么；如两端均有改动，请分别说明对应关系。 -->

## 测试运行清单

本地与 CI 运行环境：Node 22 + npm；E2E 可通过 `DSV_BROWSER` 指定浏览器路径，容器环境可设 `DSV_NO_SANDBOX=1`。请勾选已运行并通过的项：

- [ ] `npm --prefix 测试 run test:unit`（油猴单元测试）
- [ ] `npm --prefix 测试 run test:ext-unit`（扩展单元测试）
- [ ] `npm --prefix 测试 run test:pack`（打包一致性 / 权限基线 / 版本号门禁）
- [ ] `npm --prefix 测试 run test:e2e:user`（油猴端到端）
- [ ] `npm --prefix 测试 run test:e2e:ext`（扩展端到端）
- [ ] `npm --prefix 测试 run test:responsive`（响应式矩阵：手机 / 平板 / 折叠屏 / 软键盘）
- [ ] 改动运行文件后已执行 `pwsh -File 测试/ext-pack.ps1` 并重打包，`verify-pack.mjs` 通过

**测试结果摘要：**

<!-- 粘贴通过计数或关键输出；未运行的项请说明原因（例如纯文档改动）。 -->

## 隐私与权限影响

- [ ] 本次改动**未新增**浏览器权限、主机访问范围、油猴 `@grant` / `@connect` 指令或新的网络请求
- [ ] 本次改动**涉及**权限 / 范围调整（需在下方说明用途，并同步 `manifest.json` / 元数据、`PRIVACY.md` 与 `verify-pack.mjs` 基线）

**权限 / 网络改动说明：**

<!-- 新增了哪些权限或主机范围、用途是什么；更新检查等既有请求是否受影响。 -->

- [ ] 已确认 PR 中不含真实讯飞密钥、测试密钥、录音或聊天内容（相关信息均已打码）

## 自查与关联

- [ ] 两端共用行为（主题、识别协议、错误码、更新判断规则）口径已保持一致；如有差异已说明理由
- [ ] 面向用户的变更已同步到 `CHANGELOG.md`（按【扩展】【油猴】【共用】【工程】标注）与相关文档
- [ ] 未引入运行时第三方依赖，未下载或执行远程代码

**关联 Issue：**

<!-- 例如：Closes #123；无关联 Issue 可留空。 -->
