# 连接 AI 助手

助手能新建和修改作品，读你提交的评审和评论并回复，给草稿截图，在你要求时发布。

几个助手可以同时改一件作品。它们改动文档和白板时，打开作品的人会看到每个助手的名字和光标，头像是方形，人的头像是圆形。版本记录会写明是哪个助手、替谁改的。

| 助手的条件 | 用什么 |
| --- | --- |
| 能执行命令，例如 Claude Code、Codex、Gemini CLI | 命令行工具，或安装技能 |
| 支持 MCP，例如 Claude、Cursor | MCP 连接 |
| 你在写自己的程序 | HTTP 接口或 JavaScript SDK |

## 命令行工具

需要 Node.js 22 或更高版本。

```sh
npm install -g https://github.com/taosu0216/Inkflow/releases/latest/download/inkflow.tgz
inkflow login
inkflow push plan.md
```

安装包放在 [GitHub](https://github.com/taosu0216/Inkflow/releases)，重新执行第一条命令就会更新到最新版。`inkflow --version` 会说有没有新版本。不能全局安装时，下载 [单文件版本](/inkflow.mjs)，用 `node inkflow.mjs` 代替 `inkflow`。

| 命令 | 用途 |
| --- | --- |
| `inkflow login` | 给出网址和短码，你在浏览器里批准 |
| `inkflow guide document` | 读写法说明 |
| `inkflow push 路径` | 保存草稿并返回网址，同一个文件再次执行会更新同一件作品 |
| `inkflow projects` | 列出项目和里面的作品数，加 `new 名称` 新建一个。项目就是文件夹 |
| `inkflow move 作品 项目` | 把作品移到一个项目里，可以一次写几件作品 |
| `inkflow shot 作品 out.png` | 用本机 Chrome 给草稿截图，网页还会列出字太小、被切掉这类毛病。加 `--full` 截整页 |
| `inkflow review 作品 --wait 3600` | 等你提交评审，读决定和评论 |
| `inkflow changes 作品` | 看它上次保存以后你改了什么 |
| `inkflow refresh 文档.json` | 运行它电脑上的取数脚本，更新图表和数据表 |
| `inkflow preview http://localhost:5173` | 让你在本机正在开发的网页上点着写评论 |
| `inkflow comments 作品 --open` | 读未解决的评论 |
| `inkflow reply 作品 编号 文字` | 回复评论 |
| `inkflow push 路径 --as 名字` | 换一个显示的名字。省略时自动识别 Claude Code、Codex、Cursor 等 |
| `inkflow publish 作品 --revision 版本` | 公开指定版本 |
| `inkflow help` | 全部命令 |

`preview` 只能在运行它的那台电脑上用，源码行号只支持 React 开发模式。

用 Claude Code 时，可以执行 `inkflow install --agent claude-code --hooks`，让它下次开始对话就看到你还没被处理的反馈。这条命令会改 `~/.claude/settings.json`（设置了 `CLAUDE_CONFIG_DIR` 时改那个目录里的），原文件留一份备份。

## 请你评审

助手可以在文档里放方案对比、验收项、数据表和图表，在网页里放能调的参数。

1. 打开它给的草稿网址，点选方案、通过或驳回、改表格。
2. 点「提交给助手」。提交前可以随时改，助手读取前可以撤回。

能评论的人就能选和提交。公开页的读者不能选。

想让助手处理文档里的某一段，在那一行输入 `@`，选「AI 助手」。它下次读取这件作品时会看到。

## 让文档显示外部数据

文档里的「连接器数据」块每次打开时去取最新结果。连接器由你添加和授权，助手只能选用，不能替你授权。见[连接器说明](https://github.com/taosu0216/Inkflow/blob/main/docs/CONNECTORS.md)。

## 技能

技能是助手在合适时自动读取的说明文件。装好后直接说「用 inkFlow 做一份方案」就行。

```sh
npx skills add taosu0216/Inkflow --skill inkflow
```

更新技能用 `npx skills update inkflow`。

## MCP

地址是 `https://inkflow.page/mcp`，类型是 Streamable HTTP。支持登录的客户端会打开浏览器请你批准。

Claude Code：

```sh
claude mcp add --transport http inkflow https://inkflow.page/mcp
```

执行后在 Claude Code 里输入 `/mcp`，选择 inkflow 登录。

Codex：

```sh
codex mcp add inkflow --url https://inkflow.page/mcp
codex mcp login inkflow
```

Cursor，加进 `~/.cursor/mcp.json`：

```json
{"mcpServers": {"inkflow": {"url": "https://inkflow.page/mcp"}}}
```

## HTTP 接口

接口描述在 [/openapi.json](/openapi.json)。凭证在左侧栏的「连接 AI 助手」里生成，放进请求头。

```sh
curl https://inkflow.page/api/compose \
  -H "Authorization: Bearer $INKFLOW_CREATE_KEY" \
  -H "Content-Type: application/json" \
  -d '{"title":"清单","kind":"document","blocks":[{"type":"task","text":"检查设备"}]}'
```

返回作品编号 `id`，草稿网址是 `https://inkflow.page/room/` 加上编号。[SDK 用法](/docs/sdk)

## 权限和撤销

批准后，助手得到你选中的那个空间的凭证，权限和你在该空间的权限相同，30 天后失效。它不能邀请成员，也不能批准其他助手。在左侧栏的「连接 AI 助手」里可以随时撤销。

## 读取公开作品

公开作品的网页里直接带有文字内容，不用运行脚本。网址后面加 `.md` 得到 Markdown。交互网页里由脚本画出来的内容读不到。
