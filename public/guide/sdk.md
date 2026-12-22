# SDK 和 HTTP 接口

写脚本、批量处理或浏览器测试时使用。做单件作品用命令行工具更省事，见 /llms.txt。只想看草稿的样子，用命令行的 shot 就够，不需要这一页。

需要 Node.js 22 或更高版本。SDK 只有一个文件。

```sh
curl -fsS "$INKFLOW_ORIGIN/sdk.js" -o inkflow-sdk.mjs
```

## 登录和新建

访问凭证放在环境变量 INKFLOW_CREATE_KEY，由用户在左侧栏的「连接 AI 助手」里生成，有效期 30 天。没有凭证时，下面的脚本会新建空间，并把登录链接写进本地文件，交给用户接管。把 .inkflow-private* 排除在版本库和上传内容之外。

```js
import { InkflowClient, createWorkspace } from './inkflow-sdk.mjs'
import { readFileSync, writeFileSync } from 'node:fs'
const origin = process.env.INKFLOW_ORIGIN
let token = process.env.INKFLOW_CREATE_KEY
if (!token) {
  const space = await createWorkspace(origin, '创作者')
  token = space.token
  writeFileSync('.inkflow-private', token, {flag:'wx', mode:0o600})
  // 仅交给该空间的创建人。十分钟内可用一次。
  writeFileSync('.inkflow-private-login', await space.signInUrl(), {flag:'wx',mode:0o600})
}
const client = new InkflowClient(origin, token)
const project = {title:'小工具', kind:'html', files:{'index.html':readFileSync('index.html','utf8')}}
const room = await client.create(project, undefined, process.env.INKFLOW_PROJECT)
console.log({id:room.id, revision:room.revision})
```

## 继续修改

```js
const room = {id, key:''}
const {draft,revision} = await client.read(room)
// 修改 draft.files
const saved = await client.save(room, draft, revision)
// 用户明确要求公开后再执行
await client.publish(room, saved.revision)
```

并发保存冲突时，先读取新版本再合并。每次发布使用同一 /p/ 地址。变更草稿不会改变公开版。client.history(room) 查看历史，client.version(room,n) 读取旧稿，client.restore(room,from,revision) 生成新草稿。client.unpublish(room,revision) 撤下。client.rooms(projectId) 列出作品，可省略项目。client.comments(room)、client.comment(room,text,{author,parentId,anchor})、client.resolve(room,id) 处理讨论。

client.search(关键词) 按标题和正文找作品。client.people(room) 返回能在文档里点名的空间成员，凭链接访问时是空列表。

版本可以命名。调用 client.renameVersion(room,n,'交付稿',existingLabel) 时，最后一项传入读取历史时的原名，未命名时传空字符串。其他人抢先改名会返回冲突，重新读取后再确认。把新名称设为空字符串可删除名称。

## 文档和白板

```js
const doc = await client.compose({title:'清单',kind:'document',blocks:[{type:'task',text:'检查设备'}]})
const {composition, revision} = await client.composition(doc)
await client.patchComposition(doc,[{op:'splice',index:1,deleteCount:0,blocks:[{type:'paragraph',text:'集合时间已定'}]}],revision)
```

段落和图形的写法见 /guide/document.md 和 /guide/board.md。compose 的第二个参数是可选的项目编号。client.replaceComposition(room, composition, revision) 整体替换文档或白板，会建立新一轮同步，其他人写作时应先检查版本。文档和白板最多 768 KiB。SDK 还导出 composeNative 和 describeNative，供离线转换。

## 项目包

```js
import { pack, uploadBundle, downloadBundle, versionOf } from './inkflow-sdk.mjs'
const archive = pack({
  'dist/index.html':readFileSync('dist/index.html'),
  'src/app.ts':readFileSync('src/app.ts'),
  'server.js':readFileSync('server.js'),
  'inkflow.json':JSON.stringify({collections:{items:'shared'}})
})
const first = await uploadBundle(client, archive, {title:'现场工具',project:process.env.INKFLOW_PROJECT})
const {draft,revision} = await client.read(first)
const room = {id:first.id,key:''}
const bytes = await downloadBundle(client,versionOf(draft),{room,source:true})
// 生成新的 ZIP 后，使用 uploadBundle(client,archive,{room,revision,title:'现场工具'})
```

目录要求见 /guide/bundle.md。

## 用浏览器检查草稿

让 SDK 为独立的浏览器窗口申请 20 分钟的单件作品授权。页面和实时协作连接共用这份授权，网址不包含凭证。不要向浏览器的所有网络请求添加 Authorization。

```js
const context = await browser.newContext()
const preview = await client.preparePreview(room, context.request)
const page = await context.newPage()
await page.goto(preview)
// 验收后用 await context.close() 关闭。
```

公开版验收使用全新的浏览器窗口访问 client.publicUrl(room.id)。如需测试成员身份，请用空间所有者签发的邀请链接或邀请码。新窗口访问 origin + '/#join=' + encodeURIComponent(code)，点击「接受邀请」，再在同一个窗口打开公开链接。邀请码 24 小时内有效，只能用一次。草稿预览授权不代表公开页的成员身份。

## HTTP

全部接口、参数和返回值见 [/openapi.json](/openapi.json)。

请求路径都相对于当前站点，JSON 请求头使用 Content-Type application/json 以及 Authorization Bearer 空间凭证或作品编辑授权。POST /api/rooms 传 {title,kind,files}，创建后返回 {id,key,revision}。GET /api/rooms/<id> 读取，PUT 同一路径传 {revision,draft} 保存。POST /api/rooms/<id>/publish 传 {revision}。公开地址为 /p/<id>。POST /api/compose 创建原生作品，GET /api/rooms/<id>/composition 读，PUT 传 {revision,composition} 更新。POST /api/bundles?title=<标题> 使用 application/zip 上传，PUT /api/rooms/<id>/bundle?title=<标题>&revision=<当前版本> 更新。

读取和保存可用的功能与容量见 GET /api/sdk。出错时返回 {error, message}，message 说明哪里需要修改。版本冲突返回 409，revision 是现在的版本号。
