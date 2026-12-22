# 上传项目包

适合多个页面、第三方库和较多图片。先在本地构建，再上传结果和源码。

```text
项目目录
├── dist/index.html     必需，构建结果。读者只下载 dist
├── dist/assets/…
├── src/…               可选，源码，方便以后取回修改
├── server.js           可选，服务端代码
├── inkflow.json        可选，数据和外部服务声明
└── package.json、README.md、index.html、tsconfig.json、vite.config.ts 或 vite.config.js
```

- 命令行：构建后执行 inkflow push 项目目录。以后用 pull 取回源码，改完重新构建再 push。
- MCP 不能传 ZIP。请改用命令行工具或 SDK。

上限是 ZIP 4 MiB、解压后 12 MiB、256 个文件。隐藏文件和密钥文件会被拒绝。dist 里的内容读者都能看到，不要放私密数据。

## 构建要求

- 资源用相对路径。Vite 请设置 base 为 './'。
- 页面不能联网，所有依赖都打进 dist。用 import 引入数据和图片，不要用 fetch 读取包里的文件。
- 跳到包里的另一页用 inkflow.openPage('next.html')。
- 动态拼出来的图片路径用 inkflow.asset('assets/icon.svg')。
- 表单在 onSubmit 里调用 event.preventDefault()。

页面的其他限制见 /guide/page.md。

## 服务端代码

server.js 是一个打包好依赖的 ESM 文件，最大 1 MiB。

```js
export default {
  async fetch(request, env) {
    const {qty, price} = await request.json()
    if (qty < 1) return Response.json({error: 'invalid_command'}, {status: 400})
    return Response.json({total: qty * price})
  }
}
```

页面用 await inkflow.run('/quote', {qty: 3, price: 40}) 调用。运行环境支持 JSON、Promise、request.url、request.method、request.json()、Response.json 和 env.inkflow。没有 fetch、URL、Node 模块和定时器。权限判断和数据写入见 /guide/data.md。
