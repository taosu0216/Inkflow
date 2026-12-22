# inkFlow

**把一个本地项目变成别人能打开、能操作、能共同修改的作品。** 你和 AI 助手可以写网页、做交互原型、画白板、合写文档。需要保存订单、核对身份或调用外部服务时，给作品加上数据权限和一段服务端代码。更新作品，读者沿用原链接。

[打开 inkFlow](https://inkflow.page) · [作品导览](https://inkflow.page/p/80fd9a48-f5a4-44d9-9763-68944c1a0731) · [给助手的说明](https://inkflow.page/llms.txt) · [开发指南](docs/SDK.md) · [部署](docs/DEPLOY.md) · [验收记录](docs/ACCEPTANCE.md)

![首页。左边是标题和新建按钮，右边是一颗转动的地球，16,957 颗卫星按真实轨道飞。](docs/media/home.webp)

首页展示的白板、文档和网页都是真的作品，[源文件和数据来源](examples/overhead/README.md)在仓库里。

![两位同伴正在修改同一份活动方案。评论排在正文右侧，和被选中的句子对齐。](docs/media/document.png)

<table>
<tr>
<td width="50%"><img src="docs/media/board.png" alt="多人白板。流程图、便签和图标放在同一张画布上，能看到同伴的光标。"><br><b>多人白板</b>　画流程、贴便签、插图标，能看到同伴的光标和选中的对象。</td>
<td width="50%"><img src="docs/media/atlas.png" alt="机器人行业地图的全景页。世界地图标出公司所在城市，右侧是融资趋势。"><br><b>交互网站</b>　一个项目包就能做出带地图、筛选和收藏的多页网站。</td>
</tr>
</table>

![机器人行业地图的关系网络。选中一家投资方，图上亮起它投过的公司，右侧列出每笔融资的来源。](docs/media/network.png)

最后两张截图来自示例[机器人行业地图](examples/robotics-atlas/README.md)。它收录 140 家公司和 176 笔融资，每笔都附原文链接。

## 和另一人一起试

1. 打开[观鸟手册](https://inkflow.page/p/f8bb0364-593f-458f-b203-7dbede8a2178)或[路线白板](https://inkflow.page/p/8bd658e0-6362-4ecb-9e66-5009fe077ad5)，点「复制并编辑」，选好项目，点「创建并打开」。收到编辑邀请的人可以跳过这一步。
2. 点「邀请协作」，选「可编辑」，生成邀请链接。让同伴打开这条邀请，或用隐私窗口打开。**编辑邀请也允许发布，请只发给共同创作者。**
3. 一人修改集合时间，另一人勾选待办。选中一句话，点「评论」。同伴点「查看原文」就能找到那句话。白板上可以一起画线、拖动便签。

两人要改同一份内容，请共用一条编辑邀请。分别点「复制并编辑」会得到两份独立的作品。公开链接只显示作者发布的版本。

[设计评审](https://inkflow.page/p/6e431003-a01c-42c9-863b-6492ed94fe18)把选择题和可操作的预约原型放在同一份文档里。选「加入候补」或「改选场次」，下方的主按钮就会改变。公开页的选择对所有读者可见。需要单独评审时，请创建副本。

[查看三段操作演示](https://inkflow.page/p/f063f45d-228e-40dd-88ce-1197275abd0e) · [试用天气连接器](https://inkflow.page/p/be3794b6-7d05-44b2-851b-a67bf5464a38)

## 打开第一件作品

- **从首页新建**　打开 [inkFlow](https://inkflow.page)，点「写文档」「画白板」或「做网页」，马上得到一份空白作品。下次打开首页，「接着写」里有你最近改过的三件。
- **选择项目**　新建作品或导入草稿时，核对「保存到项目」。另一个窗口切换空间不会改变这里选定的位置。
- **邀请同事**　点右上角的「邀请协作」，选择只读、评论或编辑权限。想共同维护多件作品，点左侧栏底部的「空间成员」，邀请团队成员。修改邀请权限后，请生成新链接。原链接保留原权限，直到用过、过期或撤销。
- **请人评审**　文档里可以放并排的方案、验收项、能改的数据表和图表，在页面上用表单插入和修改。能评论的人点选后按「提交给助手」，助手读到决定再改。公开页的读者不能选。[写法](public/guide/document.md#评审内容块)
- **一起看和点名**　右上角显示谁在场，文档和白板里点头像可以跟着看。输入 `@` 点名成员或叫 AI 助手，写 `/明天` 插入日期。被点名的成员在左侧栏的「提到我的」看到。提醒只在站内，没有邮件和推送。
- **实时数据和附件**　文档里可以放[连接器](docs/CONNECTORS.md#在文档里放实时数据)取来的表格和图，也可以直接拖进图片、视频、PDF 和其他文件，单个最大 25 MiB。
- **放映**　打开草稿，点左侧栏的「演示」，同一份文档按标题分页放映，备注显示在演讲者窗口。备注不在公开页显示，但公开作品的源文件里仍能看到，别写秘密。
- **找回作品**　在左侧栏按标题或正文搜索。
- **交给助手**　对 Claude Code、Codex、Cursor 这类助手说「请阅读 https://inkflow.page/llms.txt ，用 inkFlow 做一份方案」。助手会运行命令行工具，给你网址和短码。你在浏览器里点「批准」，它就能写草稿、读评论和修改。想让它接着改某件作品，打开作品后在左侧栏的「连接 AI 助手」复制说明。[全部连接方式](docs/MCP.md)
- **发给读者**　确认发布后，分享公开网址。草稿和公开版各有一份数据，测试订单不会进入公开版。恢复旧版会新增一份草稿，读者提交的数据保留。

个人空间依赖浏览器登录状态。换设备前，在左侧栏底部的「空间成员」生成个人登录链接，或下载作品留存。作品导览中的预约和维修工单只供体验，请填写虚构资料。

## 给助手安装

```sh
# 命令行工具，命令是 inkflow
npm install -g https://github.com/taosu0216/Inkflow/releases/latest/download/inkflow.tgz

# 技能，助手会在合适时自己使用
npx skills add taosu0216/Inkflow --skill inkflow

# MCP，以 Claude Code 为例
claude mcp add --transport http inkflow https://inkflow.page/mcp
```

三种方式任选一种。[Codex、Cursor 和 HTTP 接口](https://inkflow.page/docs/agents)

## 选一种起点

| 想做什么 | 选什么 | 往下读 |
| --- | --- | --- |
| 写说明、放一个能调参数的计算器 | Markdown 加网页，或带交互块的多人文档 | [页面接口](docs/SDK.md)、[协作文档](docs/NATIVE.md) |
| 做能点完所有步骤的原型 | 单页 HTML、本地模块组成的 React 应用，或构建好的多页面项目 | [上传项目包](docs/BUNDLE.md) |
| 画流程、拖动便签、给具体对象留意见 | 多人白板 | [创建与修改白板](docs/NATIVE.md) |
| 保存偏好、抢最后一个名额、让成员处理工单 | 个人记录、共享记录、服务端校验和成批写入 | [权限与数据](docs/SDK.md) |
| 读实时数据、用已授权账户修改外部记录 | 连接器，指作品获准调用的外部服务操作 | [连接器](docs/CONNECTORS.md) |
| 请另一个助手接手、回复评论 | 下载源码包，或用 MCP 读取和订阅讨论 | [助手与评论](docs/MCP.md) |

原型指作品的用途。换成真实数据、加上权限判断后，可以继续用同一件作品。遇到跨系统交易、大量数据、长期后台任务或需要实名的流程，请先评估[服务范围与限制](docs/ARCHITECTURE.md)。

## 在本机运行

安装 Node.js 24 和 npm，执行以下命令。

```sh
npm ci
npm run dev
```

打开 [本机页面](http://127.0.0.1:8787)。首次运行会生成本机密钥、创建数据库并构建前端。改动网页后，运行 `npm run build` 刷新静态文件。

```sh
npx playwright install chromium webkit
npm run verify -- --portable
npm run verify -- --webkit
```

每次验收使用独立数据库和临时密钥。加 `--external` 会访问真实外部测试服务。另见[正式站部署和排错](docs/DEPLOY.md)。

## 了解设计选择

- [同类产品调研](docs/research.md)比较了交互原型、协作文档、助手通知、外部账户和项目存储。
- [架构](docs/ARCHITECTURE.md)说明作品房间、版本、数据、外部授权和云服务替换方式。
- [开发工具](docs/SDK.md)给出从空目录创作、让另一位助手接手、检测并发冲突的例子。
- [可运行的项目](examples/README.md)包含带计算器和白板的活动手册、支持多人处理的维修工单。
- [验收记录](docs/ACCEPTANCE.md)列出用户路径、自动测试、独立创作试用与未验证的边界。

代码许可见 [LICENSE](LICENSE)。界面使用 [Kubai Icons](https://github.com/kubai087/kubai-icons)、[Lucide](https://lucide.dev/)。文档编辑使用 [Tiptap](https://tiptap.dev/) 和 [Yjs](https://yjs.dev/)，白板使用原生 SVG 和 Yjs。流程图使用 [Mermaid](https://mermaid.js.org/)，代码高亮使用 [lowlight](https://github.com/wooorm/lowlight)，拉丁字体使用 [Hanken Grotesk](https://fontsource.org/fonts/hanken-grotesk)。
