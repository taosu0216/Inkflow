// Opens the browser signed in to a test account of the local site. The same name is the same account every time.
import { spawn } from 'node:child_process'

const words = process.argv.slice(2), at = words.indexOf('--port')
const port = at < 0 ? process.env.PORT || '8787' : words.splice(at, 2)[1]
const name = words.join(' ').trim() || '小林'
const site = 'http://localhost:' + port
const ready = await fetch(site + '/api/login').then(answer => answer.json(), () => null)
if (!ready?.local) {
  console.error(ready ? '这个站点不是本机开发环境，不能用测试账号。' : '本机站点没有启动。请先运行 npm run dev，或用 --port 指定端口。')
  process.exit(1)
}
const link = site + '/new?open=workspace#test=' + encodeURIComponent(name)
const [command, args] = process.platform === 'darwin' ? ['open', [link]] : process.platform === 'win32' ? ['explorer', [link]] : ['xdg-open', [link]]
if (!process.env.NO_OPEN) spawn(command, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref()
console.log('用「' + name + '」登录：' + link)
