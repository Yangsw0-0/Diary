# 足迹与回响的实现和存储

## 本地数据

- 足迹使用工作区根目录的 `Footprints.json`。分类、条目、字段和经历均使用独立 ID，状态的语义码随分类名称修改保持稳定。分类字段更新后，已填写值保有旧定义，条目可显式迁移并保留原值。图片采用内容摘要去重，原图和可重新生成的封面缩略图存于 `assets/footprints/`。球面使用词云的投影、输入、惯性、背面剔除和碰撞管线，最多每组绘制 72 个对象。
- 回响使用 `Echoes/YYYY/YYYY-MM-DD.json`。日记首次关联时增加 macOS 扩展属性作为文件身份，日记的 Markdown 字节和修改时间保持原样。应用内原子保存和改日期保留身份。原日期副本和已删除日记的回响可恢复。外部工具替换文件、无法保留扩展属性的备份或同日重建会显示为待重新关联。
- 两种侧车文件均为版本 1，首次读取空目录时只返回空数据。Rust 限制读取大小，检查工作区、目录和文件类型，并以内容 SHA-256 作 revision。写入首先保存临时文件，再校验 revision 并原子提交。写失败保留会话草稿，冲突时可复制草稿、重新加载磁盘版本。发生不可恢复的多文件错误时保留源内容或副本。
- 日记引用保存编辑器投影原文、前后文、位置及原修订号。ProseMirror 事务映射优先核对原位置，重开时按原句和上下文核验。气泡通过装饰层绘制。删除、拆分、重复文字及外部改写在定位不可信时保留原引用并要求手动关联。
- 足迹统计读取经历，日记写作统计、标签和词云继续从原有 Markdown 链路派生。回响设置与草稿分开保存。角色和服务配置信息是本机偏好，草稿跟随对话侧车。

## 联网与凭据

- 网络命令在 Rust 调用 macOS HTTPS 客户端。约束端点、解析和固定已检查的地址，拒绝重定向，设置连接和总超时及体积限制。WebView CSP 保持现有权限。原生服务凭据按服务 ID 和基础端点保存在 macOS 钥匙串。请求密钥经标准输入交给 HTTPS 客户端，输出和错误只返回过滤后的内容。
- OpenAI 预设使用 Responses API，DeepSeek 预设使用 Chat Completions。自定义兼容服务可选这两种协议。模型可手填，测试连接会主动请求模型列表。OpenAI 请求设置 `store: false`，服务处理和保留数据的实际方式由各服务条款决定。每次确认发送以同一份预览快照构造请求。消息增量按工作区、日期、对话和请求编号写入，停止后保留已收到的文字。相关协议见 [OpenAI 响应事件](https://developers.openai.com/api/reference/resources/responses/streaming-events)、[DeepSeek Chat Completions](https://api-docs.deepseek.com/api/create-chat-completion/)。
- 电影以 TMDB 的读访问令牌搜索。动漫使用 AniList GraphQL，书籍使用 Open Library，游戏搜索中国区 App Store 软件目录的游戏分类，地点以 Open-Meteo 的 GeoNames 地名索引为准。地点适合查询城市和地名，细粒度场所可手写。游戏的 Apple 促销素材保持在商店端。识别为 GeoNames 聚落的条目具有可去重的城市编号。参考 [TMDB API 与署名](https://developer.themoviedb.org/docs/faq)、[AniList 使用条款](https://docs.anilist.co/guide/terms-of-use)、[Open Library 搜索](https://openlibrary.org/dev/docs/api/search)、[Apple 搜索](https://performance-partners.apple.com/search-api)、[Open-Meteo 地名检索](https://open-meteo.com/en/docs/geocoding-api)。
- TMDB 标志由 Travis Bell 制作，此处使用维基共享资源提供的同版 PNG 渲染，标志按原比例展示。参见 [原始文件和 CC BY-SA 4.0 授权](https://commons.wikimedia.org/wiki/File:Tmdb.new.logo.svg)。

## 兼容范围

前端沿用现有 Markdown 与 GFM 库，直接声明已有的 `remark-math` 和 KaTeX 依赖。Rust 无新增 crate。新模块随 macOS Apple 芯片 1.13.0 交付，Windows 继续使用已发布的 1.7.0。启用回响或日记关联的卷需要支持 macOS 扩展属性，对不支持的卷保留本地草稿并报告错误。
