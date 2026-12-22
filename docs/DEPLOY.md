# 本机验证和正式发布

**[inkFlow 正式站](https://inkflow.page)使用 Cloudflare Workers、D1、Durable Objects 和 R2。** 正式站和测试站各有域名、数据库、存储桶、协作房间和密钥。一个站点的账号和邀请不能用于另一个站点。

## 本机起步

```sh
npm ci
npm run dev
```

访问 [本机站点](http://127.0.0.1:8787)。`npm run dev` 生成本机密钥、构建静态文件、应用本机数据库变更并启动 Wrangler。密钥已存在时会保留。程序改动后端时，Wrangler 会重新加载。改动前端后，运行 `npm run build` 并刷新网页。

| 要检查什么 | 命令 |
| --- | --- |
| 本地类型和浏览器运行代码 | `npm run check` |
| 无需服务的单元测试 | `npm test`，需要站点或外部服务的用例会跳过 |
| 临时站点、真实数据库接口、浏览器操作 | `npm run verify` |
| 与正式站相同的轻量脚本环境 | `npm run verify -- --portable` |
| 用 WebKit 检查另一套浏览器行为 | `npm run verify -- --webkit` |
| 加上外部服务读写和远程 MCP | `npm run verify -- --portable --external` |
| 不启动浏览器 | `npm run verify -- --no-browser` |

先运行 `npx playwright install chromium webkit` 安装浏览器。机器装有 Google Chrome 时，默认用这套 Chrome。WebKit 使用 Playwright 的浏览器，不能代替实体 iPhone 上的 Safari。两项多指或拖动用例需要 Chrome 的触点模拟工具。

验收命令会分配临时端口、创建独立密钥和数据库，运行结束后关闭服务并移除临时数据。`--external` 会向测试服务发送虚构数据，需要互联网连接。不要在这些用例里填入个人账号和真实业务数据。

## AEL 规格检查

AEL 把需求、代码归属和验收项关联起来。本次验收使用 AEL 0.3.0。建议用 Git 克隆仓库。在没有 Git 信息的 ZIP 解压目录里，构建后运行检查可能把生成的网页文件也算作源码。要保留 ZIP 副本，可以在该副本根目录运行 `git init`，让检查识别仓库的忽略规则，无需提交。

首次检出仓库后，安装 [AEL](https://ael.sh)，生成本机依赖并检查。

```sh
ael setup --non-interactive
ael skill show code
ael check --strict
```

动手前用 `ael contract <文件>` 查看约束。`ael check` 核对声明和引用，业务验证由上面的测试执行。先查清失败原因。修改规格、更新基线或提交代码，需要维护者授权。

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
- `INKFLOW_OAUTH` 可选。若要让用户通过外部服务页面授权，需要注册外部应用，填写与域名匹配的回调地址，把压成单行的 JSON 数组放入同一份密钥文件。见[配置说明](CONNECTORS.md)。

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

### 这一版的数据库变更

这一版新增 `migrations/0006_work_text.sql`，建一张保存作品正文的表，供搜索使用。`0007_mentions.sql` 建一张记录谁被点名的表，供「提到我的」使用。`0008_work_files.sql` 随文件上传功能合入，记录每件作品有哪些上传文件，用来算空间总量。新代码上线前必须先应用它们，否则搜索、点名和上传会报错。

`npm run deploy:test` 和 `npm run deploy:prod` 会在上传代码前自动应用。不用脚本手动发布时，先执行下面的命令。本机的 `npm run dev` 会应用到本机数据库。

```sh
npx cf d1 migrations apply "$INKFLOW_DB_ID" --dir migrations
```

部署前就有的作品还没有正文记录，按正文搜不到。再编辑并保存一次后就能搜到。按标题搜索不受影响。

## 在独立测试站运行整套验收

**请另开终端，加载测试站自己的配置。** 按上面的步骤为测试站准备独立资源，使用 `inkflow-test`、测试子域名、另一套数据库、存储桶和密钥，运行 `npm run deploy:test`。下列命令会创建账户、作品、评论、授权和公开版本。运行结束后，数据会保留。

```sh
(
set -eu
test "$INKFLOW_WORKER" = inkflow-test
export ROOM_TEST_URL="https://$INKFLOW_DOMAIN"
export ROOM_CREATE_KEY="$(node --input-type=module -e "import {parseEnv} from 'node:util'; import {readFileSync} from 'node:fs'; process.stdout.write(parseEnv(readFileSync(process.env.INKFLOW_SECRETS_FILE, 'utf8')).ROOM_CREATE_KEY)")"
export INKFLOW_REMOTE_TEST=1
npm test -- --maxWorkers=2 --testTimeout=60000
npx playwright test --workers=2
INKFLOW_ENGINE=webkit npx playwright test --workers=2
)
```

公网复验不能代替检查真实作品。再用两个独立浏览器打开同一件作品，分别操作草稿和公开版。检查未登录访问、成员身份、断线重连、撤销授权和更新后原链接的行为。查看[验收记录](ACCEPTANCE.md)了解已覆盖的场景。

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

站点按 [AgentReady 2.0.1](https://agentready.org) 设计，`tests/agent-ready.test.ts` 按标准编号检查。部署后用下面的命令核对正文、状态码和入口。

```sh
curl -A Claude-User/1.0 https://inkflow.page/
curl -I https://inkflow.page/p/不存在
curl https://inkflow.page/.well-known/ai-catalog.json
```

域名的防火墙和机器人拦截规则在 Cloudflare 后台，不在仓库里。启用 AI 爬虫拦截会让助手读不到站点。
