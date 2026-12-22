# 上传和更新作品包

作品包可以包含多个网页、图片、源码和服务端代码。上传会生成草稿。点击「发布」才会更新公开链接。

## 从浏览器上传

1. 打开作品，点左侧栏顶部的空间名称，选择目标项目，再点「管理空间与项目」。
2. 点「上传 ZIP 作品包」，选择文件，填写名称，点「创建并打开」。
3. 检查页面、按钮和数据权限。点「inkFlow」→「发布」→「确认发布」，复制公开链接。

改版时，打开原作品，选择新 ZIP，点「更新当前作品」→「确认更新」。有编辑权限的人可以下载原包和源码。读者可以下载 `dist/` 下的全部文件。请移除私密内容，包括可能含有源码的 `.map` 文件。

## 准备 ZIP

ZIP 最外层必须有 `dist/`，入口是 `dist/index.html`。请勿给它加一层项目名目录。ZIP 最大 4 MiB，解压后最多 12 MiB、256 个文件。

| 位置 | 用途 |
| --- | --- |
| `dist/` | 浏览器能运行的网页、脚本、样式、图片、字体和音视频 |
| `src/` | 可选的项目源文件 |
| `server.js` | 可选的服务端代码。单个 UTF-8 文件，最大 1 MiB |
| `inkflow.json` | 可选的数据权限和外部服务清单 |
| 项目根目录 | 还可包含 `package.json`、`README.md`、`index.html`、`tsconfig.json`、`vite.config.ts` 或 `vite.config.js` |

请勿放入账号凭证、密钥、隐藏文件、文件链接或 `node_modules`。打包命令只读取表中的文件和目录，不运行项目脚本。

Vite 项目可用 `npm run build` 生成 `dist/`。请把依赖和资源编进作品。作品包支持多页和按需加载的脚本、样式。浏览器不编译 JSX，也不加载站外脚本。访问外部服务请用连接器。

## 页面、图片和表单

多页作品可用 `<a href="more/index.html">查看说明</a>` 或 `window.inkflow.openPage('/more/index.html')`。相对路径从当前网页所在目录算起，开头的 `/` 代表 `dist/`。

图片、音视频和背景可以用脚本拼接文件名。预加载或绘制到画布时，用 `inkflow.asset(path)` 取得浏览器能用的地址。它会忽略 `?` 后的查询参数，保留 `#` 指向的图标。找不到文件时返回原路径。

```js
const image = new Image()
image.src = inkflow.asset('/media/' + encodeURIComponent(name) + '.svg')
await image.decode()
```

文件名由用户输入时，请将选择限制在作品提供的文件内。脚本可访问整个 `dist/`。需要读取 JSON 时，请把数据编入脚本。浏览器不会把作品包当作可请求文件的网址。

表单支持必填校验、回车和提交按钮。请用 `onSubmit` 或 `submit` 事件处理表单，调用 `inkflow.run()` 保存数据。浏览器会阻止通过 `action` 把表单发往其他网址。

## 用命令行管理版本

命令需要 Node.js 24。请打开 inkFlow 代码仓库根目录。`./app` 是作品目录。检查和打包无需登录，输出 ZIP 必须使用新文件名。

```sh
node sdk/bundle.ts check ./app
node sdk/bundle.ts pack ./app ./app.zip
```

点左侧栏的「连接 AI 助手」→「生成凭证」。把凭证交给运行环境保存，供命令读取。请勿把凭证写进作品、脚本或聊天记录。

| 环境变量 | 内容 |
| --- | --- |
| `INKFLOW_ORIGIN` | inkFlow 服务地址，使用 HTTPS 或本机开发地址 |
| `INKFLOW_CREATE_KEY` | 当前空间的 Agent 凭证。创建、更新、下载和发布时都需要它 |
| `INKFLOW_PROJECT` | 可选的项目编号，留空使用当前项目 |

```sh
node sdk/bundle.ts push ./app "旅行清单"
node sdk/bundle.ts pull ./copy ./app
```

首次 `push` 创建草稿并返回作品链接。`pull` 把最新草稿和源码下载到新目录 `./copy`。修改并构建副本后，用 `push` 更新原作品。

```sh
node sdk/bundle.ts push ./copy
```

打开草稿链接检查效果。确认要公开作品后，运行发布命令。

```sh
node sdk/bundle.ts publish ./copy
```

发布命令会核对版本、名称和所有打包文件。其他人保存了新版本时，请用 `pull` 下载新副本，合并改动并重新构建。

本地文件 `.inkflow.local.json` 记录作品编号、服务地址和版本，不保存空间凭证。使用旧式创建授权或作品编辑邀请时，该文件会保存单个作品的编辑凭证。请把 `.inkflow.local.json*` 写入作品目录的 `.gitignore`。收到编辑邀请的人可以设置 `INKFLOW_ORIGIN` 和 `INKFLOW_INVITE_URL`，执行 `node sdk/bundle.ts pull ./copy`。

## 让按钮调用服务端代码

把下列网页保存为 `dist/index.html`。点击「计算」，页面会显示 42。

```html
<button>计算</button>
<script>
  document.querySelector('button').onclick = async function () {
    const result = await window.inkflow.run('/count', { value: 41 })
    this.textContent = result.answer
  }
</script>
```

把下列代码保存为 `server.js`。它接收一次 POST 请求，读取 JSON 参数，返回 JSON 结果。服务端入口使用 JavaScript 模块的默认导出。请将所需依赖编入这个文件。

```js
export default {
  async fetch(request, env) {
    const { value } = await request.json()
    return Response.json({ answer: value + 1 })
  }
}
```

应用需要保存记录或调用外部服务时，用 `inkflow.json` 声明名称和权限。

```json
{
  "collections": { "notes": "private", "orders": "server" },
  "connections": ["weather"],
  "serverConnections": ["change_order"]
}
```

| 权限 | 谁能读写 |
| --- | --- |
| `private` | 当前浏览器中的本人 |
| `public` | 访客可查看所有记录，每人只能改自己的记录 |
| `shared` | 访客可查看、修改和删除所有记录 |
| `server` | 只有作品的服务端代码能读写 |

连接器需要授权。`connections` 允许页面和服务端调用，`serverConnections` 只允许服务端调用。服务端用 `env.inkflow.call('weather', input)` 调用操作。请勿把外部服务密钥写入代码。

```js
const { data } = env.inkflow
await data.put('notes', 'plan', { text: '去海边' })
const notes = await data.list('notes')
await data.remove('notes', 'plan')
```

订单、库存等记录可用 `server`。服务端需要核对操作者身份和输入内容。匿名访客的编号与浏览器有关，不能证明团队成员身份。只有空间里的所有者和编辑能修改订单时，服务端可用这段判断。

```js
const actor = await env.inkflow.actor()
if (!actor.member || !['owner', 'edit'].includes(actor.role)) {
  return Response.json({ error: 'forbidden' }, { status: 403 })
}
```

多条记录必须一起保存时，用 `env.inkflow.data.batch(commands)`。一次最多 16 条写入或删除。任何一条的版本不符，整组改动都会取消。外部服务的操作不在这组改动内。
