# 从交互原型到可分享的应用

**同一件作品可以试用、协作和发布。** 作品决定界面和计算，平台负责权限、数据、外部账户与版本。改草稿时，读者继续使用上次发布的页面。恢复旧版页面会保留读者提交的记录。

以旅行计划为例。改人数算预算，只需一个网页。邀请朋友投票，需要识别谁投过票、谁能改票。把行程写入日历，还要知道用谁的账号，写入失败后能否重试。每多一步，平台都要给用户一个能核对的结果。

资料核对日期为 2026 年 12 月 20 日。下文区分产品官方说明和本项目的实现。测试站的实际结果、独立试用案例和未覆盖的场景见[验收记录](ACCEPTANCE.md)。

## 哪些能力值得自研

| 用户要做的事 | 建议采用的做法 | 需要自己解决的问题 |
| --- | --- | --- |
| 选设计、提意见、验收 | 借鉴 Artideck，把选择、评论和验收结果附在对应内容上 | 页面改版后，意见还指得准吗？助手漏读了哪一条？ |
| 写文档、画图 | 文档用现有编辑器，白板保留常用图形，两者共用多人编辑能力 | 如何保留离线改动、恢复旧版、处理已经删除的标注对象？ |
| 做交互网页 | 支持单页和多文件作品。网页在独立区域运行，向平台申请读写数据 | 读者能看到什么？页面改版会丢掉哪些输入？ |
| 连接日历等服务 | 连接器负责代用户调用外部服务。作者声明动作，使用者选择账号 | 谁授权、谁执行、谁能看到结果，失败后是否重复写入？ |
| 交付独立应用 | 保留可下载的原始作品包，需要独立运行时再用完整应用模板 | 谁维护登录、数据库升级、定时任务和运行成本？ |

## Artideck 怎样把意见交给编程助手

[Artideck 的九种作品](https://github.com/Innei/artideck/blob/main/README.md)各有一种适合记录的结果。用户能在作品里做决定，助手能读回决定及其位置。

| 作品形式 | 用户留下的结果 |
| --- | --- |
| 设计画板 | 每组选择的方案、理由和画面上的批注 |
| 文档 | 改动的段落、文中问题的答案、引用的设计 |
| 白板 | 图形、连线、圈选的问题和旁边的回答 |
| 交互网页 | 调过的控件数值。助手改写网页后仍可保留 |
| 幻灯片 | 改过的文字、版式和页面顺序 |
| 报告 | 筛选条件、标记的数据行或图表上的点 |
| 表格 | 改过的单元格及受影响的汇总结果 |
| 视频分镜 | 镜头顺序、字幕、配音、剪辑轨道和导出视频 |
| 验收报告 | 通过、驳回或豁免的项目，原始证据和未验证项 |

**报告和表格的保存方式不同。** [报告](https://github.com/Innei/artideck#report)刷新时，作者的电脑运行取数脚本，页面根据返回结果重新绘图。[表格](https://github.com/Innei/artideck#table)把列定义和行记录分开保存，一行对应一条记录。前者适合重算，后者适合逐条修改。公开说明没有确认云端访客能运行作者电脑上的脚本，也没有披露云端的数据库选型。

**定位、通知、确认收到是三个动作。** [浏览器扩展](https://artideck.dev/)能把本机网页的批注对应到 React 组件的源码行。React 是用组件拼装网页的工具。[接收反馈说明](https://github.com/Innei/artideck#how-your-answer-reaches-the-agent)列出哪些助手可以接收新意见。Codex 需要用户信任扩展的事件处理程序，部分助手需要用户提醒。[命令行说明](https://github.com/Innei/artideck/blob/main/docs/artifacts-cli.md)还区分读取和确认收到。助手确认一批评论，读取后新增的回复仍算未读。

**固定链接有两种更新方式。** [官网](https://artideck.dev/)介绍后续修改可同步到同一个云端地址。[操作指南](https://github.com/Innei/artideck/blob/main/skills/artifacts/SKILL.md)区分实时查看、已发布副本和自动发布设置。看到实时链接，不能据此判断外部读者已经看到了草稿。当前版本把编辑链接和读者链接分开，作者发布才更新读者链接。

## Claude Code 和 Claude 的作品库

### 普通网页、专用模板和旧版作品

[Claude Code](https://code.claude.com/docs/en/artifacts)能把会话中的代码和数据做成网页。首次发布生成私人地址，对外分享需要指定范围。后续会话可以沿用原地址。另一位编辑者抢先发布后，基于旧版的发布会被拒绝，助手要合并两人的改动。

[普通网页的限制](https://code.claude.com/docs/en/artifacts#page-constraints)包括单个 HTML 页面、指定来源的字体和脚本、渲染后不超过 23 MiB。页面可以计算、切换视图和绘图。它没有自带的服务器，不能自行验证访问者身份、请求任意外部接口或建立长连接。生成文件供读者下载需要声明下载权限。平台允许的连接器可以代办外部调用。

[Claude 作品库](https://support.claude.com/en/articles/17153992-what-are-artifacts-and-how-do-i-use-them)包含文档、幻灯片、设计、表格、白板、数据看板和动画等模板。Claude Code 也能使用专用模板。文档支持多人编辑，[设计模板](https://support.claude.com/en/articles/14604416-get-started-with-claude-design)可使用已有设计规范制作原型。普通网页的版本检查和文档的共同编辑解决的是两类冲突。

| 对象 | 官方规则 | 对本项目的启发 |
| --- | --- | --- |
| [新版作品的记录](https://support.claude.com/en/articles/17153992-what-are-artifacts-and-how-do-i-use-them) | 付费套餐支持发布前保存。默认上限为 100 MB 或 25,000 条记录，以先达到者为准。个人记录彼此分开，作者或编辑者仍能改代码读取已存内容 | 告知用户谁能改作品。个人记录不适合保管密钥 |
| [上传文件](https://support.claude.com/en/articles/17153992-what-are-artifacts-and-how-do-i-use-them) | 单个文件上限 20 MB，SVG 图片 2 MB。每件作品最多 5,000 个文件、合计 1 GB。能上传、查看和删除的人可能不同 | 区分作者上传的作品包和读者提交的附件 |
| [旧版聊天作品](https://support.claude.com/en/articles/17153992-what-are-artifacts-and-how-do-i-use-them) | 2026 年 9 月 16 日前在聊天中创建的旧版作品，发布后才能存数据，上限 20 MB，仅支持文本。取消发布会永久删除数据 | 把“撤下公开页面”和“删除记录”分成两个操作 |
| [作品调用 Claude](https://support.claude.com/en/articles/17153992-what-are-artifacts-and-how-do-i-use-them) | 使用者消耗自己套餐的额度。组织可以关闭此功能 | 使用前显示谁承担费用、额度不足时还能用哪些功能 |
| [分享权限](https://support.claude.com/en/articles/9547008-share-artifacts) | 团队版和企业版可让贡献者修改共享数据，保留作者的作品编辑权。仅持公开链接的匿名访客不能看评论、已存数据，或调用连接器与 Claude。组织外的链接访客登录后可读共享记录，不能改 | 分别设置查看、评论、提交记录和修改作品的权限 |

### 通用云连接器用谁的账号

MCP 是助手发现工具、调用工具和接收内容变化通知的一套约定。[Claude 的连接器设置](https://support.claude.com/en/articles/11176164-use-connectors-to-extend-claude-s-capabilities)支持目录内的应用，也支持自定义远程 MCP 服务。请求从云端发出。服务需要允许云端访问，内网服务可以用组织配置的专用通道。服务可让用户登录授权，也可使用固定凭据。共用凭据会让调用者共用该凭据的权限。

| 取数时机 | 谁提供权限 | 谁能看到结果 |
| --- | --- | --- |
| [助手制作网页时](https://code.claude.com/docs/en/artifacts#pull-live-data-with-mcp-connectors) | 作者会话可用的本机工具或云端应用 | 写进网页的数据会随网页分享。发布后的网页不能继续调用作者的本机工具 |
| [读者打开网页时](https://code.claude.com/docs/en/artifacts#how-connector-calls-work-for-viewers) | 通常用读者绑定的账号。首次调用要征得同意，读者可关闭某项工具。平台保管登录凭据，页面看不到凭据 | 两位读者可能看见不同结果。拒绝授权时，静态内容仍可用。发送消息、修改任务也使用操作人的账号 |
| [团队看板开启实时共享时](https://support.claude.com/en/articles/17454700-get-started-with-claude-data) | 分享者批准查询，用分享者的账号执行 | 组织内读者能改查询参数，能看到返回结果中的隐藏列。部分查询还能修改数据 |

连接器可以支持多种业务，风险取决于每个动作。日历的“查空闲时间”和“创建会议”应该分开授权。仅展示数据的共享看板可以使用只读账号，服务端只返回需要展示的列。[Claude 团队案例](https://claude.com/resources/articles/how-the-claude-code-team-uses-artifacts)还区分打开看板时取数和定时任务更新作品。后者需要有人维护任务，关闭网页后也要有服务执行它。

**当前版本能登记外部接口和远程 MCP 工具。** 用户可以读取工具清单、限制输入、选择允许返回的内容、保存个人或团队连接。平台记录调用人、时间和成败。返回内容不设限制时，页面会收到完整结果。团队主动开放某项操作后，匿名访客也能使用团队账号执行这项操作，包括写入和删除。

[连接器](CONNECTORS.md)支持固定凭证，也支持由部署者登记外部服务，让用户跳转到服务商页面授权。授权、刷新、撤销和取消用模拟服务验收。测试站验证了天气查询、外部测试写入和远程工具调用，未连接真实个人日历。写入前的业务确认、超时后的结果查询和重复请求识别都需要作品处理。

## 云文档里的评论怎样触发助手

**把评论附在内容上，改版后才容易找回原意。** [Notion](https://www.notion.com/help/collaborate-with-people)允许多人编写同一页。[段落、图片和列表各有编号](https://developers.notion.com/reference/block)。用户可以评论整页或选中文本，回复归入同一条讨论，解决后可以重开。[应用读写评论](https://developers.notion.com/guides/data-apis/working-with-comments)需要单独取得权限。[飞书的文档历史](https://www.feishu.cn/hc/zh-CN/articles/753686977351)只向有编辑权限的人开放。文档能还原嵌入流程图的插入或删除，图中的具体改动不在还原范围内。

**提到某人可能改变谁能读文档。** [飞书的 @ 说明](https://www.feishu.cn/hc/zh-CN/articles/561128148413)区分提及与发送通知。提及没有权限的人可能赋予阅读权限。当前版本只记录提及的名字，不会给同名的人或助手新增权限。若要支持点名通知，应让用户选择具体账号，发送前显示对方是否有权打开作品。

| 触发方式 | 会发生什么 | 限制 |
| --- | --- | --- |
| [Claude Code 的作品评论](https://code.claude.com/docs/en/artifacts) | 编辑者勾选“发给 Claude”或在讨论中提及 @claude。发布作品的会话可收到提醒，助手能在已交给它的讨论下回复或解决问题 | 普通评论不触发同等操作。会话可能等待批准，计划模式会暂停回复。仅持公开链接的人看不到讨论 |
| [Notion 的讨论](https://www.notion.com/help/comments-mentions-and-reminders) | 提及自定义助手，可在这条讨论中交给它任务。[自动任务](https://www.notion.com/help/custom-agents)还可由新增评论、页面变化或时间安排触发 | 自动运行需要配置触发条件和访问范围。页面变动频繁时，逐次调用会产生重复工作 |
| [Claude Code 的消息通道](https://code.claude.com/docs/en/channels) | 扩展把外部消息送进一个运行中的会话，助手可通过同一通道回复 | 该功能处于研究预览期，团队需要启用。会话关闭后，若要持续处理，需要常驻服务 |
| [本项目的助手接入方式](MCP.md) | 客户端可查询提及和评论，订阅作品变化。接到提醒后读取新内容，断线重连后补读 | 通知只给出资源地址。助手客户端决定是否发起新一轮处理。当前没有常驻助手代用户接单 |

[Notion 的事件说明](https://developers.notion.com/reference/webhooks)把短时间内的多次正文修改合并成一条通知，收到通知的应用再获取内容。[飞书的远程工具清单](https://open.feishu.cn/document/mcp_open_tools/supported-tools?lang=zh-CN)包含读取全文评论和划词评论。[新增文档内容](https://open.feishu.cn/document/ukTMukTMukTM/uUDN04SN0QjL1QDN/document-docx/docx-v1/document-block-descendant/create)支持指定文档版本和操作编号，重复提交同一个编号可以避免重复写入。

当前版本支持选点、回复、解决和重开讨论。文档用文字的[相对位置](https://docs.yjs.dev/api/relative-positions)或交互块位置，白板用图形编号或画布坐标。目标移除后保留讨论并提示位置失效。普通网页仍按比例定位，改版可能使标记偏移。助手可读取未处理评论、订阅变更并回复。对方离线时，站点保留讨论，不会启动本地助手。

## OpenAI Intelligent UI 如何保留用户操作

[产品介绍](https://openai.com/index/gpt-6-for-everyone/)展示的是对话中的交互回答。[工程说明](https://openai.com/index/how-we-built-intelligent-ui/)解释了读者为什么能操作还没生成完的回答。

1. 模型用文字、界面组件和脚本组合回答。平台提供常用样式和操作，特殊图形或声音可以使用自定义网页。
2. 服务端把已生成的部分转成可运行的内容。客户端认得同一个控件，保留用户改过的值。滑块已经调到三人，后续图片加载不会把人数改回去。
3. 生成的脚本在隔离环境运行。移动端用系统控件显示界面，手势、导航和图片查看器沿用手机习惯。

这篇文章证明同一条回答生成期间可以保留交互状态。它没有承诺网页整版重写后还能恢复输入、跨设备保存或提供应用托管。当前项目使用网页预览。建议由作品明确声明哪些值需要保留，平台负责按用户和作品保存。界面升级遇到不兼容的旧值，应让用户确认保留或重填。

## 文档和白板如何共同编辑

[tldraw](https://tldraw.dev/docs/persistence)把图形、页面和连线保存为共享内容，缩放、位置和选中项留给各自的用户。[多人协作示例](https://tldraw.dev/docs/sync)按房间协调白板。[官方许可说明](https://tldraw.dev/community/license)要求生产环境使用有效许可密钥。非商业项目可申请 Hobby 许可，能否获批由提供方决定。试用许可也有期限。当前白板使用原生 SVG 和 Yjs，没有引入 tldraw SDK。

[tldraw 的助手示例](https://tldraw.dev/docs/ai)同时读取画面截图和图形数据。截图告诉助手箭头挡住了标题，图形编号告诉它该挪哪条线。应用检查每条修改指令，再把结果画出来。这比让助手重写整块白板更容易保留别人的改动。

当前版本使用 [Tiptap 文档编辑器](https://tiptap.dev/docs/editor/extensions/functionality/collaboration)和自研白板，支持便签、文字、多种图形、图标、画框与连线。两者共用 [Yjs](https://docs.yjs.dev/api/document-updates)，一种合并多人编辑内容的工具。修改到达的先后顺序不同，或同一条修改送达多次，都能合并。[在线光标](https://docs.yjs.dev/getting-started/adding-awareness)不进入作品历史。还原旧版会中断原有编辑连接，阻止掉线设备把还原前的修改写回去。

[文档和白板接口](NATIVE.md)允许助手按段落修改文档，按编号移动、修改或增删图形。每批操作要携带当前版本号。编辑者无需重载页面。整份替换会开启一轮新的协作。大规模自定义图形、复杂连线和第三方画布导入仍需评估兼容成本。

## 作品、业务记录和源码怎样保存（较为硬核，可跳过）

| 保存对象 | 当前选择 | 为什么这样分 |
| --- | --- | --- |
| 账号、团队、项目、作品目录和连接授权 | [D1](https://developers.cloudflare.com/d1/)，一个跨作品查询的数据库 | 列出成员可打开的项目，不必逐件打开作品 |
| 草稿、版本、发布状态、评论、业务记录 | [Durable Objects](https://developers.cloudflare.com/durable-objects/)，每件作品一个房间。房间用内置的 [SQLite 数据库](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/)保存内容 | 多人改同一版代码时只接受一次保存。记录检查版本和写入可以一起完成。恢复旧内容会产生新草稿，保留已发布版本和业务记录 |
| 原始作品包、浏览器要用的文件、服务端代码 | [R2](https://developers.cloudflare.com/r2/)，存放独立文件的服务 | 编辑者可以取回原包。读者拿到网页运行所需文件。打包进网页的内容都可能被读者看到，不能夹带密钥 |
| 临时输入、选区和缩放 | 当前设备上的界面 | 两位用户各看各的位置。需要跨设备恢复的偏好应存入与账号绑定的记录 |

**网页发布和读者写数据互相独立。** 草稿与公开页面使用两套记录，测试投票不会混入正式票数。撤下页面会关闭公开访问，已有票数保留。恢复旧网页时，旧版代码可能读不懂新版记录。改记录格式前需要安排兼容处理并验证恢复效果。

| 一组记录的权限 | 谁能读 | 谁能改和删除 | 适合的例子 |
| --- | --- | --- | --- |
| 个人 | 当前浏览器里的同一位访客 | 同一访客 | 行程偏好 |
| 公开 | 所有访客 | 创建这条记录的访客 | 每人提交的路线选择 |
| 共同编辑 | 所有访客 | 所有访客 | 大家共同修改的清单 |
| 服务端 | 作品的服务端代码 | 作品的服务端代码 | 预约余位、维修进度 |

当前版本每组最多 128 条记录，单条内容最多 4 KiB。多条记录可组成一次写入，最多 16 个操作。任意一项冲突，整批写入取消。访客身份存在浏览器中，不能用于核实自然人身份。正式投票应使用账号或一次性投票资格，限制每人一票。大规模检索和跨作品统计需另选数据服务。

**完整历史会占用多少空间？** 假设每次都保存一份 100 KiB 的白板，一万次保存仅正文就接近 1 GiB。[免费套餐限制](https://developers.cloudflare.com/durable-objects/platform/limits/)为每个房间 1 GB、整个账号 5 GB。当前做法是文档和白板连续输入时保存变化内容，每 32 个版本保留一次快照。整稿保存和恢复会保存完整内容。历史仍会增长，需要依据使用量制定保留策略。

### Cloudflare Artifacts 适合什么时候用

[Cloudflare Artifacts](https://developers.cloudflare.com/artifacts/api/workers-binding/)提供 Git 仓库，Git 用来记录文件的版本和分支。需要浏览源码、比较改动、导出仓库时，它很合适。[从模板创建副本](https://developers.cloudflare.com/artifacts/guides/fork-from-templates/)可以只复制指定版本的文件到空仓库，新副本没有旧分支和历史记录。

官方资料有一处冲突。[写入示例](https://developers.cloudflare.com/artifacts/examples/isomorphic-git/)称平台接口不能读写文件。[2026 年 12 月更新](https://developers.cloudflare.com/changelog/product/artifacts/)和现行接口都已列出按路径读文件、列目录和查历史。比较差异也有现成组件。多文件写入示例仍使用 Git 提交和推送。[管理接口](https://developers.cloudflare.com/artifacts/api/rest-api/)未列出一次提交多个文件并校验原版本的通用写法。

当前版本保留原始压缩包，理由是取回的文件要和上传时一致，恢复页面也不应撤销投票。Git 可以保存解压后的文件版本，不能凭这些文件保证还原出字节相同的压缩包。[免费套餐](https://developers.cloudflare.com/artifacts/platform/limits/)还限制单仓库 32 MB、账号共用 100 MB。建议有源码审阅需求时再接入仓库，房间继续保存实时协作和业务记录。

### 何时需要独立应用

当前版本可给[作品包](BUNDLE.md)附带一段服务端程序。程序接收一次请求，返回结构化结果，通过平台读写获准的记录或调用连接器。不同访客使用独立运行环境，程序不能自行联网。Cloudflare 的 [Dynamic Workers](https://developers.cloudflare.com/dynamic-workers/pricing/)需要付费套餐。免费方案选用 [QuickJS](https://github.com/justjake/quickjs-emscripten)，一个在隔离环境里运行脚本的工具。[免费请求的计算时间](https://developers.cloudflare.com/workers/platform/limits/)上限为 10 毫秒，复杂运算和大型依赖需要另做容量测试。

[v0 的完整应用示例](https://v0.app/docs/full-stack-apps)把任务、用户和项目存入数据库，[预览与正式发布](https://v0.app/docs/deployments)各有地址。应用脚手架适合给独立项目提供账户、组织权限、数据库升级和测试。作品需要独立账户、长期后台任务或跨项目交易时，建议导出源码，交给有明确维护人的应用服务。

## 用一份旅行计划验收

| 操作 | 本地测试或当前实现能证明的结果 | 还需要验证的结果 |
| --- | --- | --- |
| 两人修改路线，作者恢复旧版 | 文档和白板能合并修改。代码的旧版保存会被拒绝。恢复产生新草稿，读者页面不变 | 改版后，手机正在填写的人数、未提交的批注和选中的路线仍能找回 |
| 用户标出问题并提及助手 | 助手客户端能接收提醒、重连、补读和回复。撤销权限会关闭对应连接 | 助手离线期间不漏单，重复通知只处理一次。作者能看到谁接手了任务 |
| 两人投票，作者撤下并恢复页面 | 测试记录和公开记录分开，恢复页面不会删除投票 | 同一人换设备后仍只有一票。恢复旧页面后能正确统计新版记录 |
| 把路线加入日历 | 可配置外部工具、校验输入、筛选返回内容。未获授权的动作会失败 | 用测试日历核对账号、时区、日期、参与人。取消不写入，超时重试不重复创建日程 |
