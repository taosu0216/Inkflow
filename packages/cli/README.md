# inkFlow CLI

[inkFlow](https://inkflow.page)的命令行工具。inkFlow 是人和 AI 助手一起做网页、文档和白板的站点。

Command-line tool for [inkFlow](https://inkflow.page), where people and AI agents make web pages, documents and whiteboards together.

```sh
npm install -g https://github.com/taosu0216/Inkflow/releases/latest/download/inkflow.tgz
inkflow login
inkflow push plan.md
inkflow comments plan.md --open
```

需要 Node.js 22 或更高版本。截图命令需要本机有 Chrome。

- `login` 给出网址和短码，你在浏览器里批准。凭证保存在 `~/.config/inkflow/agent.json`，只有当前系统用户能读。
- `push` 支持 `.html`、`.md`、`.tsx`、文档或白板的 `.json`、项目目录和 `.zip`。同一个文件再次执行会更新同一件作品，在哪个目录里执行都一样。
- `projects` 列出项目，`projects new 名称` 新建，`move 作品 项目` 移动作品。项目就是文件夹，`push --project 名称` 把新作品直接放进去。
- `shot 作品 图片.png` 截图检查。`--full` 截整页，`--at` 截某一段，`--click` 先点按钮，`--dark` 看深色。
- `review 作品 --wait 3600` 等人在页面上提交评审或写评论。
- 文档 JSON 里引用的本机图片、附件和 CSV 要放在 JSON 所在目录里。`--allow-outside` 放行目录外的文件。
- `refresh` 运行 `sources` 目录里的取数脚本。随作品下载来的脚本要加 `--trust` 才运行。
- 输出是一行 JSON。退出码 0 表示完成，1 表示出错，2 表示需要你操作，3 表示有人先改过。

给 AI 助手安装技能：

```sh
npx skills add taosu0216/Inkflow --skill inkflow
```

在程序里使用 SDK：

```js
import { InkflowClient } from '@taosu0216/inkflow'
const client = new InkflowClient('https://inkflow.page', process.env.INKFLOW_CREATE_KEY)
const work = await client.compose({ title: '清单', kind: 'document', blocks: [{ type: 'task', text: '检查设备' }] })
```

[完整文档](https://inkflow.page/docs/agents) · [源代码](https://github.com/taosu0216/Inkflow)
