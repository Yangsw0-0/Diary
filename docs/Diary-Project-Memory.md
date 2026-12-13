# Diary 项目记忆

> 最近核对：2026-12-13。此文件记录当前实现与验收状态；历史计划仍见[项目规划](./Diary-Project-Plan.md)，逐项进度见[进度文档](./Diary-Project-Progress.md)。

## 当前版本与平台

- macOS Apple 芯片当前已发布版本为 `2.0.0`（[发布记录](releases/Release-2.0.0.md)）；Windows 10/11 x64 当前版本为 `1.7.0`（[发布记录](releases/Release-1.7.0.md)）。Windows 真机窗口验收仍待完成。
- 2026-12-03 全应用 UI 统一改进已随 macOS 1.12.0 发布。设计规则、实际截图和验收边界见[统一设计规范](./Diary-Design-System.md)。
- M1–M6 已完成。M7 Windows 适配的自动检查与打包已通过；**M7-07 Windows 真机安装和窗口交互验收仍待完成**。不得把 CI 成功表述为真实 Windows 设备已验收。
- 已发布1.7.0的验证记录：前端130项、Rust26项及严格clippy通过；macOS 1.7.0 安装包已构建、ad-hoc 签名并打出 ZIP（SHA-256 见发布记录）；Windows 安装包已由 CI 构建，两个安装包的 ZIP/EXE 摘要均已核对；节点画布拖动、时间轴居中和轮盘手感仍需实际窗口复核。

- 用户发布约定：非特别说明，今后仅更新/打包/发布 macOS；Windows 保留 1.7.0，只有明确要求才构建发布。CI Windows 改为手动工作流 build_windows=true。每次仍须在 releases/v<版本号>/ 留存 macOS 安装包及摘要。

## 架构与数据边界

- 前端使用 React 19、TypeScript 和 Milkdown Crepe，桌面与文件层使用 Tauri 2、Rust。日记正文以用户选择目录中的 Markdown 文件为唯一真实来源；附件位于同一根目录的 `assets/`。Git 与发布附件不得包含真实日记、附件、缓存或 `notes/`。
- UI 统一规范使用 `ThemePalette.tokens` 派生 primary/accent/ring 与 diary/sidebar 别名，主题强调色不再被各模块固定绿色覆盖；状态色、用户内容色与列表色独立。共享控件/弹窗/提示在 `components/ui/`，工具栏/设置行/列表菜单在 `shared/`，设计变量在 `styles/ui-system.css`。后续可见改动遵循设计规范，避免重新追加模块专属覆盖。
- macOS 与 Windows 共用业务逻辑和日记目录结构。系统打开链接/文件、安全读取附件由 `src-tauri/src/platform/` 门面分派到 `macos.rs`、`windows.rs`。Windows 打包差异在 `src-tauri/tauri.windows.conf.json`；自动检查在 `.github/workflows/check.yml`。
- 两个平台均无自动更新和云同步。升级安装程序不代替日记根目录备份。旧单文件日记批量导入仍是额外工作，不属于 M7。
- 1.9.0 起日记滑动只滚动正文，不换日期；前端相邻日记手势、预览与原生AppKit阶段监听已删除。打字机模式通过ProseMirror选区更新与独立控制器平滑居中，只持久化开关于localStorage，不改Markdown。`AppearancePreferences` 独立保存列表底色、正文行距和字距于应用 WebView 的 localStorage，不改动日记 Markdown。
- 左侧栏写作统计由 `DiaryStatistics` 从 `DiarySession.entries` 派生，只统计当前文件夹已保存且成功载入的日记；可见字符按 Markdown 解析后统计，并按日期、revision 与原文缓存。卡片位于设置分隔线上方，文件载入失败时提示数字不完整；统计不写入日记或额外数据库。

## 本次审查发现的待处理项

1. **新建文件回退已改为失败关闭（1.3.3）。** 已移除直接向最终路径复制的回退；硬链接不支持时返回错误并保留草稿。exFAT/FAT32 等目录的无覆盖原子发布仍待实现，当前不承诺支持。
2. **Windows 重解析点防护缺少专项验证。** `src-tauri/src/platform/windows.rs` 使用 `FILE_FLAG_OPEN_REPARSE_POINT` 打开附件，再检查 `file_type().is_symlink()`；目录和文件路径也用 `symlink_metadata` 检查。当前 Windows CI 主要证明编译、通用单元测试和打包成功，尚无 Windows 符号链接、目录联接或其他重解析点的专项用例。发布文档中的“拒绝目录联接”需要在 Windows 真机或 CI 中以用例证实；如需拒绝所有重解析点，应检查 [`FILE_ATTRIBUTE_REPARSE_POINT`](https://learn.microsoft.com/windows/win32/fileio/reparse-point-operations) 等 Windows 属性。
3. **窗口级验收未完成。** 首次选目录、中文输入、自动保存与失败恢复、标签/导航、附件打开、改日期、删除日记和小窗口布局仍需在真实 Windows 10/11 x64 设备上逐项检查；长路径和缺少 WebView2 的 Windows 10 也尚未实测。

以上待处理项是审查发现的风险或验证缺口，不表示 CI 或现有安装包已失败。修改实现前先用测试复现具体行为；版本状态变化后更新本文件与[平台支持文档](./Platform-Support.md)。

## 当前模块与存储边界

- 节点、词云、灵感和足迹分别使用 Nodes.json、WordCloud.json、Spark.json 和 Footprints.json。灵感 v1 首次编辑保存时写入 v2 并保留摘要命名的原文备份。禁止降级覆盖。离线字体位于 .diary-fonts/。
- 回响与对话在 Echoes/，隔离副本位于 Echoes/Recovery/。备份要保留文件身份扩展属性、附件、Trash 和历史备份。API 密钥只进系统钥匙串。真实 AI 鉴权、多屏和输入法等验收边界见[最新发布记录](releases/Release-1.13.0.md)。
- 历史实现、验证证据和当时的风险完整收录于[维护与验证历史](./history/Version-History.md)。另见[文档导航](./README.md)。

## 2.0.0 存储维护（2026-12-13，已发布）

- Cargo 统一输出到 `.cache/build/cargo-target`。使用[存储维护手册](./Storage-Maintenance.md)中的预览与清理命令，禁止整体删除 .cache 或 target。历史 bundle 和 releases 保留。
- 设置的文件与存储页按需统计工作区文件，提示备份和临时文件。界面偏好可手动备份到应用配置目录，并只补回缺失键。保留 localStorage 原读写路径。本机应用和桌面替身未替换。
- [正式发布](https://github.com/Yangsw0-0/Diary/releases/tag/v2.0.0)标签指向 `96420a6`。[发布 CI](https://github.com/Yangsw0-0/Diary/actions/runs/49079349512) 通过，Windows 跳过。公开 ZIP 与 releases/v2.0.0 下的归档大小和 SHA-256 一致。新增功能的原生窗口交互待复核。
