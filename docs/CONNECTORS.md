# 让作品查询和修改外部数据

连接器让作品调用一项经过授权的操作。查询库存、补货和撤销订单可以共用一个账户，分别设置使用范围。作品拿到操作结果，服务器保管访问凭证。

## 谁在使用哪个账户

| 使用范围 | 谁能调用 | 使用的账户 |
| --- | --- | --- |
| 个人 | 绑定这项操作的人 | 本人的外部账户 |
| 团队 | 指定空间内的成员 | 创建操作时选用的账户 |
| 所有读者 | 打开已发布作品的人，包括未登录访客 | 作者明确向读者开放的团队账户 |
| 站点提供 | 声明该操作的作品 | 站点指定的授权，或仅需公开数据 |

**团队成员和公开读者可以执行写入或删除。** 选择使用范围时，请核对操作能改哪些数据。开放一项操作不会开放同一账户的其他操作。服务可能对每次调用收费。

一个人在某件作品中绑定个人操作后，作品调用同名操作会使用这份个人授权。解除关联后，作品仍可使用作者开放的同名操作。站点提供的操作名称不能复用。

## 连接一个服务

点左侧栏的「连接器」。面板是两排一样的方块：「已连接」和「添加」。连过的账号属于你本人，在你的所有作品里都能直接用，不用逐件关联。一个服务连上后就从「添加」挪到「已连接」。

- **点「添加」里的方块。** 弹出对方的授权页，点同意后自动回来，直接打开这个服务的页面。什么都不用填。
- **粘贴服务地址。** 服务支持跳转授权就照样跳过去；只认密钥的，多出一个密钥框；普通的 JSON 接口先取一次数据给你看，你确认名称就行；认不出的会说明原因。
- **自定义接口。** 要自己定请求方式、参数和返回字段时用，见下面一节。

点「已连接」里的方块，进入这个服务的页面，按返回或 Esc 回来。页面上是「AI 助手可以用的操作」：一个可以搜索和全选的清单，只读取和会改数据分组。勾上的，你自己的 AI 助手（MCP、命令行）能列出和调用；没勾的用不了。默认都不勾，勾选立即保存。别人的助手永远用不到你的账号。页面底部是「给空间成员也用」（空间里只有你时不显示）、更新清单、重新授权、再连一个账号和断开。常用操作显示中文名和一句话说明，表在 `src/connect/catalog.ts`，其余显示服务自己的名字；AI 助手读到的仍是服务的原说明。服务增加了工具、或本站补了中文名时点「更新清单」；文档里用过的操作编号和已勾的项不变。授权过期的方块右上角有一个小圆点，点进去第一个按钮就是「重新授权」。同一个账号连了两次只留一个方块，原来的操作编号和勾选不变；对方没有说清是谁时会是两个方块，断开一个即可。断开时对方没有回应的话，这个账号立刻停用，方块上写「正在断开」，之后每 10 分钟重试一次撤销授权。注销账户时同样撤销：账号记录当场删除，撤销要用的那一个凭证和撤销地址加密存在 `revocations` 表里（迁移 `0015`），不关联任何人，撤销成功就删，最长 7 天。网关里的账号一样：OpenConnector 先删凭证再去撤销，失败只记一行日志。`connectors/worker.ts` 在删除请求里记下没送到的撤销请求（网络错误、429、5xx），随回应交给本站，加密存进同一张表，定时原样重发。改这个入口文件后要重新部署网关。网关整个连不上时注销会报错，什么都不删，稍后重试即可。

「给空间成员也用」打开后，空间成员能用你的账号查看数据，能在文档里插入它。关掉、移出空间或断开后立刻失效。在文档里插入数据、给网页用，都和 AI 助手的勾选无关。

Gmail 和 Google 日历不能自动登记，部署方[登记一个 Google 应用](#登记-google-应用)后才出现。其他只放行它认识的应用的服务（本站核对过 GitHub、Slack、HubSpot、Asana 不能自动登记），「添加」里没有它们的方块；粘贴它们的地址时会要求填密钥。部署方接了账户网关后，网关提供的服务会出现在同一片方块里。

## 自定义接口

1. 在「连接器」里点「自定义接口」。站点开通了外部账户授权时，点「授权」，在服务方页面确认权限，回到作品。
2. 在出现的表单里选择请求方式，填写服务地址和作品调用的名称。需要凭证时，选择已授权的账户或填写服务提供的访问凭证。请勿把密钥放入网址、作品代码、对话或上传包。
3. 选择输入参数和返回字段。只返回作品需要的数据。留空会返回全部内容。
4. 选择「仅我自己」或所属空间，保存操作。展开「试用此操作」可发送真实请求。**试用也会修改外部数据。**
5. 将操作关联到这件作品。选择「供所有读者使用」需要创建操作的人或空间所有者确认。作品里新增的声明需要保存并发布。发布版已经声明该操作时，更改授权会影响后续调用，无需重新发布。

读取工具或发送请求失败时，面板会保留输入。写入或删除可能已经生效，请核对外部记录后再决定是否重发。平台不会替你重发业务请求。「使用记录」显示调用时间、请求方式和成败，保留最近 40 条供查询，不记录请求内容或外部结果。

## 在文档里放实时数据

在文档里输入 /，选「连接器数据」。自定义接口的操作也直接列在菜单里；已连接服务的操作有几十个，输入名字才会出现。窗口里是和面板一样的方块：点已连接的服务挑一个操作，填好输入（标着「可不填」的可以留空），插入后在内容块的「设置」里换表格、数字、柱状图、折线图或文字。还没连任何服务时，窗口里直接是可以连接的服务，连上后接着选。

- 每个人打开文档时，服务器按内容块里写定的输入去取，看的人改不了。不需要在 `inkflow.json` 里声明。
- 「谁能看到数据」决定这件作品的授权范围。个人操作只能给自己看。选「空间成员」时，凭链接进来的非成员和公开页读者看不到数据。选「所有读者」要再确认一次，发布后任何打开链接的人都能看到。同一件作品里，一个操作只有一个范围。
- 能自动执行的只有 GET，以及确认过只查询的 POST 和 MCP 工具。添加操作时可以勾选「只查询，不改数据」，也可以在第一次插入时由添加者或空间所有者确认。PUT、PATCH、DELETE 会改数据，不能放进文档。自定义接口里，MCP 服务声明的只读只用来预先勾选，仍需要人确认。已连接的服务按它声明的只读决定：声明只读的直接可用，声明会改数据的不能放进文档，没声明的要账号主人确认。
- 读者只收到这一块显示出来的部分。同样的请求在约 25 秒内共用一次结果，点刷新时约 5 秒。外部数据刚改过时，页面可能晚一点更新。
- 表格最多 200 行、20 列，柱状图 60 项，折线图 400 个点。取回的内容超出时只显示一部分，并写明总数。
- 能编辑并发布这件作品的人，可以添加用同一个操作、填别的输入的内容块。向读者开放前，请确认这个操作本身能查到的内容都可以公开。

## 读者使用自己的账户

声明了外部操作的发布页有「我的连接」图标。拖动图标可以移动入口。打开面板后，选择个人操作，检查作品可读取的内容或可执行的修改，再点「使用我的账户」和「确认关联」。

- 还没有同名操作时，点「添加个人操作」。作品指定操作名称，你决定服务地址和权限。仅使用可信服务提供的地址。
- 授权后，作品可以调用该操作，无需逐次确认。作品可能保存或显示返回的内容。请只给可信的作品授权。
- 「解除关联」停止这件作品使用个人操作，其他作品不受影响。「删除操作」取消该操作的全部关联。「撤销授权」会删除各空间使用此授权的全部操作及关联。服务方无法确认撤销时，页面会提示你检查外部账户设置。
- 匿名浏览器账户依赖本站登录信息。换设备前请使用账户转移功能。清除浏览器数据可能使你失去管理入口。

## Agent 如何接入（较为硬核，可跳过）

每件作品通过 `inkflow.json` 声明可调用的操作。服务器仍会检查这件作品的实际授权。

```json
{
  "connections": ["stock.read"],
  "serverConnections": ["stock.update"]
}
```

```js
// 页面读取
const stock = await inkflow.call('stock.read', { id: 'A17' })

// 项目包的 server.js 中，先核对当前用户和业务规则
const actor = await env.inkflow.actor()
if (!actor.member || !['owner', 'edit'].includes(actor.role)) {
  return Response.json({ error: 'forbidden' }, { status: 403 })
}
return Response.json(await env.inkflow.call('stock.update', { id: 'A17', count: 5 }))
```

`connections` 中的操作可供页面和作品服务端调用。`serverConnections` 中的操作只允许作品服务端调用。公开业务入口需要在服务端校验权限。界面隐藏按钮无法代替权限检查。

### 登记一项操作

`POST /api/connections` 接收 JSON。用浏览器会话管理个人授权。空间凭证可设置团队操作，不能发起个人账户授权或替所有者向访客开放权限。

```json
{
  "workspace": null,
  "oauth": "inventory",
  "action": {
    "name": "stock.update",
    "description": "修改库存",
    "method": "PATCH",
    "url": "https://api.example.org/v1/items/{id}",
    "inputs": { "id": "string", "count": "number" },
    "fields": ["count"]
  }
}
```

- `workspace` 留空或传 `null` 创建个人操作。传空间编号可创建团队操作。上例中的 `oauth` 是账户持有人已授权的服务编号。无需账户授权时省略它。固定凭证使用 `action.token` 和 `action.header`，后者支持 `Authorization` 下的 Bearer 和 `X-API-Key`。同一操作只能选用一种授权方式。
- `inputs` 指定每个必填参数。可选类型为 `string`、`number`、`boolean`、`json`，或一组允许的字符串。参数名和数量必须匹配。地址中的占位符会消耗相应参数。服务地址限公网 HTTPS 域名，禁止改动目标主机或跟随重定向。没有本地代理或内网通道。
- GET 和默认的 DELETE 把剩余参数放进查询串。POST、PUT、PATCH 把剩余参数组成 JSON 请求体。`action.body` 可指定用哪个参数作为整个请求体，也支持 DELETE。`fields` 选择返回对象的顶层字段，缺字段会报告失败。
- MCP 是外部服务列出工具、接收参数并返回结果的协议。选择 `method: "MCP"` 和 `tool` 指定一个工具。`POST /api/connections/discover` 接收 `{url, oauth}` 或 `{url, token, header}`，读取首批工具中的前 100 项。连接器按[流式 HTTP 协议](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports)建立短会话，支持 2025-11-25、2025-06-18 和 2025-03-26。只提供 2026 版的远程服务不在此范围。Agent 连接本站、读取评论和订阅变化使用[另一组接口](MCP.md)。

### 授权、调用和撤销

| 目标 | 请求 |
| --- | --- |
| 列出个人和指定空间可用的操作 | `GET /api/connections?workspace=空间编号` |
| 试用操作 | `POST /api/connections/操作编号/invoke` 传 `{input}` |
| 读取文档内容块的数据 | 草稿用 `POST /api/rooms/作品编号/live/内容块编号`，发布版用 `/api/p/…`。请求不带输入 |
| 确认 POST 或 MCP 操作只查询 | `PATCH /api/connections/操作编号` 传 `{reads}`，限登录的添加者或空间所有者。创建时用 `action.reads` |
| 修改固定凭证 | `PATCH /api/connections/操作编号` 传 `{token}` |
| 读取记录或删除操作 | `GET /api/connections/操作编号/activity` 或 `DELETE /api/connections/操作编号` |
| 关联草稿与发布版共用的操作 | `POST /api/rooms/作品编号/links` 传 `{connection, audience}`。范围为 `personal`、`team` 或 `public` |
| 读者关联发布版声明的个人操作 | `POST /api/p/作品编号/links`，范围限 `personal` |
| 读取或解除关联 | `GET` 访问对应的 `links` 地址，或在末尾加 `/操作编号` 后用 `DELETE` |

## 一键连接是怎么做的（较为硬核，可跳过）

图标和粘贴地址走的是 [MCP 授权规范](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization)：读服务的 401 应答和受保护资源元数据（RFC 9728），找到授权服务器（RFC 8414 或 OIDC 发现），登记本站（优先客户端元数据文档，否则动态注册 RFC 7591），再走授权码加 PKCE S256，带上 `resource`（RFC 8707）。图标行的地址写在 `src/connect/catalog.ts`。部署方只需要 `CONNECTOR_CIPHER` 和数据库迁移 `0010_services.sql`，不需要逐个服务登记应用。本地 `http://localhost` 开发走动态注册。

保护措施：

- 粘贴的地址和授权服务器给出的每个地址，都只允许公网 HTTPS 域名，不带端口、账号或 IP，不跟随跳转，限时 7.5 秒并限制大小。
- 缺少 PKCE S256、元数据里的签发者对不上、授权地址里预塞了参数的服务，不跳转。
- 每个签发者有自己的回调地址。回调只认发起时记下的那个服务器、同一个浏览器会话，且只能用一次；服务器声明带 `iss` 的，缺了或对不上都拒绝（RFC 9207）。
- 只有在授权服务器声明支持 `iss` 时才使用客户端元数据文档，避免别的服务器借本站的公开身份冒充。仅支持动态注册且不返回 `iss` 的服务器，无法完全防住串用回调（RFC 9700 的 mix-up），这是开放注册本身的限制。
- 访问凭证只发给发起授权时的那个服务地址。凭证和客户端密钥用站点密钥加密后入库，接口、日志和页面都拿不到。把密钥原样回显的接口不予接入。
- 本站只发现 2025-11-25、2025-06-18、2025-03-26 版的 MCP 服务，只支持 2026 版的暂时连不上。

接口：`GET /api/services?workspace=` 列出已连接和可添加的服务；`POST /api/services` 传 `{source, service}`；`POST /api/services/address` 传 `{url, key?, name?}`；`GET /api/services/requests/请求编号` 查授权结果；`PATCH /api/services/编号` 传 `{workspace, shared}`，或传 `{actions, agent}` 勾选 AI 助手可以用的操作；`POST /api/services/编号/another` 再连一个账号；`POST /api/services/编号/signin` 或 `/refresh`；`DELETE /api/services/编号`。这些只接受登录的浏览器会话，空间凭证不能连接或管理账号。账户来源的接口定义在 `src/connect/source.ts`。

## 部署方开通账户授权（较为硬核，可跳过）

OAuth 2.0 让用户在服务方页面确认权限。站点通过授权码取得访问凭证。部署方需要在外部服务登记应用、设置回调地址，并完成数据库迁移。使用站点的机密配置保存 `CONNECTOR_CIPHER` 和可选的 `INKFLOW_OAUTH`。前者是经 Base64 或 Base64URL 编码的 32 字节随机密钥，用于加密操作和账户凭证。替换它之前需要迁移已加密的数据。

`INKFLOW_OAUTH` 是服务配置的 JSON 数组。以下示例使用公开客户端和虚构地址。缺少这项配置时，账户授权关闭，公开服务和固定凭证仍可用。

```json
[
  {
    "id": "inventory",
    "label": "库存系统",
    "origin": "https://studio.example.org",
    "issuer": "https://accounts.example.org",
    "authorizationUrl": "https://accounts.example.org/authorize",
    "tokenUrl": "https://accounts.example.org/token",
    "revokeUrl": "https://accounts.example.org/revoke",
    "clientId": "registered-app",
    "resource": "https://api.example.org/v1/",
    "scopes": ["inventory.read", "inventory.write"]
  }
]
```

- `origin` 须与访问站点的协议和域名一致，不加末尾斜杠。`id` 使用小写字母开头，支持小写字母、数字和短横线，最长 40 个字符。每个服务使用[独立的回调地址](https://www.rfc-editor.org/rfc/rfc9700.html#section-4.4.2.2)。示例需登记 `https://studio.example.org/api/connections/oauth/inventory/callback`，服务通过 GET 返回。服务返回 `iss` 时，须与[登记的签发者](https://www.rfc-editor.org/rfc/rfc9207.html)一致。
- `resource` 限定可接收凭证的服务地址。末尾带斜杠表示该路径及其子路径，其他情况要求路径相同。连接需要 OAuth 的 MCP 服务时，请填写对应服务的标准地址并加 `"resourceIndicator": true`，在授权和换取凭证时传递[服务标识](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization)。这一节的登记只给自定义接口用；图标和粘贴地址不需要它。
- 需要客户端密钥时，增加 `clientSecret`。默认使用 `client_secret_basic`，也可设 `"auth": "client_secret_post"`。浏览器授权采用[授权码流程](https://www.rfc-editor.org/rfc/rfc6749.html#section-4.1)和 [PKCE S256](https://www.rfc-editor.org/rfc/rfc7636.html#section-4)，用一次性校验值确认授权请求来自发起登录的浏览器。每次申请有效 10 分钟，同一浏览器向同一服务新发起的申请会替代旧申请。
- 一个站点账户对每个服务保存一份授权。服务返回刷新凭证时，服务器在到期后的下一次调用中续期。服务拒绝续期时，需要撤销旧授权并重新确认。更改服务地址、应用编号、权限列表或签发者会使旧授权失效。单独轮换客户端密钥可沿用已有授权。
- `GET /api/connections/oauth` 列出服务和授权状态。`POST /api/connections/oauth/服务编号` 返回需在当前浏览器打开的授权页。`DELETE` 同一地址撤销授权。配置 `revokeUrl` 后，服务器也会请求服务方[撤销凭证](https://www.rfc-editor.org/rfc/rfc7009.html)。返回的 `remote` 为 `false` 表示需要去服务方检查授权状态。

本项目使用模拟服务验证账户授权、取消、续期和撤销。使用真实服务前，请用测试账户检查回调、权限范围、请求参数和服务方的撤销结果。

## 连接器网关（部署方，可选）

GitHub、Google 云盘/文档/表格、飞书、Slack、钉钉、企业微信和一批「填一个密钥」的服务，由一个自己部署的网关提供。不部署网关时，这些服务不出现，其他连接照常。

网关是 [OpenConnector](https://github.com/oomol-lab/open-connector) 的固定版本 v1.12.1（提交 `919212a`），版本写在 `src/connect/openconnector-services.json`。本仓库不含它的源码，`scripts/connectors.mjs` 在用到时下载到 `.wrangler/connectors/`，不改它的任何文件，只加一个自己的入口 `connectors/worker.ts`。它使用[附加了条件的 Apache 2.0 许可](https://github.com/oomol-lab/open-connector/blob/main/LICENSE.txt)：可以嵌进自己的产品，不能把它本身做成连接器托管服务提供给第三方。

网关的约束：

- 没有公网地址，只有本站经服务绑定访问。控制台、MCP、文件、触发器和原样转发接口一律不应答。
- 缺少加密密钥或管理密码时不启动。外部账户的凭证加密保存。运行记录不写入。
- 每个人一个独立的访问范围，由网关在存储层限定。授权回跳只认发起它的那个浏览器登录。
- 只带清单里的服务。压缩后约 1 MB，本机实测启动后第一个请求约 0.1 秒，内存约 35 MB。

### 本机运行

```sh
npm run connectors dev   # 网关在 8813 端口，并把连接用的密码写进 .dev.vars
npm run dev              # 另开一个终端启动站点
```

用 `http://127.0.0.1:8787` 打开站点。授权回跳地址按这个主机名登记，用 `localhost` 打开时会提示换地址。应用的编号和密钥写进 `.wrangler/connectors/dev/.dev.vars`，改完重启网关。站点端口不同，用 `--site` 和 `--vars` 指定。需要经 HTTP 代理才能上网的机器，本机网关访问不了真实服务。

### 正式部署

网关先部署，站点后部署。

```sh
npx cf d1 create --name inkflow-connectors     # 记下数据库编号
```

在仓库外建一个网关专用的密钥文件（权限 600）：

```sh
OOMOL_CONNECT_ENCRYPTION_KEY=用 openssl rand -base64 32 生成
OOMOL_CONNECT_ADMIN_TOKEN=再生成一个
CONNECTORS_GITHUB_CLIENT_ID=
CONNECTORS_GITHUB_CLIENT_SECRET=
CONNECTORS_GOOGLE_CLIENT_ID=
CONNECTORS_GOOGLE_CLIENT_SECRET=
CONNECTORS_FEISHU_CLIENT_ID=
CONNECTORS_FEISHU_CLIENT_SECRET=
CONNECTORS_SLACK_CLIENT_ID=
CONNECTORS_SLACK_CLIENT_SECRET=
```

没用到的应用整两行删掉，对应的服务就不显示。**加密密钥请另存一份。** 丢失或直接替换后，已连接的账户全部要重新连接。

```sh
export INKFLOW_DOMAIN=example.com CONNECTORS_DB_ID=上面的编号
export CONNECTORS_SECRETS_FILE=网关密钥文件 INKFLOW_SECRETS_FILE=站点密钥文件
npm run connectors deploy -- --dry-run         # 只打包检查
npm run connectors deploy                      # 建表并部署网关
```

然后在站点密钥文件里加一行 `CONNECTORS_TOKEN=`（值等于 `OOMOL_CONNECT_ADMIN_TOKEN`），设置 `INKFLOW_CONNECTORS=inkflow-connectors`，按[发布步骤](DEPLOY.md)发布站点。测试站和正式站各部署一个网关（用 `CONNECTORS_WORKER` 改名），不共用。

### 默认权限和写操作

默认每个服务只申请读取权限。要开写操作，在网关密钥文件里加 `CONNECTORS_WRITE=服务名,服务名`，例如 `github,googledocs`，重新部署后让用户重新授权。读写操作在面板里分开列出，会改数据的操作仍按[上面的规则](#在文档里放实时数据)限制。

| 服务 | 默认能做什么 | 开写操作后增加的权限 |
| --- | --- | --- |
| `github` | 公开仓库的读取和搜索。**读不到私有仓库** | `repo`：读写所有私有和公开仓库。GitHub 没有「只读私有仓库」的权限，要读私有仓库只能开它 |
| `googledrive` | 查找文件、看文件信息 | `drive` |
| `googledocs` | 读文档 | `documents`、`drive.file` |
| `googlesheets` | 读表格 | `spreadsheets`、`drive` |
| `feishu` | 读文档、知识库、表格、多维表格、日程、任务 | 建和改文档、表格、记录、日程、任务 |
| `slack` | 读公开和私有频道的消息、成员。不读私信 | `chat:write`、`reactions:write` |

钉钉只有群机器人，只能往群里发消息。企业微信用智能机器人，能读它看得到的文档、日程、待办和消息。这两项和其余「填一个密钥」的服务（Tavily、Exa、Brave、Perplexity、Firecrawl、Jina、DeepL、Resend、Telegram、OpenWeather、高德）不需要部署方登记应用，用户在面板里自己填。

### 登记 GitHub 应用

1. GitHub 右上角头像 → Settings → 左栏最下面 Developer settings → OAuth Apps → New OAuth App。要归到组织名下，从组织的 Settings 进入同一位置。
2. Application name 填用户在授权页上看到的名字；Homepage URL 填 `https://<你的域名>`；Authorization callback URL 填 `https://<你的域名>/oauth/callback`。
3. Register application 后复制 Client ID，点 Generate a new client secret 复制密钥。
4. 两个值填到 `CONNECTORS_GITHUB_CLIENT_ID`、`CONNECTORS_GITHUB_CLIENT_SECRET`。页面上不用勾权限，权限在授权时申请。

一个 GitHub OAuth App 只能填一个回跳地址，本机调试另建一个（回跳填 `http://127.0.0.1:8787/oauth/callback`）。开了第三方应用限制的组织，需要组织管理员批准后才能读到它的仓库。

### 登记 Google 应用

Gmail 和 Google 日历用 Google 自己的 MCP 服务（[说明](https://developers.google.com/workspace/guides/configure-mcp-servers)），由本站直接连接，不经过网关。云盘、文档、表格经网关。两处可以用同一个应用，登记一次即可。

**连接器必须单独建一个 Google Cloud 项目和应用，不要用「Google 登录」那个。** 登录应用已经是正式版，往上加邮件、网盘这类权限会触发审核，审核期间可能影响所有人登录。配置项也分开：登录用 `GOOGLE_CLIENT_ID`，连接器用 `CONNECTORS_GOOGLE_CLIENT_ID`。部署脚本发现两者属于同一个项目时会停下。

只给自己用：走 Google 的「Personal mode onboarding」快速登记。只对自己的 Google 账号有效，不用审核。

给所有用户用：走正式登记。

1. [Google Cloud 控制台](https://console.cloud.google.com/)顶部的项目选择器 → 新建项目，例如 `inkflow-connectors`。确认后续操作都在这个项目里。
2. API 和服务 → 库，启用 Gmail API、Gmail MCP API、Google Calendar API、Google Calendar MCP API；要用网关里的云盘、文档、表格，再启用 Google Drive API、Google Docs API、Google Sheets API。
3. Google Auth Platform → 开始：填应用名、支持邮箱。受众群体选「外部」。只给自己公司的 Google Workspace 账号用时选「内部」，不需要审核。
4. 品牌塑造：填首页、隐私政策网址和已获授权的网域。
5. 数据访问 → 添加或移除范围，加入下表里要用的权限。
6. 目标对象：发布状态为「测试」时，把使用者的邮箱加进测试用户。
7. 客户端 → 创建客户端 → Web 应用，**勾选「Use this client for an AI-powered agent」**，否则 Gmail 和日历的调用会被拒绝。已获授权的重定向 URI 按用到的填：
   - Gmail、日历：`https://<你的域名>/api/connections/oauth/google/callback`
   - 网关里的 Google 服务：`https://<你的域名>/oauth/callback`
   - 本机调试把域名换成 `http://127.0.0.1:8787`。
8. 客户端 ID 和密钥填成 `CONNECTORS_GOOGLE_CLIENT_ID`、`CONNECTORS_GOOGLE_CLIENT_SECRET`：Gmail 和日历读站点密钥文件，网关服务读网关密钥文件。密钥只在创建时完整显示。站点没配这两项时，Gmail 和日历不显示。只开放其中一个，用 [`CONNECTORS_GOOGLE_SERVICES`](DEPLOY.md) 写明。

同一个人连了几个 Google 服务时，断开其中一个只删除本站保存的凭证；断开最后一个才向 Google 撤销授权，因为撤销会让同一应用的授权一起失效。

审核限制（以 Google 页面为准）：

- 「测试」状态最多 100 个测试用户，**授权 7 天后失效**，需要重新授权。
- 发布为正式版但没通过审核：用户看到「未经验证的应用」警告，总共最多 100 个用户。
- 敏感权限需要提交审核。受限权限（邮件、云盘）审核外还要每年做一次第三方安全评估。

实际申请的权限（隐私政策页据此填写）：

| 权限 | 何时申请 | Google 分级 | 用在哪 |
| --- | --- | --- | --- |
| `openid`、`email` | 五个服务都申请 | 基本 | 认出连的是哪个账号 |
| `profile` | 云盘、文档、表格 | 基本 | 同上 |
| `https://www.googleapis.com/auth/gmail.readonly` | Gmail | 受限 | 搜索、读取邮件、会话、草稿、标签和过滤规则 |
| `https://www.googleapis.com/auth/calendar.calendarlist.readonly` | 日历 | 敏感 | 列出订阅的日历 |
| `https://www.googleapis.com/auth/calendar.events.readonly` | 日历 | 敏感 | 查看和搜索日程 |
| `https://www.googleapis.com/auth/calendar.events.freebusy` | 日历 | 敏感 | 找空闲时间 |
| `https://www.googleapis.com/auth/drive.readonly` | 云盘，默认 | 受限 | 列出和搜索文件、读文件信息和共享设置 |
| `https://www.googleapis.com/auth/documents.readonly` | 文档，默认 | 敏感 | 读取文档内容 |
| `https://www.googleapis.com/auth/spreadsheets.readonly` | 表格，默认 | 敏感 | 读取表格数据 |
| `https://www.googleapis.com/auth/drive` | 云盘或表格开写操作 | 受限 | 新建、修改、删除文件和共享设置 |
| `https://www.googleapis.com/auth/documents` | 文档开写操作 | 敏感 | 新建、修改文档 |
| `https://www.googleapis.com/auth/drive.file` | 文档开写操作 | 基本 | 处理经本应用新建或打开的文件 |
| `https://www.googleapis.com/auth/spreadsheets` | 表格开写操作 | 敏感 | 新建、修改表格 |

Gmail 和日历目前只读：会发信、改标签、建改日程的工具不列出。

读到的内容返回给发起操作的人、作品或这个人的 AI 助手，文档里的实时数据按该内容块的「谁能看到数据」展示，并缓存约 25 秒。本站和网关都不保存读到的内容，只加密保存授权凭证和账号标识。

### 登记飞书应用

1. [飞书开发者后台](https://open.feishu.cn/app) → 创建企业自建应用，填名称、描述、图标。
2. 凭证与基础信息：复制 App ID、App Secret，填到 `CONNECTORS_FEISHU_CLIENT_ID`、`CONNECTORS_FEISHU_CLIENT_SECRET`。
3. 安全设置 → 重定向 URL，添加 `https://<你的域名>/oauth/callback`（本机调试再加 `http://127.0.0.1:8787/oauth/callback`）。页面上有「刷新 user_access_token」开关时打开它。
4. 权限管理 → 用户身份权限，开通下面这些：
   `offline_access`、`auth:user.id:read`、`contact:user.base:readonly`、`contact:user.basic_profile:readonly`、`docx:document:readonly`、`wiki:node:read`、`wiki:node:retrieve`、`wiki:space:read`、`wiki:space:retrieve`、`drive:drive.metadata:readonly`、`space:document:retrieve`、`search:docs:read`、`sheets:spreadsheet:read`、`base:app:read`、`base:table:read`、`base:field:read`、`base:view:read`、`base:record:read`、`calendar:calendar.event:read`、`calendar:calendar.free_busy:read`、`task:task:read`、`task:tasklist:read`。
   开写操作时再加 `docx:document:create`、`docx:document:write_only`、`sheets:spreadsheet:write_only`、`base:record:create`、`base:record:update`、`calendar:calendar.event:create`、`calendar:calendar.event:update`、`task:task:write`。
5. 版本管理与发布 → 创建版本，设置可用范围后申请发布，等企业管理员审核通过。改了权限或开关要重新发版才生效。

自建应用只能给本企业的飞书账号授权。给别的企业用需要做成商店应用并上架审核。

### 登记 Slack 应用

1. [api.slack.com/apps](https://api.slack.com/apps) → Create New App → From scratch，选工作区。
2. OAuth & Permissions → Redirect URLs 添加 `https://<你的域名>/oauth/callback`。Slack 只接受 https，本机调不了。
3. 同页 **User Token Scopes**（不是 Bot）添加 `channels:read`、`channels:history`、`groups:read`、`groups:history`、`users:read`；开写操作时加 `chat:write`、`reactions:write`。
4. Basic Information 复制 Client ID、Client Secret，填到 `CONNECTORS_SLACK_CLIENT_ID`、`CONNECTORS_SLACK_CLIENT_SECRET`。
5. 给别的工作区用时，在 Manage Distribution 里开启公开分发。

### 升级网关版本

改 `src/connect/openconnector-services.json` 里的 `version` 和 `commit`，跑 `npm run connectors build`，再用两个账号同时授权一次，确认互不影响。重点看上游的访问范围（`docs/scopes.md`）、运行记录的写法和动作清单有没有变。
