# 灵感、标签排版与字体实施记录

基线：已发布1.10.0；仅macOS，不改节点轮盘、不访问真实日记。

1. 核对Spark独立保存、冲突、关闭和换目录链；保持仓库端口不变。
2. Spark v2：全局属性定义（稳定ID、名称、类型、候选项、归档状态），默认定义ID列表；每张便签保存属性ID/定义ID及名称、类型、候选项快照和原始字符串值，另存背景槽位0..5。v1内存迁移保留原文、属性顺序和ID，按名称合并为文本定义，以最近修改便签的结构初始化默认。首次编辑后才写v2。未知版本拒绝覆盖。
3. 属性定义集中在设置管理；单张增删同时记住下一张的默认结构。默认开关只影响新建；删除定义采用归档并移出默认，不删除旧值。改类型不强制转换原值，不能解析时保留原文并提供独立文本属性恢复。
4. 卡片高度受限、标题/属性优先、ResizeObserver测量摘要可用行数；选色器作为卡片容器子级、在按钮外，支持悬停/焦点。列表上下文菜单及键盘按钮删除，明确确认；删除失败回滚便签并保留其他草稿。
5. 标签：原始切片保持不变；仅对普通顶层段落在解析丢掉的行首空格作AST显示补偿，不改代码/列表/引用结构；段落内使用可自动换行的空白保留样式，共享行/字距变量。
6. 字体：独立UI/内容偏好与共享FontLibrary；使用FontFace二进制离线加载，失败/缺字回退。支持TTF/OTF/WOFF/WOFF2单个或多文件，不处理ZIP（先手动解压）；每个20MiB、总100MiB、最多30个，签名/类型/普通文件/受限路径检查。用户文件存根目录.diary-fonts，不进Git或发布包；界面文件名作为显示名称，可预览并分别应用。字体选择应用本机持久化，换目录找不到字体自动回退。
7. 回归：迁移/类型/默认/失败保存与删除恢复；摘要/选色/菜单键盘；标签空格结构/排版；字体隔离/回退/导入异常；完整类型、lint、测试、生产构建、原生fmt/clippy/tests。

参考：FontFace ArrayBuffer及document.fonts使用官方[MDN说明](https://developer.mozilla.org/en-US/docs/Web/API/CSS_Font_Loading_API)，不引入运行时网络字体或新依赖。字体下载页见Google Fonts、Fontsource；用户自行核对许可证和中文字形。

## 已验证事实与边界

- 166项前端测试及类型/格式/lint/生产构建通过；Rust新增字体路径/签名/大小/去重/链接拒绝与Spark v2原文备份用例，31项通过，严格clippy通过。
- 浏览器纯内存示例：1280与760px卡片摘要按容器重新截断；760px时内容区clientWidth/scrollWidth均570，无横向溢出；右键菜单不打开、六槽选色不打开、保存成功返回列表、列表候选项继承且新值留空、亮暗显示已核对。
- 标签普通段首两空格与全角空格留在DOM；普通段落无自动缩进。设置行距2.4、字距3px后，p/li/blockquote实测均38.4px与3px；代码继续独立等宽排版。
- 实际FontFace加载项目既有Geist WOFF2；UI选择等宽、内容选择衬线/导入字体时，导航与正文computed font-family分离，中文由系统回退。没有下载或提交用户字体。
- 首次v1→v2保存前保留原文Spark.v1-<revision>.backup.json，备份拒绝链接/覆盖，已有备份内容须一致；文件上限16MiB，为迁移元数据留空间。
- 原生macOS文件/日期/颜色选择器、中文输入法、多屏高DPI与长时间使用尚需实际窗口核对。未访问或迁移真实日记、灵感；不改节点轮盘，不构建Windows。

## 主要文件职责

- `src/domain/Spark.ts`：v1→v2内存迁移、定义/属性快照/默认结构、类型和值校验；`src/application/SparkSession.ts`：串行保存、结构继承、定义协调及删除失败恢复；`src-tauri/src/sparks.rs`：revision、原文备份与原子写。
- `src/features/spark/SparkCard.tsx`、`SparkPropertyInput.tsx`、`SparkPanel.tsx`：卡片几何/菜单/选色、类型输入、详情保存流程；`features/settings/SparkSettings.tsx`集中管理定义，`SparkPalette.ts`负责独立六槽偏好。
- `FontPreferences.ts`隔离UI/内容选择，`FontLibrary.ts`协调字体网关与加载/回退/生命周期，`TauriFontGateway.ts`解码IPC与错误，`src-tauri/src/fonts.rs`负责受限离线字体文件。`FontSettings.tsx`只呈现和调用接口。
- `features/tags/tagMarkdown.ts`恢复显示空格；`app/app-shell.css`共享内容排版并限制字体作用域；`SettingsCatalog.ts`注册新分类，组合根/根组件接入服务及目录生命周期。
