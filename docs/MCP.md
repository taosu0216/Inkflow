# 让 AI 助手读写作品、接收评论

| 助手的条件 | 用什么 | 怎么开始 |
| --- | --- | --- |
| 能执行命令 | 命令行工具 | 把 `https://你的域名/llms.txt` 发给助手 |
| 支持 MCP | MCP 连接 | 在左侧栏的「连接 AI 助手」复制对应助手的设置 |
| 要写脚本 | [SDK](SDK.md) | 生成凭证，放进环境变量 |

## 命令行工具

```sh
npm install -g https://github.com/taosu0216/Inkflow/releases/latest/download/inkflow.tgz
inkflow login
inkflow push plan.json
inkflow review plan.json --wait 3600
```

站点也提供同一个工具的单文件版本，地址是 `/inkflow.mjs`。

需要 Node.js 22 或更高版本。`login` 给出网址和短码，你在浏览器里批准后，凭证保存在 `~/.config/inkflow/agent.json`，只有当前系统用户能读。`push` 会在当前目录的 `.inkflow/works.json` 记下本地文件对应哪件作品，文件在别的目录时也在它旁边记一份。之后在哪个目录里 `push` 这个文件，都会更新同一件作品。返回里写明作品有没有公开、读者看到的是哪一版。没收到答复时先查有没有存上，再决定要不要重发。文档和白板只提交有变化的段落或图形。

`shot` 用本机的 Chrome 打开草稿并截图，同时列出页面里的脚本报错。网页会按电脑和手机两种宽度各检查一遍，列出太小的字、看不清的颜色、被切掉或竖着排的字、大块空白和太小的按钮。助手先改好再交给你。`--full` 从上到下一屏一张，`--at` 从指定的文字开始截，`--click` 先点网页里的按钮再截，`--dark` 用深色外观。它使用独立的临时浏览器窗口，只能打开这一件作品。

| 命令 | 用途 |
| --- | --- |
| `review 作品 --wait 秒数` | 等用户提交评审，返回决定和未解决的评论。`--peek` 只看，不标记收到 |
| `changes 作品 --since 版本` | 列出文档或白板从那个版本以来的变化 |
| `refresh 文档.json` | 运行旁边 `sources` 目录里的脚本，更新图表和数据表。脚本只在本机运行 |
| `preview http://localhost:端口` | 给本机正在运行的网页加评论按钮。只能在本机用，源码行号只支持 React 开发模式 |
| `install --hooks` | 改 `~/.claude/settings.json`（设置了 `CLAUDE_CONFIG_DIR` 时改那个目录里的），让 Claude Code 开始对话时看到没处理的反馈。原文件留备份 |

`push` 文档时，图片字段和附件块的 `src` 可以写本地路径，`records` 可以用 `csv` 字段指向 CSV 文件。这些文件要在 JSON 所在目录里，目录外的要加 `--allow-outside`，只在用户同意后用。随作品下载来的取数脚本，`refresh` 要加 `--trust` 才运行。完整步骤见[处理评审和评论](../public/guide/comments.md)。

技能是助手在合适时自动读取的说明文件。用 `npx skills add taosu0216/Inkflow --skill inkflow` 安装后，直接说「用 inkFlow 做一份方案」就可以。更新技能用 `npx skills update inkflow`。`inkflow --version` 会说命令行工具有没有新版本。`inkflow help` 列出全部命令。

退出码 0 表示完成，1 表示出错，2 表示需要你操作，3 表示有人先改过。

## 登录和撤销

命令行和 MCP 使用同一个批准页面。页面显示助手自己填写的名称、短码或返回地址，由你选择允许使用的空间。请核对短码，不是自己发起的请求要拒绝。短码 10 分钟内有效，只能用一次。

批准后助手得到一个空间凭证，权限和你在该空间的成员权限相同，30 天后失效。在左侧栏的「连接 AI 助手」里可以随时撤销。助手不能批准其他助手，也不能邀请成员。

## MCP 连接

打开作品的人能看到助手在场。助手改动文档或白板时，它的名字和光标出现在改过的段落、图形旁边，30 秒没有新动作就离开。名字取自登录时的程序名，命令行工具会识别 Claude Code、Codex、Cursor、Gemini CLI 等，也可以用 `--as 名字` 指定。版本记录写成「Codex（小林）」，括号里是授权的人。名字只用来显示，不影响权限。

助手能读写草稿、回复评论、恢复旧版和发布作品。保存草稿只会改变编辑页。调用 `publish` 才会更新读者看到的内容。

MCP 是助手调用工具、读取文件和接收变化通知的协议。客户端选择 **Streamable HTTP** 类型。

## 选连接范围

| 用途 | 服务地址 | 访问凭证 |
| --- | --- | --- |
| 操作一件作品 | `https://你的域名/mcp?room=作品编号` | 作品邀请凭证或该工作区的访问令牌 |
| 创建作品或操作多个项目 | `https://你的域名/mcp` | 在浏览器里批准，或填写工作区访问令牌 |

作品编号是编辑链接中 `/room/` 后的那一段。邀请链接中 `#edit=` 后面的内容就是邀请凭证。把凭证填入客户端的密钥设置，客户端会发送 `Authorization: Bearer <凭证>`。网址、作品文件和对话都不要包含凭证。读者链接不授予编辑权限。

工作区连接需要在作品工具参数中填写 `room`。单件作品连接会使用网址指定的编号。读者和评论者持有的邀请凭证保持原有权限。工作区令牌不能签发新的邀请。

支持登录的客户端会打开批准页面，不用填写凭证。连接时，服务会告诉助手使用步骤和规则。助手调用 `guide` 可以按主题读取写法。

## 改文件并发布

1. 调用 `read_file`，传入 `{"path":"index.html"}`。返回内容和版本号。
2. 调用 `edit_file`，例如 `{"path":"index.html","revision":3,"edits":[{"old_text":"<h1>散步</h1>","new_text":"<h1>城市散步</h1>"}]}`。版本号用上一步的结果。`old_text` 必须只出现一次。其他内容保持原样。
3. 用户确认发布后，调用 `publish`，例如 `{"revision":4}`。版本号用保存结果。返回值含读者链接。

有人抢先保存时，写入和发布会失败。读取最新草稿并合并差异，核对结果后再提交。用旧内容套用最新版本号会覆盖别人的改动。

| 操作 | 工具与参数 |
| --- | --- |
| 查写法和限制 | `guide`，`topic` 填主题 |
| 查找项目和作品 | `list_projects`、`list_rooms`。`list_rooms` 的 `query` 搜标题和正文，返回匹配的 `excerpt`。单件作品连接只按名称筛选 |
| 归类作品 | `create_project` 接收 `name` 和 `workspace`，新建项目。`move_room` 接收 `room` 和 `project`，把作品移到另一个项目。工作区连接才有 |
| 创建草稿 | `create_document` 和 `create_board` 创建文档、白板，`create_room` 创建网页。可用 `project` 指定项目 |
| 新增或替换文件 | `write_file` 接收 `path`、`content` 和 `revision` |
| 读写完整作品 | `read_room` 返回草稿、版本号和已发布内容。`write_room` 接收 `draft` 和 `revision`，替换全部文件 |
| 修改文档或白板 | `read_composition` 返回可读内容和版本号。`patch_composition` 接收 `revision` 和 `changes`，只提交[指定段落或图形](NATIVE.md)，保留其他人的编辑连接 |
| 删除草稿文件 | `remove_file` 接收 `path` 和 `revision` |
| 查询或恢复版本 | `list_history` 列出版本，`read_version` 接收旧版号 `revision`。`restore_version` 接收旧版号 `from` 和当前版号 `revision`，生成新草稿，保留发布内容和数据 |
| 撤下公开页面 | `unpublish` 接收当前版号 `revision` |
| 读评审 | `read_feedback` 返回还没处理的几轮，并标记收到。`peek` 为 `true` 时只看。`asked` 是正文里 @AI 助手 的几行。网页上直接试改的项带 `element`，写进代码后传 `done`（轮号），页面上的试改才撤掉 |
| 等评审 | `wait_feedback` 最长等 50 秒，用户提交后返回。`submitted` 为 `false` 时再调一次 |
| 看用户改了什么 | `list_changes` 接收你上次保存后的版本号 `since`，只支持文档和白板 |
| 上传图片 | `upload_image` 接收 `data`（图片的 base64，最大约 700 KiB），返回 `src` |
| 查可用的连接器 | `list_connections` 返回每个操作的 `id`、`inputs`、能否做成实时数据（`live`）和已授权的范围（`linked`）。助手不能代为授权 |
| 读实时数据 | `read_live` 返回文档里 `live` 内容块现在取到的数据，可用 `id` 只读一块。取不到时返回原因。空间凭证读不到个人连接器 |
| 等新评论 | `wait_comments` 最长等 50 秒，有新评论就返回 |
| 读评论和提及 | `list_mentions` 只读评论里的提及。正文里的 @AI 助手 用 `read_feedback` 读。返回值里的 `place` 说明评论指向哪个段落、图形或屏幕位置。`list_comments` 可填 `open` 只看未解决的讨论。`list_comments`、`list_mentions` 可填 `after`，取上次读到的评论编号之后的新消息。`list_mentions` 可填 `name` 按提及对象筛选 |
| 给版本命名 | `label_version` 传入 `revision`、`label` 和 `expected`。先读版本列表，把原名填到 `expected`，无名称时用空字符串。`label` 为空会移除名称，其他人的修改会触发冲突。 |
| 评论和回复 | `add_comment` 接收 `text`，可用 `@名字` 提及成员。`anchor` 表示讨论位置，`parentId` 表示要回复的首条评论 |
| 处理讨论 | `resolve_comment` 接收首条评论的 `id`。`resolved` 取 `true` 表示解决，取 `false` 表示重新打开 |

参数有误时，工具返回出错的位置和可用的写法，助手可以改正后重试。

`draft` 包含 `title`、`kind`、`files`。文件读写仅覆盖草稿列出的文件。独立上传的压缩包在草稿中只含描述文件。编辑文档和白板需要保留协作数据格式。

## 接收评论通知

客户端用 `resources/list` 列出可读资源，用 `resources/read` 读取内容。资源地址示例为 `inkflow://rooms/作品编号/mentions`。末尾可换成 `comments`、`feedback`（评审结果）、`draft`、`history`、`published` 或 `files/index.html`。

通知只携带资源地址。收到提及通知后，调用 `list_mentions`，传入助手名字和上次读到的评论编号。断线重连后也要补读一次。这样能看到断线期间新增的回复。助手是否主动回应取决于客户端是否保持订阅并处理通知。

- [2025 版客户端](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports)使用单件作品地址。`initialize` 返回会话编号，后续请求携带 `Mcp-Session-Id`。客户端用 `GET` 保持通知连接，调用 `resources/subscribe` 和 `resources/unsubscribe` 管理订阅。会话有效期为 24 小时，重连会收到已订阅资源的刷新提醒。
- [2026 版客户端](https://modelcontextprotocol.io/specification/2026-07-28/server/resources)通过 `subscriptions/listen` 提交 `notifications.resourceSubscriptions` 地址列表。服务先返回接受的订阅项，内容有变更时发送 `notifications/resources/updated`。断开连接即停止订阅，重连需重新提交列表。

每条连接最多订阅 64 个资源。2026 版工作区连接最多同时订阅 6 件作品。撤销邀请或工作区令牌会断开相应的通知连接。
