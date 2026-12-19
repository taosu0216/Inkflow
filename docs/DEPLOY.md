# 在本机验证和发布测试站

**本机开发只需 Node.js 24 和 npm。** 测试站使用 Cloudflare Workers、D1、Durable Objects 和 R2。请给每个环境使用单独的域名、数据库、存储桶、Worker 名称和密钥，避免测试写入正式数据。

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
| 与测试站相同的轻量脚本环境 | `npm run verify -- --portable` |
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

## 准备 Cloudflare 测试环境

命令使用仓库锁定的 `cf` 版本。使用登录后的 Cloudflare 账户。需要可绑定的测试子域名、已开通的 R2 和 D1。如果资源已经存在，请复用测试资源并核对所属账号。

```sh
npx cf login
npx cf d1 create --name inkflow-test
npx cf r2 buckets create --name inkflow-test-bundles
```

保留 D1 返回的数据库编号。R2 的存储桶名须和下方配置相同。这里明确指定资源，发布脚本关闭了[自动创建存储桶](https://developers.cloudflare.com/r2/api/workers/workers-api-usage/)的选项。

### 创建测试密钥

选择仓库外的目录。下列示例只为新环境创建密钥，文件已存在时会拒绝覆盖。

```sh
umask 077
mkdir -p "$HOME/.config/inkflow/staging"
export INKFLOW_SECRETS_FILE="$HOME/.config/inkflow/staging/secrets.env"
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
export INKFLOW_WORKER=inkflow-test
export INKFLOW_DOMAIN=test.example.com
export INKFLOW_DB_ID='替换为数据库编号'
export INKFLOW_BUCKET=inkflow-test-bundles
export INKFLOW_LOADER=off
npm run deploy:test -- --dry-run
```

试构建会检查类型、编译前后端、核对目标资源、排除意外的公开文件，并检查前端是否带入指定的私有配置。它不会执行数据库迁移或发布代码。确认计划中的测试域名没有其他站点使用后再执行下列命令。

```sh
npm run deploy:test
curl -fsS "https://$INKFLOW_DOMAIN/api/health"
```

脚本按顺序执行 D1 迁移、上传构建结果与密钥、检查站点健康状态。新建自定义域名时，证书生效可能需要时间。发布操作返回异常时，先核对 Worker 和健康地址，避免重复创建资源。若有读者正在使用旧版，请用原来的密钥和存储资源。前端版本回退不会自动撤销数据库变更。

`INKFLOW_LOADER=off` 使用 QuickJS 运行每份作品的服务端代码。只有账户具备 [Dynamic Workers](https://developers.cloudflare.com/dynamic-workers/pricing/) 使用条件且你决定启用时，才设置 `on`。选择运行方式不会自动升级套餐。

## 公网复验

**只在专用测试环境运行。** 下列命令会创建测试账户、作品、评论、授权和部分公开版本，并产生云端读写。测试保留的版本历史和数据会占用存储。现有测试没有自动清空整个数据库的步骤。

```sh
export ROOM_TEST_URL="https://$INKFLOW_DOMAIN"
export ROOM_CREATE_KEY="$(node --input-type=module -e "import {parseEnv} from 'node:util'; import {readFileSync} from 'node:fs'; process.stdout.write(parseEnv(readFileSync(process.env.INKFLOW_SECRETS_FILE, 'utf8')).ROOM_CREATE_KEY)")"
export INKFLOW_REMOTE_TEST=1
npm test -- --maxWorkers=2 --testTimeout=60000
npx playwright test --workers=2
INKFLOW_ENGINE=webkit npx playwright test --workers=2
unset ROOM_TEST_URL ROOM_CREATE_KEY INKFLOW_REMOTE_TEST
```

公网复验不能代替检查真实作品。再用两个独立浏览器打开同一件作品，分别操作草稿和公开版。检查未登录访问、成员身份、断线重连、撤销授权和更新后原链接的行为。查看[验收记录](ACCEPTANCE.md)了解已覆盖的场景。
