# 本机运行和正式发布

**[inkFlow 正式站](https://inkflow.page)使用 Cloudflare Workers、D1、Durable Objects 和 R2。** 正式站和测试站各有域名、数据库、存储桶、协作房间和密钥。一个站点的账号和邀请不能用于另一个站点。

## 本机起步

```sh
npm ci
npm run dev
```

访问 [本机站点](http://127.0.0.1:8787)。`npm run dev` 生成本机密钥、构建静态文件、应用本机数据库变更并启动 Wrangler。密钥已存在时会保留。程序改动后端时，Wrangler 会重新加载。改动前端后，运行 `npm run build` 并刷新网页。

改完后运行 `npm run check` 检查类型和浏览器运行代码，再打开本机站点实际操作一遍。

## AEL 规格检查

AEL 把需求、代码归属和验收项关联起来。本次验收使用 AEL 0.3.0。建议用 Git 克隆仓库。在没有 Git 信息的 ZIP 解压目录里，构建后运行检查可能把生成的网页文件也算作源码。要保留 ZIP 副本，可以在该副本根目录运行 `git init`，让检查识别仓库的忽略规则，无需提交。

首次检出仓库后，安装 [AEL](https://ael.sh)，生成本机依赖并检查。

```sh
ael setup --non-interactive
ael skill show code
ael check --strict
```

动手前用 `ael contract <文件>` 查看约束。`ael check` 核对声明和引用。先查清失败原因。修改规格、更新基线或提交代码，需要维护者授权。

## 准备 Cloudflare 正式环境

**更新已有站点请跳到[检查并发布](#检查并发布)，沿用原来的资源和密钥。** 首次部署需要一个可绑定的域名，Cloudflare 账号须开通 R2 和 D1。以下命令使用仓库指定的 `cf` 版本。

```sh
npx cf login
npx cf d1 create --name inkflow-prod
npx cf r2 buckets create --name inkflow-prod-bundles
```

保留 D1 返回的数据库编号。R2 的存储桶名须和下方配置相同。这里明确指定资源，发布脚本关闭了[自动创建存储桶](https://developers.cloudflare.com/r2/api/workers/workers-api-usage/)的选项。

### 创建站点密钥

选择仓库外的目录。下列示例只为新环境创建密钥，文件已存在时会拒绝覆盖。

```sh
umask 077
mkdir -p "$HOME/.config/inkflow/prod"
export INKFLOW_SECRETS_FILE="$HOME/.config/inkflow/prod/secrets.env"
node --input-type=module <<'JS'
import {createLocalKeys} from './scripts/local.mjs'
createLocalKeys(process.env.INKFLOW_SECRETS_FILE)
JS
```

- `ROOM_CREATE_KEY` 用于独立测试工具直接创建作品。个人助手应该用工作空间签发的限时凭证。
- `CONNECTOR_CIPHER` 是 32 字节随机密钥，用来加密外部服务凭证。请备份。直接替换会导致旧账户无法使用。
- `BETTER_AUTH_SECRET` 必填，至少 32 个字符，用来签登录 Cookie 和给验证码做摘要。更换它会让所有人退出登录。早先创建的密钥文件里没有这一项时，用 `openssl rand -base64 48 | tr -d '\n'` 生成一个追加进去。本机的 `.dev.vars` 由 `npm run dev` 自动补上。
- `RESEND_API_KEY` 和 `MAIL_FROM` 可选，成对填写。见下面的[邮件验证码](#邮件验证码)。
- `GOOGLE_CLIENT_ID` 和 `GOOGLE_CLIENT_SECRET` 可选，成对填写。见下面的[Google 登录](#google-登录)。
- `CONNECTORS_GOOGLE_CLIENT_ID` 和 `CONNECTORS_GOOGLE_CLIENT_SECRET` 可选，成对填写，填了才能连接 Gmail 和 Google 日历。必须和登录用的应用分属两个 Google Cloud 项目，见[登记 Google 应用](CONNECTORS.md#登记-google-应用)。
- `CONNECTORS_GOOGLE_SERVICES` 和上面两项一起填，写明开放哪些：`gmail`、`googlecalendar`，用逗号分开。没写到的不显示，也连不上。例如日历先通过了审核，就只写 `googlecalendar`。
- `INKFLOW_OAUTH` 可选。若要让用户通过外部服务页面授权，需要注册外部应用，填写与域名匹配的回调地址，把压成单行的 JSON 数组放入同一份密钥文件。见[配置说明](CONNECTORS.md)。

### 邮件验证码

登录和邮件邀请用 [Resend](https://resend.com) 发信。Cloudflare 自己的发信服务仍标为测试版，所以没有用它。

1. 在 Resend 添加发信域名，按它给出的记录配置 DNS，等验证通过。
2. 创建一个只能发信的 API 密钥，填到 `RESEND_API_KEY`。
3. `MAIL_FROM` 填该域名下的发件地址，例如 `inkFlow <login@example.com>`。

两项都不填时，正式站不显示邮箱登录和邮件邀请。本机没有配置时，邮件内容打印在服务日志里，页面会标明是本机模式。

### Google 登录

在 [Google Cloud 控制台](https://console.cloud.google.com/apis/credentials)创建「Web 应用」类型的 OAuth 客户端。授权范围只用 `openid`、`email`、`profile`。已获授权的重定向网址按站点实际使用的地址填写，一个不能少：

```text
https://example.com/api/auth/callback/google
https://www.example.com/api/auth/callback/google
http://127.0.0.1:8787/api/auth/callback/google
http://localhost:8787/api/auth/callback/google
```

回调地址只认这份名单：正式部署认 `INKFLOW_DOMAIN`（开启 `INKFLOW_WWW` 时加上 www），本机认两个 8787 地址。其他端口或域名上不显示 Google 按钮。两项都不填时，页面同样不显示。

### 检查并发布

把示例域名和数据库编号换成该环境的值。密钥文件路径可放进私有启动脚本。不要把这些值加入仓库、作品包或浏览器设置。

```sh
export INKFLOW_WORKER=inkflow-prod
export INKFLOW_DOMAIN=example.com
export INKFLOW_WWW=on
export INKFLOW_DB_ID='替换为数据库编号'
export INKFLOW_BUCKET=inkflow-prod-bundles
export INKFLOW_SECRETS_FILE="$HOME/.config/inkflow/prod/secrets.env"
export INKFLOW_LOADER=off
npm run deploy:prod -- --dry-run
```

`INKFLOW_WWW=on` 将主域名和带 www 的域名指向同一个服务。两个地址共用作品和数据。浏览器分别保存登录状态，请用同一个地址创作和分享。只需要一个域名时，设为 `off`。

试构建会编译前后端，检查类型、目标资源、公开文件和私有配置。它不会修改数据库或发布代码。确认域名属于目标站点后，执行下面的命令。

```sh
npm run deploy:prod
curl -fsS "https://$INKFLOW_DOMAIN/api/health"
```

脚本更新 D1 数据库，上传代码和密钥，检查站点能否访问。域名生效需要时间。脚本最多尝试访问 6 次，只上传 1 次。若 Cloudflare 已接收发布，但网页未打开，请核对域名解析和证书，重试上面的 `curl` 命令。前端版本回退不会自动撤销数据库变更。

用浏览器打开正式域名，确认地址栏没有跳到其他站点。新建一份草稿，在另一个浏览器检查协作。发布后用隐私窗口打开公开链接，确认修改草稿不会改变读者看到的版本。

`INKFLOW_LOADER=off` 使用 QuickJS 运行每份作品的服务端代码。只有账户具备 [Dynamic Workers](https://developers.cloudflare.com/dynamic-workers/pricing/) 使用条件且你决定启用时，才设置 `on`。选择运行方式不会自动升级套餐。

### 账号版本的数据库变更

`migrations/0009_accounts.sql` 给 `people` 加邮箱等列，新建会话、登录方式、验证码、限流计数和邮件邀请几张表。原有的人员编号、空间、作品和权限都不改。部署脚本会自动应用。

已经打开站点的浏览器不用重新登录：第一次访问时，旧的 `ink_session` 换成新会话。

需要退回上一版代码时，旧代码能在新表结构上运行。退回后执行下面这句，让换过会话的浏览器继续认得原账户：

```sh
npx cf d1 execute "$INKFLOW_DB_ID" --command "UPDATE passes SET purpose='session' WHERE purpose='upgraded' AND id IN (SELECT legacy FROM sessions WHERE legacy IS NOT NULL)"
```

新版本上线后才创建的临时账户、绑定后在别的设备上的登录，旧代码认不出。邮箱账户在旧版本上无法登录。重新升级后照常可用。

### 搜索、点名和文件的数据库变更

这一版新增 `migrations/0006_work_text.sql`，建一张保存作品正文的表，供搜索使用。`0007_mentions.sql` 建一张记录谁被点名的表，供「Inbox」使用。`0008_work_files.sql` 随文件上传功能合入，记录每件作品有哪些上传文件，用来算空间总量。新代码上线前必须先应用它们，否则搜索、点名和上传会报错。

`npm run deploy:test` 和 `npm run deploy:prod` 会在上传代码前自动应用。不用脚本手动发布时，先执行下面的命令。本机的 `npm run dev` 会应用到本机数据库。

```sh
npx cf d1 migrations apply "$INKFLOW_DB_ID" --dir migrations
```

部署前就有的作品还没有正文记录，按正文搜不到。再编辑并保存一次后就能搜到。按标题搜索不受影响。

## 先发布到测试站

**请另开终端，加载测试站自己的配置。** 按上面的步骤为测试站准备独立资源，使用 `inkflow-test`、测试子域名、另一套数据库、存储桶和密钥，运行 `npm run deploy:test`。

再用两个独立浏览器打开同一件作品，分别操作草稿和公开版。检查未登录访问、成员身份、断线重连、撤销授权和更新后原链接的行为。

## 发布命令行工具

命令行工具在 `packages/cli`，安装包放在 GitHub 的版本发布页。说明里的安装网址固定指向最新一次发布，附件名必须是 `inkflow.tgz`。

先改 `packages/cli/package.json` 里的 `version`，提交并推送，再执行：

```sh
npm pack ./packages/cli --pack-destination /tmp
mv /tmp/taosu0216-inkflow-*.tgz /tmp/inkflow.tgz
gh release create cli-v1.0.0 /tmp/inkflow.tgz --title "命令行工具 1.0.0"
```

`server.json` 用于登记到 MCP 官方目录，名称 `page.inkflow/inkflow` 需要用域名验证所有权。

## 助手能否读懂站点

站点按 [AgentReady 2.0.1](https://agentready.org) 设计。部署后用下面的命令核对正文、状态码和入口。

```sh
curl -A Claude-User/1.0 https://inkflow.page/
curl -I https://inkflow.page/p/不存在
curl https://inkflow.page/.well-known/ai-catalog.json
```

域名的防火墙和机器人拦截规则在 Cloudflare 后台，不在仓库里。启用 AI 爬虫拦截会让助手读不到站点。
