# 用 JSON 创建和修改文档、白板

一份 JSON 就能创建可编辑的文档或白板。保存草稿不会改动公开版。助手和编辑者可以一起修改内容。只改一部分时，用局部修改接口。

## 让同伴打开同一份草稿

作者点右上角的「邀请协作」，选「可编辑」，生成邀请链接。收到邀请的人点正文就能写，点右上角「可编辑」可以找回收到的邀请。编辑者也能发布作品。请把邀请交给共同创作者，别写进公开网页、源码或日志。

同一个面板叫「成员」。它列出能打开这件作品的人、每人的权限，以及现在是否在线。凭链接进来的人标为「通过链接」。只有空间成员能看到完整的成员名单。

| 对方要做什么 | 使用哪种链接 |
| --- | --- |
| 改正文、勾待办、画图或发布 | 可编辑邀请 |
| 选中文字评论、回复和解决讨论 | 可评论邀请 |
| 看草稿变化和已有评论 | 仅查看邀请 |
| 阅读已发布的内容、操作交互块或创建独立副本 | 公开链接 |

选中文字，点「评论」或按 `⌘ / Ctrl + Alt + M`。同伴可以点「查看原文」找回这句话。原文删除后，评论仍会保留节选。公开页的「复制并编辑」只复制已发布的文档或白板内容。副本有自己的邀请、评论和数据，外部服务需要重新授权。

## 在编辑器里写

- 行首或空格后输入 `/` 打开插入菜单，分日期、基础、插入、外部数据、评审几组。可以搜中文名、拼音或拼音首字母，例如 `/bg` 找到表格。
- 输入 `@` 可以点名空间成员、叫「AI 助手」处理这一段、引用另一件作品，或插入今天、明天的日期。链接指向的作品，对方有权限才打得开。
- 被点名的成员在左侧栏的「Inbox」看到提醒，打开那件作品后算已读。提醒只在站内，没有邮件和推送。凭链接进来的人收不到。评论里输入 `@名字` 也一样。
- 输入 `/明天`、`/下周三`、`/12月25日` 插入日期。能编辑的人点日期可以在日历里改。
- 插入菜单的「连接器数据」把外部服务的结果放进文档。见[连接器](CONNECTORS.md#在文档里放实时数据)。
- 粘贴 Markdown 会变成标题、列表和表格，Markdown 里的图片会变成链接。
- 任何文件都可以直接粘贴、拖进正文，单个最大 25 MiB。图片成为图片块，其他文件在页面里播放、翻阅或提供下载。
- 插入菜单的「评审」一组里有选择题、方案对比、验收项、数据表、图表和演讲者备注。插入和修改都用表单填写。除选择题外，表单底部的「高级」可以看和改原始的 JSON。
- 点左侧栏的「演示」，文档按 1、2 级标题和分隔线分页，全屏放映。只有草稿页有这个入口，公开页没有。
- 鼠标移到段落左侧，会出现添加和拖动按钮。标题旁还能折叠这一节，菜单里可以复制这一节的链接。折叠只影响自己的窗口。
- 顶部「编辑」菜单可以切换读者视角和主题。
- 右上角显示正在打开作品的人和助手。在文档里点头像，跳到对方的位置并一直跟着。自己滚动、打字或点别处就停止。在白板里点头像跟随对方的画面，再点一次、按 `Esc` 或自己移动画面就停止。
- 窗口宽于 1180 像素时，评论显示在正文右侧。窄窗口点评论按钮旁边的箭头，选「显示所有评论」查看。点评论按钮后，可以点一段内容或拖动画框来评论。

## 从空目录创建文档

需要 Node.js 24 和服务地址 `INKFLOW_ORIGIN`。把空间生成的 Agent 凭证放入环境变量 `INKFLOW_CREATE_KEY`。指定项目可设置 `INKFLOW_PROJECT` 为项目编号，省略时使用当前项目。凭证不要写进作品或日志。

```sh
curl -fsS "$INKFLOW_ORIGIN/sdk.js" -o sdk.mjs
node --input-type=module <<'NODE'
import { InkflowClient, composeNative, describeNative } from './sdk.mjs'
const { INKFLOW_ORIGIN, INKFLOW_CREATE_KEY, INKFLOW_PROJECT } = process.env
const client = new InkflowClient(INKFLOW_ORIGIN, INKFLOW_CREATE_KEY)
const document = {
  kind: 'document', title: '周末出行',
  blocks: [
    { type: 'heading', text: '集合地点', level: 1 },
    { type: 'paragraph', text: '早上九点，公园门口' },
    { type: 'task', text: '带雨伞', checked: false },
    { type: 'embed', html: '<button onclick="this.textContent=2">1</button>', height: 100 },
  ],
}
const preview = describeNative(composeNative(document))
const room = await client.compose(preview, INKFLOW_PROJECT)
const { composition, revision } = await client.composition(room)
const index = composition.blocks.findIndex(b => b.type === 'task')
const saved = await client.patchComposition(room, [
  { op:'splice', index, deleteCount:1, blocks:[{...composition.blocks[index], checked:true}] },
], revision)
console.log(room.id, saved.revision)
NODE
```

命令会输出作品编号和新版本号。下次运行使用同一空间凭证和 `const room = { id: '作品编号', key: '' }` 读取草稿。需要新建独立空间时，Node 可调用 `await createWorkspace(INKFLOW_ORIGIN, '创作者')`，它会返回 `client`、`projectId`、`workspace` 和 `token`。请把 `token` 存入密码管理器。已登录的同站网页可用 `new InkflowClient(location.origin)`。

`composeNative` 把 JSON 转成编辑器能打开的作品，`describeNative` 把作品转回 JSON。这两步不联网。只想创建时可用 `client.compose(document, INKFLOW_PROJECT)`。读回的 JSON 会补齐默认值和图形编号，不包含光标、撤销记录或协作历史。

## 创建白板

把这份 JSON 作为 `client.compose` 的第一个参数。移动便签时，箭头会跟着移动。

```json
{
  "kind": "board",
  "title": "路线",
  "shapes": [
    { "id": "a", "type": "note", "x": 0, "y": 0, "text": "车站" },
    { "id": "b", "type": "ellipse", "x": 360, "y": 10, "w": 180, "h": 120, "text": "公园" },
    { "type": "arrow", "from": "a", "to": "b", "color": "#1d876b" },
    { "type": "pen", "x": 10, "y": 200, "points": [[0, 0], [35, 12], [80, 6]] }
  ]
}
```

- 可画的内容：便签 `note`、文字 `text`、矩形 `rect`、椭圆 `ellipse`、菱形 `diamond`、三角形 `triangle`、六边形 `hexagon`、星形 `star`、云朵 `cloud`、画框 `frame`、图标 `icon`、图片 `image`、箭头 `arrow`、直线 `line`、画笔 `pen`。
- `x`、`y` 表示左上角坐标，右方和下方为正。可填写正数宽高 `w`、`h` 和六位颜色值 `#RRGGBB`。除画笔和图标外都能写文字 `text`，箭头和直线的文字是线上的标签。
- 图形编号 `id` 是唯一的非空字符串。省略时会生成编号。图形按数组顺序叠放，也可用 `order` 指定顺序，数值越大越靠上。
- 箭头 `arrow` 的 `from` 和 `to` 引用两个不同的图形编号。端点可选画笔、箭头、直线以外的图形。直线 `line` 的写法与箭头相同。自由箭头用 `x,y` 指定起点，`w,h` 表示终点相对起点的位移，可为负数。画笔 `pen` 的各点从笔迹左上角起算，坐标不能为负。
- 要改指定便签，读取白板草稿后修改 `composition.shapes.find(s => s.id === 'a').text`，提交完整的 `composition` 和读到的版本号。

图形样式都可以省略。写错取值时，整份内容会被拒绝。

| 样式 | 取值 | 用在哪里 |
| --- | --- | --- |
| 填充 `fill` | `none`、`semi`、`solid` | 矩形、椭圆、菱形、三角形、六边形、星形、云朵 |
| 线条 `stroke` | `draw` 手绘、`solid`、`dashed`、`dotted` | 上一行的图形、箭头、直线、画笔 |
| 大小 `size` | `s`、`m`、`l`、`xl` | 除画框外都可以 |
| 字体 `font` | `sans`、`hand`、`serif`、`mono` | 能写文字的图形，画框除外 |
| 对齐 `align` | `left`、`center`、`right` | 便签、文字和可以填充的图形 |
| 箭头方向 `heads` | `end`、`both`、`none` | 箭头 |
| 弯曲 `bend` | 数字，单位与坐标相同 | 箭头、直线 |
| 旋转 `rotation` | 顺时针角度 | 画框、箭头、直线以外的图形 |
| 不透明度 `opacity` | 0.1 至 1 | 全部 |
| 组合 `group` | 1 至 64 个字符。值相同的图形会一起选中和移动 | 全部 |
| 图标名 `icon` | 例如 `rocket`。SDK 导出的 `boardIcons` 列出全部名称 | 类型为 `icon` 时必填 |

## 文档内容

| 内容 | 写法 |
| --- | --- |
| 标题、正文 | `heading` 的 `level` 为 1 至 6，默认 1。正文用 `paragraph`。两者都需要 `text` |
| 列表 | `task` 的 `checked` 是布尔值，默认未完成。`bullet` 表示项目符号，`number` 表示编号，起始编号 `start` 默认为 1。每项需要 `text`，可用 `children` 数组嵌套内容 |
| 引用、代码、分隔线 | `quote` 包含非空的 `blocks` 数组。`code` 包含纯文本 `text` 和可选的 `language`。`divider` 表示分隔线 |
| 流程图 | `code` 的 `language` 写 `mermaid`，`text` 写 Mermaid 图的文字。读者看到画好的图 |
| 表格 | `table` 的 `rows` 是二维数组，最多 200 行、30 列。单元格可写字符串、文字片段，或 `{blocks,header,colspan,rowspan,widths}`。首行默认是表头，`header:false` 可关闭。合并单元格后，每行的列数仍须一致 |
| 提示框 | `callout` 的 `tone` 可选 `note`、`tip`、`warning`，内容放进 `blocks` |
| 交互块 | `embed` 需要非空的 `html`。它在独立的预览窗口内运行。高度 `height` 为 80 至 1600 像素的整数，默认 220 |
| 附件 | `file`：`src`、文件名 `name`、字节数 `size`，可加说明 `caption` 和默认收起 `folded` |
| 实时数据 | `live`：写明用哪个连接器、填什么输入、怎样显示。每次打开时由服务器去取 |
| 方案对比 | `gallery`：2 至 8 个方案并排，评审的人选一个 |
| 验收项 | `check`：一条要确认的结果，评审的人通过或驳回 |
| 数据表 | `records`：有类型和合计的行，指定的列可以逐格改 |
| 图表 | `chart`：折线或柱状 |
| 图片 | `image`：`src` 和说明文字 `alt` |
| 演讲者备注 | `notes`：放映时给讲的人看 |

后六种的字段、限制和例子见[写文档](../public/guide/document.md#评审内容块)。`composeNative` 只接受 `asset:` 或 `data:image` 图片地址，本地图片路径和 CSV 由命令行工具处理。用 SDK 时，先建作品，用 `client.uploadImage` 得到 `asset:` 地址，再写进内容块。

文字可写字符串或片段数组。样式有 `bold`、`italic`、`underline`、`strike`、`highlight`，行内代码 `code` 单独使用。片段也可以是点名 `{ "mention": { "name": "小林" } }` 或日期 `{ "date": "2026-12-25" }`。`file`、`live`、`mention`、`date` 的写法见[写文档](../public/guide/document.md)。

正文和标题可用 `align` 设为 `center`、`right` 或 `justify`。文档顶层的 `theme` 可选 `ink` 墨白、`paper` 宣纸、`pine` 松石、`night` 夜读。读者看到同样的主题。

需要别人拍板时，把选择题写进句子里：`{ "choice": { "options": ["早上", "下午"], "recommend": "早上" } }`。选项为 2 至 12 个，每个最多 80 个字符，不能重复。编辑者选定后，读取草稿会得到 `answer`。只能评论的人也能选，结果和其他评审结果存在一起，正文不变。两种人都可以填写选项以外的答案。

## 评审结果

评审的人在页面上做的选择单独保存，不改正文，也不改公开版。按「提交给助手」后，这些选择算作一轮。能评论的人就能选和提交，公开页的读者不能。怎样读取见[处理评审和评论](../public/guide/comments.md)。

演讲者备注不会出现在公开页和公开作品的源文件里。能打开草稿的人都能看到，不要写秘密。

编辑器的「链接地址」可以填写网址或邮箱。输入 `help@example.org`，编辑器会生成邮件链接。用 JSON 写文档时，`href` 需填写完整地址，例如 `mailto:help@example.org`、`https://example.org` 或 `http://example.org`。

```json
{
  "type": "paragraph",
  "text": [
    { "text": "雨天", "marks": ["bold"] },
    { "text": "带伞" },
    { "break": true },
    { "text": "查看路线", "href": "https://example.org" }
  ]
}
```

## 和编辑者一起改内容

先读 `client.composition(room)`。用返回的 `revision` 保存，编辑者不用刷新页面。一次允许 1 至 64 项。位置按前一条修改完成后的内容计算。任何一项失败，整批都不会保存。读到新版本后要重新核对位置。

| 修改 | 传入的内容 |
| --- | --- |
| 插入、替换或删除段落 | `{op:'splice',index:1,deleteCount:0,blocks:[{type:'paragraph',text:'新段落'}]}` |
| 添加图形 | `{op:'add',shape:{id:'exit',type:'rect',x:220,y:90,text:'出口'}}` |
| 移动或改字 | `{op:'update',id:'exit',changes:{x:320,text:'东门'}}` |
| 删除图形 | `{op:'remove',id:'exit'}` |

文档按顶层 `blocks` 从 0 编号。`index` 为第一个改动位置。`deleteCount` 是从这里开始要删除的块数，`blocks` 是要插入的块。`blocks:[]` 可只删不加。删除所有段落会保留一个空段。未修改的段落保留原来的协作位置。把同一组列表切成两段时，较短的一段可能需要重新定位评论。

白板的图形编号和类型不可更改。整批修改完毕时，每条连线都必须有有效端点。删除便签时，把指向它的连线一起移除，或把端点改到另一张便签上。

需要更换整份文档、附件或权限声明时，用 `client.replaceComposition(room, composition, revision)`。整份替换会开启新一轮协作，请先确认没有其他人正在改稿。旧评论的文字仍在，部分原位置可能失效。

## HTTP 接口和保存规则

请求头使用 `Authorization: Bearer <空间凭证>`，请求正文使用 `Content-Type: application/json`。

| 请求 | 正文 | 返回 |
| --- | --- | --- |
| `POST /api/compose?project=<项目编号>` | 文档或白板 JSON。项目参数可省略 | `{id, key, revision}` |
| `GET /api/rooms/<作品编号>/composition` | 无 | `{composition, revision}` |
| `PATCH /api/rooms/<作品编号>/composition` | `{changes, revision}` | `{revision}` |
| `PUT /api/rooms/<作品编号>/composition` | `{composition, revision}` | `{revision}` |
| `GET /api/rooms/<作品编号>/feedback` | 无 | `{entries, rounds}` |
| `PUT /api/rooms/<作品编号>/feedback` | `{target, kind, value, note}` | 这一项选择。需要评论权限 |
| `POST /api/rooms/<作品编号>/feedback` | `{note}`，可省略内容 | 新提交的一轮。需要评论权限 |
| `DELETE /api/rooms/<作品编号>/feedback/<轮次>` | 无 | 撤回自己提交的最后一轮，能编辑的人可以撤任何人的。助手读取后返回 409 |
| `PATCH /api/rooms/<作品编号>/feedback/<轮次>` | `{received: true}` | 标记助手已收到。需要编辑权限 |
| `POST /api/rooms/<作品编号>/assets` | 图片或文件的原始字节 | `{src, bytes}`。需要编辑权限 |
| `GET /api/rooms/<作品编号>/assets/<哈希>-<后缀>` | 无 | 文件内容。公开版用到的走 `/api/p/<作品编号>/assets/…` |
| `GET /api/rooms/<作品编号>/people` | 无 | `{people}`，能点名的空间成员。凭链接访问时为空 |
| `GET /api/mentions` | 无 | `{mentions}`，提到我的作品。只给登录的人，助手凭证读不到 |
| `POST /api/rooms/<作品编号>/live/<内容块编号>` | `{fresh}`，可省略 | 这一块现在的数据。公开版走 `/api/p/…` |

- 标题不能为空，最多 120 个 UTF-16 单位。文档必须有 `blocks` 数组，白板必须有 `shapes` 数组。空数组可以创建空白作品。列表和引用合计最多 32 层。
- `manifest` 可声明[数据权限](SDK.md)，如 `{"collections":{"notes":"private"}}`。`files` 是文件名到文本的映射。附件不能覆盖当前入口或 `inkflow.json`。作品含入口、附件、权限声明最多 32 个文件，编码后的作品合计不超过 768 KiB。发布会公开全部源文件。
- 请保留读回的附件、权限和未修改的内容。版本冲突会返回 409，读取新草稿并合并修改，别把旧稿配上新版本号重试。文档和白板不能互换类型。
- 未知内容或字段会使本地转换报错。服务无法识别原稿时返回 422，并保留原稿。请使用能打开该内容的编辑器，避免删掉未知部分再保存。
