# 存储与发布维护

[文档导航](README.md) · [用户备份说明](Diary-User-Guide.md) · [发布记录](releases/README.md)

## 本机开发

在已准备项目本地工具链的 macOS 终端中，从仓库根目录执行 `source scripts/dev-env.sh`。该脚本只配置当前终端，不安装工具。Cargo 从根目录和 src-tauri 启动时均使用 .cargo/config.toml 指定的 `.cache/build/cargo-target`。外部传入的 CARGO_TARGET_DIR 优先级更高，应先核对。用 `cargo metadata --no-deps --format-version 1 --manifest-path src-tauri/Cargo.toml` 检查 target_directory。

| 层次 | 路径与保留规则 |
| --- | --- |
| 可重建 | `.cache/build/cargo-target`、dist、Vite、Vitest、TypeScript 和 Node 编译缓存。每次大版本或构建候选超过 10 GiB 时预览。 |
| 历史构建 | `.cache/tauri-target`、`.cache/cargo-target`、`src-tauri/target` 仅供兼容扫描，保留 bundle、Cargo 标志及未知项目。 |
| 依赖和工具 | .cache/cargo、.cache/rustup、.cache/npm、node_modules、.venv 保留。新增独立工具可放 .tools。 |
| 测试 | 新建虚构工作区放 .fixtures，临时测试放 .cache/tmp。原有浏览器配置、测试日记和历史会话保留原位。 |
| 开发日志 | 需要留存时重定向到 `.cache/logs/diary-<任务>.log`，同任务覆盖。手动清理只针对该格式。超过 30 天的日志进入候选，较新的日志按时间从新到旧分配 100 MiB 预算，超额时保留最近 24 小时及预算内第一份日志。旧版散落日志不自动删除。 |
| 归档 | 仓库根目录 `releases/v<版本>/` 永久保留，不进 Git。文档目录 docs/releases 只存说明。 |

## 清理前后

1. 退出 Diary、IDE 构建任务、Vite 和测试进程，确认日记根目录不在构建输出下。先运行 `npm run storage:test` 测试保护规则。
2. 运行 `npm run storage:audit` 或 `npm run storage:clean:preview`。逐项核对绝对路径和预计释放量。按 inode 去重，仍在外部链接的文件计零。共享数据块与快照会影响磁盘实际变化。
3. 经确认执行 `npm run storage:clean:build`。日志单独使用 `npm run storage:audit -- --logs` 预览，经确认才执行 `npm run storage:clean:logs`。没有定时删除。Windows 只提供预览。
4. 再次预览和核对发布包。下次编译会重建缓存。遇到保护项、链接、进程检查失败或文件变动时先检查原因。逐文件删除无法回滚，中断后先重新预览。

清理工具没有自定义目标参数。禁止整体删除 .cache、.tmp、target，禁止把真实工作区放在构建输出中。开发工具不清理 WebKit、系统日志、聊天附件、钥匙串或任何应用外部目录。

## 应用数据与恢复

文件与存储页通过 storage_report 在后台按需扫描已选根目录，仅统计已知类型。临时文件由正常保存流程清理，异常中断留下的文件可能含唯一草稿。Spark 迁移原件、节点备份、Echoes/Recovery、Trash 及临时文件均不按日期回收。检查恢复前退出应用，连同扩展属性复制整个工作区，保留原件。

界面偏好按用户操作备份至应用配置目录下的 display-preferences.v1.json。只接受规定的八个显示键，限制 256 KiB，原子写入并回读验证，已有损坏或未知版本时拒绝替换。恢复只补缺失项。应用仍使用原 localStorage，AI 凭据留在钥匙串。调试日志使用插件默认 40,000 字节上限和 KeepOne，正式版未启用该插件。

## 发布核验

1. 将正式 macOS ZIP 和 SHA256SUMS.txt 留在根目录的版本归档中。保留旧版本，首次构建和最终发布版分开核验。
2. 在 macOS 执行 `npm run release:verify`。该命令只读检查现有版本目录，要求当前版本存在，核对 ZIP 完整性、SHA-256、内部版本和标识。另行确认架构、签名、包内成员和公开资产摘要。
3. 更新[版本索引](releases/README.md)和[项目记忆](Diary-Project-Memory.md)。安装时先退出旧版，核对实际启动入口指向稳定安装位置。切勿删除仍被替身引用的旧程序。安装操作需另获项目外写入许可。
