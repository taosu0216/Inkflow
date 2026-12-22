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

## 作者添加操作

1. 保存作品，点左侧栏的「连接器」。站点开通了外部账户授权时，点「授权」，在服务方页面确认权限，回到作品。
2. 点「添加操作」。选择请求方式，填写服务地址和作品调用的名称。需要凭证时，选择已授权的账户或填写服务提供的访问凭证。请勿把密钥放入网址、作品代码、对话或上传包。
3. 选择输入参数和返回字段。只返回作品需要的数据。留空会返回全部内容。
4. 选择「仅我自己」或所属空间，保存操作。展开「试用此操作」可发送真实请求。**试用也会修改外部数据。**
5. 将操作关联到这件作品。选择「供所有读者使用」需要创建操作的人或空间所有者确认。作品里新增的声明需要保存并发布。发布版已经声明该操作时，更改授权会影响后续调用，无需重新发布。

读取工具或发送请求失败时，面板会保留输入。写入或删除可能已经生效，请核对外部记录后再决定是否重发。平台不会替你重发业务请求。「使用记录」显示调用时间、请求方式和成败，保留最近 40 条供查询，不记录请求内容或外部结果。

## 在文档里放实时数据

在文档里输入 /，选「连接器数据」。已经能用的操作也直接列在「外部数据」一组里。挑一个操作，填好输入，点「取数据」看真实结果，选表格、数字、柱状图、折线图或文字，再插入。还没有连接器时，可以在同一个窗口里授权服务或添加操作。插入后，能编辑的人可以点内容块上的「设置」修改。

- 每个人打开文档时，服务器按内容块里写定的输入去取，看的人改不了。不需要在 `inkflow.json` 里声明。
- 「谁能看到数据」决定这件作品的授权范围。个人操作只能给自己看。选「空间成员」时，凭链接进来的非成员和公开页读者看不到数据。选「所有读者」要再确认一次，发布后任何打开链接的人都能看到。同一件作品里，一个操作只有一个范围。
- 能自动执行的只有 GET，以及确认过只查询的 POST 和 MCP 工具。添加操作时可以勾选「只查询，不改数据」，也可以在第一次插入时由添加者或空间所有者确认。PUT、PATCH、DELETE 会改数据，不能放进文档。MCP 服务自己声明的只读只用来预先勾选，仍需要人确认。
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
- `resource` 限定可接收凭证的服务地址。末尾带斜杠表示该路径及其子路径，其他情况要求路径相同。连接需要 OAuth 的 MCP 服务时，请填写对应服务的标准地址并加 `"resourceIndicator": true`，在授权和换取凭证时传递[服务标识](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization)。此版本需要部署方登记服务，未实现自动发现授权服务器或客户端动态注册。
- 需要客户端密钥时，增加 `clientSecret`。默认使用 `client_secret_basic`，也可设 `"auth": "client_secret_post"`。浏览器授权采用[授权码流程](https://www.rfc-editor.org/rfc/rfc6749.html#section-4.1)和 [PKCE S256](https://www.rfc-editor.org/rfc/rfc7636.html#section-4)，用一次性校验值确认授权请求来自发起登录的浏览器。每次申请有效 10 分钟，同一浏览器向同一服务新发起的申请会替代旧申请。
- 一个站点账户对每个服务保存一份授权。服务返回刷新凭证时，服务器在到期后的下一次调用中续期。服务拒绝续期时，需要撤销旧授权并重新确认。更改服务地址、应用编号、权限列表或签发者会使旧授权失效。单独轮换客户端密钥可沿用已有授权。
- `GET /api/connections/oauth` 列出服务和授权状态。`POST /api/connections/oauth/服务编号` 返回需在当前浏览器打开的授权页。`DELETE` 同一地址撤销授权。配置 `revokeUrl` 后，服务器也会请求服务方[撤销凭证](https://www.rfc-editor.org/rfc/rfc7009.html)。返回的 `remote` 为 `false` 表示需要去服务方检查授权状态。

本项目使用模拟服务验证账户授权、取消、续期和撤销。使用真实服务前，请用测试账户检查回调、权限范围、请求参数和服务方的撤销结果。
