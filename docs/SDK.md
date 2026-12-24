# 从空目录写一件作品

做单件作品可以用[命令行工具](MCP.md)，不用写脚本。

**助手写项目，作品按声明使用平台提供的能力。** 写代码的助手负责建草稿、测试、发布。读者打开作品后，网页只能调用作品获准使用的数据和外部操作。访问凭证留在助手运行环境中。

## 先创建一份可试用的草稿

需要 Node.js 24。浏览器打开 inkFlow，从左侧栏的「连接 AI 助手」复制说明，把访问凭证放进环境变量 `INKFLOW_CREATE_KEY`。生成凭证的人决定权限，凭证有效期为 30 天，可以撤销。`INKFLOW_PROJECT` 指定项目，省略时使用当前项目。

```sh
export INKFLOW_ORIGIN=https://inkflow.page
curl -fsS "$INKFLOW_ORIGIN/sdk.js" -o inkflow-sdk.mjs
```

把下面的脚本保存为 `create.mjs`，用 `node create.mjs` 运行。示例会创建一张可修改、刷新后能保留进度的阅读卡。它不发布作品。

```js
import { InkflowClient } from './inkflow-sdk.mjs'

const { INKFLOW_ORIGIN, INKFLOW_CREATE_KEY, INKFLOW_PROJECT } = process.env
if (!INKFLOW_CREATE_KEY) throw Error('请先设置空间访问凭证')
const client = new InkflowClient(INKFLOW_ORIGIN, INKFLOW_CREATE_KEY)

const project = {
  title: '阅读进度',
  kind: 'html',
  files: {
    'inkflow.json': JSON.stringify({ collections: { reading: 'private' } }),
    'index.html': `<main><h1>沿河散步</h1>
      <button disabled>读完本章</button> <output>正在读取进度</output></main>
      <script type="module">
        const button = document.querySelector('button')
        const status = document.querySelector('output')
        const data = window.inkflow.data
        function render(rows) {
          const row = rows.find(r => r.key === 'chapter')
          const done = row?.value.done === true
          button.textContent = done ? '标为未读' : '读完本章'
          button.disabled = false
          status.textContent = done ? '已读' : '未读'
          button.onclick = async () => {
            button.disabled = true
            try {
              render(await data.put('reading', 'chapter', { done: !done }, row?.version ?? 0))
            } catch (error) {
              status.textContent = error.code === 'conflict'
                ? '其他窗口已改动，请刷新查看。' : '保存失败，请重试。'
              button.disabled = error.code === 'conflict'
            }
          }
        }
        try { render(await data.list('reading')) }
        catch { status.textContent = '读取失败，请刷新。' }
      </script>`,
  },
}
const room = await client.create(project, undefined, INKFLOW_PROJECT)
console.log({ id: room.id, revision: room.revision })
```

保存返回的作品编号。授权空间成员可以打开 `/room/作品编号` 检查。新建个人空间可用 `const space = await createWorkspace(origin, '创作者')`，该函数也由下载的模块导出。把 `space.token` 存进密钥管理器。用 `await space.signInUrl()` 生成一次性登录链接，创建人须在 10 分钟内打开。已有项目时，优先用原空间的授权。

## 试用、交接和发布

```js
// 以下片段复用上面的 client。id 是保存过的作品编号。
const target = { id, key: '' }
const { draft, revision } = await client.read(target)
const discussions = await client.comments(target)
const versions = await client.history(target)
```

| 操作 | 调用 | 结果 |
| --- | --- | --- |
| 列出作品 | `client.rooms(projectId)` | 返回该项目的作品列表 |
| 列出和新建项目 | `client.session()`、`client.createProject(name, workspaceId)` | 项目就是文件夹。`session()` 返回空间和里面的项目 |
| 移到别的项目 | `client.moveToProject(target, projectId)` | 只能在同一个空间里移动，网址和权限不变 |
| 识别站点能力 | `client.discover()` | 返回当前支持的接口及容量 |
| 查看我的权限 | `client.readWithAccess(target)` | `access` 表示编辑、评论或阅读权限。只有 `canInvite` 为真时才能签发和收回邀请 |
| 邀请同伴编辑 | `client.inviteUrl(await client.grant(target, 'edit'))` | 得到同一份草稿的编辑邀请，也允许发布。仅交给共同创作者。省略权限时默认只允许评论 |
| 收回邀请 | `client.invites(target)`、`client.revoke(target, inviteId)` | 按邀请编号收回该链接。其他邀请继续有效 |
| 保存 | `client.save(target, draft, revision)` | 返回新的版本号，只改变草稿 |
| 命名 | `client.renameVersion(target, n, name, oldName)` | 传旧名防止覆盖他人的命名。未命名传空字符串 |
| 看旧稿与恢复 | `client.version(target, n)`、`client.restore(target, n, revision)` | 恢复创建新草稿，保留中间版本 |
| 让同伴看到是谁在改 | `new InkflowClient(origin, token, '整理助手')` | 第三个参数是显示给在场者的名字。省略时用凭证的名称 |
| 评论、回复和解决 | `client.comment(target, text, {author, parentId, anchor})`、`client.resolve(target, commentId)` | 回复传首条评论编号。订阅提及见 [MCP](MCP.md) |
| 查能点名的成员 | `client.people(target)` | 返回 `{people:[{id,name,role}]}`。凭链接访问时为空。把 `id` 写进文档的 `mention` |
| 读评审结果 | `client.feedback(target)` | `entries` 是每一处现在的选择，`rounds` 是提交过的几轮。网页上还没交出的试改不在其中，要用 `client.trials(target)` |
| 做一个选择 | `client.decide(target, id, kind, value, {note, author})` | `kind` 为 `pick`、`answer`、`verdict`、`cell`、`values`。需要评论权限，`null` 清除 |
| 提交和撤回一轮 | `client.submitFeedback(target, {note})`、`client.withdrawFeedback(target, n)` | 只能撤自己提交的，能编辑的人可以撤任何人的。助手读取后不能撤回 |
| 标记收到 | `client.receiveFeedback(target, n)` | 需要编辑权限。第 n 轮和更早的轮次一起算收到 |
| 传图和取图 | `client.uploadImage(target, bytes)`、`client.image(target, src)` | 上传返回 `asset:` 地址。取公开版的图片时第三个参数传 `true` |
| 传文件 | `client.uploadAsset(target, bytes)`、`client.assetLink(target, src)` | 任何类型，单个 25 MiB。`assetLink` 给出不带请求头也能打开的地址 |
| 搜索作品 | `client.search(query, projectId)` | 搜标题和正文，`excerpt` 是匹配的那一段 |
| 发布 | `client.publish(target, revision)` | 确认发布后，读者打开 `client.publicUrl(id)` |
| 撤下 | `client.unpublish(target, revision)` | 原链接停止提供作品。再发布时恢复同一地址 |

所有网络调用返回 Promise。并发版本冲突会返回 `RequestError`，状态为 409。保留本地改动，重新读取、合并和验收。用旧稿配新版本号会覆盖同事的内容。原生文档和白板优先用 [局部修改](NATIVE.md) 保留在线编辑状态，完整项目用 [ZIP 接口](BUNDLE.md)。

用 Playwright 验收未公开作品，可给一扇独立浏览器窗口签发 20 分钟、仅限这件作品的访问权。此权限不赋予公开页成员身份。

```js
const context = await browser.newContext()
try {
  const url = await client.preparePreview(target, context.request)
  const page = await context.newPage()
  await page.goto(url)
  const app = page.frameLocator('iframe[title="作品预览"]')
  await app.getByRole('button', {name: '读完本章'}).click()
  await app.getByRole('button', {name: '标为未读'}).waitFor()
} finally {
  await context.close()
}
```

要验证公开权限，用新窗口打开读者页。需要成员身份时，先用团队邀请加入该空间。不要给浏览器的全部请求设置授权头。

## 哪些文件可以运行

| 入口 | 使用方式 |
| --- | --- |
| `html` → `index.html` | 单页直接放样式和脚本。用 `window.inkflow` 访问数据和外部服务 |
| `react` → `main.tsx` | 默认导出 React 组件。支持本地模块。`styles.css` 会自动加入 |
| `markdown` → `index.md` | 纯文本渲染时关闭脚本。用标为 `inkflow` 的围栏代码块引用同包 HTML 文件，交互块与 Markdown 共用页面和样式，请为各块区分变量与样式名 |
| `document`、`board` | 用 `client.compose` 创建结构化作品。编辑器负责协作、光标、离线改动和恢复 |
| `bundle` → `dist/index.html` | 在本地构建前端和依赖。可同时上传 `src/` 与单文件 `server.js`。读者只接收前端资源和运行所需的声明 |

单个文本项目至多 32 个文件，连同标题和 JSON 编码上限 96 KiB。原生内容上限 768 KiB。ZIP 上限 4 MiB、展开后 12 MiB、256 个文件，包含至多 1 MiB 的服务端代码。下载的 SDK 应放在作品目录外。

## 数据权限和并发

`inkflow.json` 声明能力。编辑器可用站点的 [JSON 格式说明](../public/inkflow.schema.json) 校验文件。不要把密钥或额外的 `$schema` 属性写入声明。

```json
{
  "collections": {
    "prefs": "private",
    "submissions": "public",
    "checklist": "shared",
    "slots": "server"
  },
  "connections": ["forecast.read"],
  "serverConnections": ["calendar.create"]
}
```

| 权限 | 谁能读 | 谁能改 | 键的含义 |
| --- | --- | --- | --- |
| `private` | 本人 | 本人 | 每位访客有自己的同名键 |
| `public` | 所有读者 | 各自的作者 | 不同访客可以提交同名键，读取时看 `mine` 或行编号 |
| `shared` | 所有读者 | 所有读者 | 共用同一组键，适合共同维护清单 |
| `server` | 服务端代码 | 服务端代码 | 服务端检查调用者、库存、流程和业务权限 |

- 每组最多 128 行。键最多 100 个字符。单条值的 JSON 编码最多 4096 字节。浏览器匿名身份只适合试用和偏好设置。清除站点数据后匿名用户可能失去访问权。
- `data.list(name)`、`put(name,key,value,ifVersion)`、`remove(name,key,ifVersion)` 返回调用者能看的行数组，每行有 `id, key, value, version, mine`。省略版本会覆盖现值。传 0 要求键不存在。指定其他版本要求匹配。
- `data.batch([...])` 把 1 到 16 条写入合为一笔。任一条失败就撤销整批。返回值按命令顺序排列，写入对应一行，删除对应 `null`。外部服务的写入不在这笔操作内。
- `const off = data.subscribe(name, reload)` 通知公开和共享记录发生变化。回调里重新读取数据。离开页面时调用 `off()`。个人记录和服务端记录不广播。
- `inkflow.demo` 区分草稿和公开版。两边的记录分开。恢复旧代码不会迁移数据，调整结构时要兼容旧记录。

## 服务端和连接器

[类型说明](../public/inkflow.d.ts)可以放入本地 TypeScript 项目。网页用 `inkflow.run('/reserve', input)` 调用项目包的服务端代码，得到 JSON。一次服务端请求可以调用平台接口 16 次。`env.inkflow.actor()` 返回作品内的用户代号、角色、成员身份和当前模式。服务端需要自己判断权限，网页发来的角色不可信。

```js
export default {
  async fetch(request, env) {
    const { actor, data } = env.inkflow
    const who = await actor()
    if (!who.member || !['edit', 'owner'].includes(who.role))
      return Response.json({error: 'forbidden'}, {status: 403})
    const { key, version } = await request.json()
    const [saved] = await data.batch([
      {op:'put', collection:'slots', key, value:{closed:true}, ifVersion:version},
    ])
    return Response.json({version:saved.version})
  },
}
```

外部服务须由空间配置。[连接器说明](CONNECTORS.md)列出个人账户、团队共享、公开访问、字段限制和撤销方式。`client.connections()` 查看可用操作，`client.links(target)` 查看当前授权，`client.link(target, operation.id)` 添加团队授权，`client.unlink(target, operation.id)` 解除关联。公开授权需要所有者确认。网页用 `inkflow.call(name,input)`，服务端用 `env.inkflow.call(name,input)`。只给服务端的操作放进 `serverConnections`。

导出作品生成的文件时，用 `await inkflow.download('行程.csv', contents)`，传入字符串、Blob 或 Uint8Array。文件最大 4 MiB，可以是 CSV、TSV、JSON、TXT、Markdown、ICS、PNG、JPEG、WebP 或 PDF。请从点击事件发起。读者看到文件名和大小后可以确认或取消，调用成功只说明请求已送达。文件由浏览器生成，不会上传到平台。

草稿页里可以用 `inkflow.values.get(name)` 和 `set(name, value)` 记下评审的人调好的参数，每个值最多 2 KiB。公开页上两者都返回 `null`。用法见[做网页](../public/guide/page.md#让评审的人调参数)。

用常规 HTTPS 链接或在点击事件中调用 `inkflow.openLink(url)`。宿主显示目标地址，让读者决定是否打开。包内跳页用 `inkflow.openPage('more/index.html')`，动态资源地址用 `inkflow.asset('assets/map.svg')`。表单提交用 `preventDefault()` 和上述接口。

## 仓库内的命令行工具

```sh
node sdk/cli.ts init ./guide markdown
node sdk/cli.ts check ./guide
node sdk/cli.ts push ./guide
node sdk/cli.ts pull ./another-copy ./guide
node sdk/cli.ts publish ./guide
```

`init` 还可选择 `html` 或 `react`。修改 `src/` 下的文件，用 `project.json` 列出需要上传的内容。`push` 只更新草稿。`publish` 确认本地与已保存的内容一致才发布。`pull` 只写入新目录。不要分享本地授权文件。完整前端项目使用 [项目包命令](BUNDLE.md)。
