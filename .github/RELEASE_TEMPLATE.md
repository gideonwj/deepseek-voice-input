# 发布说明模板（GitHub Release Notes Template）

> 用法：每个版本建 Release 时复制本模板，按实际情况填写；不要保留占位说明。条目前缀沿用 CHANGELOG 口径：【扩展】【油猴】【共用】【工程】。过程性测试记录、返工流水账、提交哈希列表不进 Release 正文。

## 标题

`vX.Y.Z`（预发布在标题或标记注明 Beta / rc，并勾选 Pre-release；Latest 只给稳定版）

## 发布摘要

- 版本：vX.Y.Z ｜ 发布日期：YYYY-MM-DD
- 本版性质：稳定版 / 预发布；相对上一版一句话要点。
- 扩展与油猴脚本共用版本号；统一版本号不代表不兼容变更。

## 变更内容

### Added（新增）
- 【扩展】…
- 【油猴】…
- 【共用】…

### Changed（变更）
- 【工程】…

### Fixed（修复）
- 【共用】…

### Deprecated / Removed / Security
- 按需填写；无则删除对应小节。

## 兼容性与迁移

- 最低浏览器 / 脚本管理器版本要求；需要用户重新配置或重新授权的项；有无不兼容变更。
- 与上一版之间用户需要做的操作（如重新加载扩展、重新填写密钥）。

## 附件清单与校验和

| 附件 | 说明 | SHA-256 |
| --- | --- | --- |
| `deepseek-voice-input-vX.Y.Z.zip` | Manifest V3 扩展包（解压加载） | `<sha256>` |
| `deepseek-voice.user.js` | Tampermonkey 油猴脚本 | `<sha256>` |
| `SHA256SUMS` | 附件校验清单（`hash␠␠filename`，末尾换行） | — |

## 关联信息

- 对应变更记录：`CHANGELOG.md` 中 `[X.Y.Z] - YYYY-MM-DD` 章节。
- 差异区间：`<上一 tag>...vX.Y.Z`（首次发布可省）。
- 隐私政策：[PRIVACY.md](../PRIVACY.md)。

## 渠道状态

- 浏览器商店版本可能晚于本 Release；解压加载包与商店包的差异在此说明。
- 若存在撤回（YANKED）版本，注明影响范围与处置建议。
