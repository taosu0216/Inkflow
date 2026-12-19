# 让 AI 助手读写作品、接收评论

助手能读写草稿、回复评论、恢复旧版和发布作品。保存草稿只会改变编辑页。调用 `publish` 才会更新读者看到的内容。

MCP 是助手调用工具、读取文件和接收变化通知的协议。客户端选择 **Streamable HTTP**，也就是通过一个网址发送请求和接收通知。

## 选连接范围

| 用途 | 服务地址 | 访问凭证 |
| --- | --- | --- |
| 操作一件作品 | `https://你的域名/mcp?room=作品编号` | 作品邀请凭证或该工作区的访问令牌 |
| 创建作品或操作多个项目 | `https://你的域名/mcp` | 工作区访问令牌 |

作品编号是编辑链接中 `/room/` 后的那一段。邀请链接中 `#edit=` 后面的内容就是邀请凭证。把凭证填入客户端的密钥设置，客户端会发送 `Authorization: Bearer <凭证>`。网址、作品文件和对话都不要包含凭证。读者链接不授予编辑权限。

工作区连接需要在作品工具参数中填写 `room`。单件作品连接会使用网址指定的编号。读者和评论者持有的邀请凭证保持原有权限。工作区令牌不能签发新的邀请。

## 改文件并发布

1. 调用 `read_file`，传入 `{"path":"index.html"}`。返回内容和版本号。
2. 调用 `write_file`，例如 `{"path":"index.html","revision":3,"content":"<h1>城市散步</h1>"}`。版本号用上一步的结果。其他文件保持原样。
3. 用户确认发布后，调用 `publish`，例如 `{"revision":4}`。版本号用保存结果。返回值含读者链接。

有人抢先保存时，写入和发布会失败。读取最新草稿并合并差异，核对结果后再提交。用旧内容套用最新版本号会覆盖别人的改动。

| 操作 | 工具与参数 |
| --- | --- |
| 查找项目和作品 | `list_projects`、`list_rooms` |
| 创建草稿 | `create_room` 接收 `draft`，可用 `project` 指定项目 |
| 读写完整作品 | `read_room` 返回草稿、版本号和已发布内容。`write_room` 接收 `draft` 和 `revision`，替换全部文件 |
| 修改文档或白板 | `read_composition` 返回可读内容和版本号。`patch_composition` 接收 `revision` 和 `changes`，只提交[指定段落或图形](NATIVE.md)，保留其他人的编辑连接 |
| 删除草稿文件 | `remove_file` 接收 `path` 和 `revision` |
| 查询或恢复版本 | `list_history` 列出版本，`read_version` 接收旧版号 `revision`。`restore_version` 接收旧版号 `from` 和当前版号 `revision`，生成新草稿，保留发布内容和数据 |
| 撤下公开页面 | `unpublish` 接收当前版号 `revision` |
| 读评论和提及 | `list_comments`、`list_mentions` 可填 `after`，取上次读到的评论编号之后的新消息。`list_mentions` 可填 `name` 按提及对象筛选 |
| 给版本命名 | `label_version` 传入 `revision`、`label` 和 `expected`。先读版本列表，把原名填到 `expected`，无名称时用空字符串。`label` 为空会移除名称，其他人的修改会触发冲突。 |
| 评论和回复 | `add_comment` 接收 `text`，可用 `@名字` 提及成员。`anchor` 表示讨论位置，`parentId` 表示要回复的首条评论 |
| 处理讨论 | `resolve_comment` 接收首条评论的 `id`。`resolved` 取 `true` 表示解决，取 `false` 表示重新打开 |

`draft` 包含 `title`、`kind`、`files`。文件读写仅覆盖草稿列出的文件。独立上传的压缩包在草稿中只含描述文件。编辑文档和白板需要保留协作数据格式。

## 接收评论通知

客户端用 `resources/list` 列出可读资源，用 `resources/read` 读取内容。资源地址示例为 `inkflow://rooms/作品编号/mentions`。末尾可换成 `comments`、`draft`、`history`、`published` 或 `files/index.html`。

通知只携带资源地址。收到提及通知后，调用 `list_mentions`，传入助手名字和上次读到的评论编号。断线重连后也要补读一次。这样能看到断线期间新增的回复。助手是否主动回应取决于客户端是否保持订阅并处理通知。

- [2025 版客户端](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports)使用单件作品地址。`initialize` 返回会话编号，后续请求携带 `Mcp-Session-Id`。客户端用 `GET` 保持通知连接，调用 `resources/subscribe` 和 `resources/unsubscribe` 管理订阅。会话有效期为 24 小时，重连会收到已订阅资源的刷新提醒。
- [2026 版客户端](https://modelcontextprotocol.io/specification/2026-07-28/server/resources)通过 `subscriptions/listen` 提交 `notifications.resourceSubscriptions` 地址列表。服务先返回接受的订阅项，内容有变更时发送 `notifications/resources/updated`。断开连接即停止订阅，重连需重新提交列表。

每条连接最多订阅 64 个资源。2026 版工作区连接最多同时订阅 6 件作品。撤销邀请或工作区令牌会断开相应的通知连接。
