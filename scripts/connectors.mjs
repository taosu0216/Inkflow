// The connector gateway: a pinned OpenConnector with our own entry file, run beside the site.
//
//   node scripts/connectors.mjs dev [--port 8813] [--site http://127.0.0.1:8787] [--vars .dev.vars]
//   node scripts/connectors.mjs build
//   node scripts/connectors.mjs deploy [--dry-run]
//
// Nothing of OpenConnector is kept in this repository. See docs/CONNECTORS.md.
import { execFileSync, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseArgs, parseEnv } from 'node:util'
import { createLocalKeys } from './local.mjs'

const list = JSON.parse(readFileSync('src/connect/openconnector-services.json', 'utf8'))
const home = resolve('.wrangler/connectors'), source = home + '/src', wrangler = resolve('node_modules/.bin/wrangler')
const fail = message => { console.error(message); process.exit(1) }
const run = (command, args, options = {}) => execFileSync(command, args, { stdio: 'inherit', ...options })
const output = (command, args, cwd) => execFileSync(command, args, { cwd, encoding: 'utf8' }).trim()

/** The exact upstream commit, its dependencies, and the catalog of the listed services only. */
function prepare() {
  const current = existsSync(source + '/.git') && output('git', ['rev-parse', 'HEAD'], source)
  if (current !== list.commit) {
    rmSync(source, { recursive: true, force: true })
    mkdirSync(home, { recursive: true })
    run('git', ['clone', '--quiet', '--depth', '1', '--branch', list.version, 'https://github.com/oomol-lab/open-connector.git', source])
    // A tag can be moved. The commit cannot.
    if (output('git', ['rev-parse', 'HEAD'], source) !== list.commit) fail(list.version + ' 指向的提交和记录的不一致，已停止。')
  }
  if (output('git', ['status', '--porcelain', '--untracked-files=no'], source)) fail(source + ' 里的上游文件被改过，删掉这个目录后重试。')
  // Install scripts of the dependencies are not needed to bundle a Worker, so none of them run.
  if (!existsSync(source + '/node_modules/hono')) run('npm', ['ci', '--ignore-scripts', '--workspaces=false', '--no-audit', '--no-fund'], { cwd: source })
  copyFileSync('connectors/worker.ts', source + '/src/inkflow-worker.ts')
  copyFileSync('src/connect/openconnector-services.json', source + '/src/inkflow-services.json')
  const env = { ...process.env, OPENCONNECTOR_PROVIDERS: list.services.map(item => item.service).join(',') }
  for (const script of ['generate-provider-registry', 'generate-catalog', 'copy-catalog-assets']) {
    run(process.execPath, ['scripts/' + script + '.ts'], { cwd: source, env })
  }
}

function configure(directory, { name, database, site }) {
  mkdirSync(directory, { recursive: true })
  const config = directory + '/wrangler.json'
  writeFileSync(config, JSON.stringify({
    name, main: source + '/src/inkflow-worker.ts',
    compatibility_date: '2026-07-02', compatibility_flags: ['nodejs_compat', 'global_fetch_strictly_public'],
    // No address on the internet: the site reaches it through a service binding and nothing else can.
    workers_dev: false, preview_urls: false,
    assets: { directory: source + '/dist/web', binding: 'ASSETS', run_worker_first: true },
    d1_databases: [{ binding: 'DB', database_name: name, database_id: database, migrations_dir: source + '/migrations' }],
    vars: { OOMOL_CONNECT_ORIGIN: site },
    // Invocation logs would keep the address of each approval callback, authorization code included.
    observability: { enabled: true, logs: { invocation_logs: false } },
  }, null, 1))
  return config
}

const apps = [...new Set(list.services.filter(item => item.sign === 'approve').map(item => item.app.toUpperCase()))]
const secretNames = new Set(['OOMOL_CONNECT_ADMIN_TOKEN', 'OOMOL_CONNECT_ENCRYPTION_KEY', 'CONNECTORS_WRITE',
  ...apps.flatMap(app => ['CONNECTORS_' + app + '_CLIENT_ID', 'CONNECTORS_' + app + '_CLIENT_SECRET'])])
// Google's client numbers begin with the number of the Cloud project they belong to.
const project = id => id?.split('-')[0]

/** Refuse to start without the keys, with half of an application, or with the one that signs people in. */
function check(values, site) {
  for (const key of ['OOMOL_CONNECT_ENCRYPTION_KEY', 'OOMOL_CONNECT_ADMIN_TOKEN']) {
    if ((values[key] ?? '').trim().length < 32) fail('缺少 ' + key + '（至少 32 个字符）。没有它连接器网关不启动。')
  }
  for (const key of Object.keys(values)) {
    if (!secretNames.has(key)) fail('网关的密钥文件里不认识 ' + key)
  }
  for (const app of apps) {
    const id = 'CONNECTORS_' + app + '_CLIENT_ID', secret = 'CONNECTORS_' + app + '_CLIENT_SECRET'
    if (!values[id] !== !values[secret]) fail(id + ' 和 ' + secret + ' 要一起填写。')
  }
  // Sensitive permissions on the sign-in application would send it back to review and could stop everyone from signing in.
  if (values.CONNECTORS_GOOGLE_CLIENT_ID && site.GOOGLE_CLIENT_ID && project(values.CONNECTORS_GOOGLE_CLIENT_ID) === project(site.GOOGLE_CLIENT_ID)) {
    fail('CONNECTORS_GOOGLE_CLIENT_ID 和登录用的 GOOGLE_CLIENT_ID 属于同一个 Google Cloud 项目。连接器要单独建一个项目。')
  }
  const ready = apps.filter(app => values['CONNECTORS_' + app + '_CLIENT_ID'])
  console.log(ready.length ? '已配置的应用：' + ready.join('、') : '还没有配置任何应用：需要授权的服务不会显示。')
}

const newKey = () => randomBytes(32).toString('base64url')

function dev({ port, site, vars }) {
  prepare()
  const directory = home + '/dev', keys = directory + '/.dev.vars'
  const config = configure(directory, { name: 'inkflow-connectors', database: 'local', site })
  if (!existsSync(keys)) {
    writeFileSync(keys, 'OOMOL_CONNECT_ENCRYPTION_KEY=' + newKey() + '\nOOMOL_CONNECT_ADMIN_TOKEN=' + newKey() + '\n', { mode: 0o600 })
  }
  chmodSync(keys, 0o600)
  const values = parseEnv(readFileSync(keys, 'utf8'))
  const path = resolve(vars)
  // A site that has not run yet needs its own keys too, which it would not add to a file that exists.
  if (!existsSync(path)) createLocalKeys(path)
  const written = readFileSync(path, 'utf8')
  check(values, parseEnv(written))
  // The site needs the same password, and only that one.
  if (parseEnv(written).CONNECTORS_TOKEN !== values.OOMOL_CONNECT_ADMIN_TOKEN) {
    const kept = written.split('\n').filter(line => line && !line.startsWith('CONNECTORS_TOKEN=')).join('\n')
    writeFileSync(path, (kept ? kept + '\n' : '') + 'CONNECTORS_TOKEN=' + values.OOMOL_CONNECT_ADMIN_TOKEN + '\n', { mode: 0o600 })
    console.log('已把连接器网关的密码写进 ' + vars + '。重启本机站点后生效。')
  }
  const state = ['--local', '--persist-to', directory + '/state']
  run(wrangler, ['d1', 'migrations', 'apply', 'inkflow-connectors', '--config', config, ...state])
  console.log('应用的回跳地址：' + new URL('/oauth/callback', site).href + '\n密钥和应用写在 ' + keys)
  const child = spawn(wrangler, ['dev', '--config', config, ...state, '--port', port, '--ip', '127.0.0.1', '--inspector-port', '0',
    '--show-interactive-dev-session=false'], { stdio: 'inherit' })
  child.on('exit', code => process.exit(code ?? 1))
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal))
}

/** Bundle without touching any cloud resource, to see that it builds and how large it is. */
function build() {
  prepare()
  const config = configure(home + '/build', { name: 'inkflow-connectors', database: 'local', site: 'https://example.invalid' })
  run(wrangler, ['deploy', '--dry-run', '--minify', '--config', config, '--outdir', home + '/build/out'])
}

function deploy(dryRun) {
  const value = key => process.env[key]?.trim() || fail('缺少 ' + key)
  const domain = value('INKFLOW_DOMAIN'), database = value('CONNECTORS_DB_ID'), file = resolve(value('CONNECTORS_SECRETS_FILE'))
  const name = process.env.CONNECTORS_WORKER || 'inkflow-connectors'
  if (!/^[a-z0-9.-]+\.[a-z]+$/i.test(domain) || !/^[\da-f-]{36}$/i.test(database)) fail('请核对域名和数据库编号。')
  // With the site's own secrets at hand, the two Google applications can be told apart.
  const site = process.env.INKFLOW_SECRETS_FILE ? parseEnv(readFileSync(resolve(process.env.INKFLOW_SECRETS_FILE), 'utf8')) : {}
  check(parseEnv(readFileSync(file, 'utf8')), site)
  prepare()
  const config = configure(home + '/deploy', { name, database, site: 'https://' + domain })
  if (dryRun) return run(wrangler, ['deploy', '--dry-run', '--minify', '--config', config, '--outdir', home + '/deploy/out'])
  run(wrangler, ['d1', 'migrations', 'apply', name, '--remote', '--config', config])
  run(wrangler, ['deploy', '--minify', '--config', config, '--secrets-file', file])
}

const { positionals: [command], values: options } = parseArgs({
  allowPositionals: true,
  options: {
    port: { type: 'string', default: '8813' }, site: { type: 'string', default: 'http://127.0.0.1:8787' },
    vars: { type: 'string', default: '.dev.vars' }, 'dry-run': { type: 'boolean', default: false },
  },
})
if (command === 'dev') dev(options)
else if (command === 'build') build()
else if (command === 'deploy') deploy(options['dry-run'])
else fail('用法：node scripts/connectors.mjs dev | build | deploy [--dry-run]')
