# 做网页

单页内容用 html，组件用 react，文章用 markdown。需要多个页面、第三方库或很多图片时，读 /guide/bundle.md。

| kind | 入口文件 | 说明 |
| --- | --- | --- |
| html | index.html | 脚本和样式写在页面里 |
| react | main.tsx | 默认导出一个组件。可以拆成多个 ts、tsx 文件，styles.css 会自动加入。不能引用第三方库 |
| markdown | index.md | 纯文章。要放交互内容，写一个语言为 inkflow 的代码块，内容填同一作品里另一个 HTML 文件的路径 |

最多 32 个文字文件，合计 96 KiB。文件名用字母、数字、点、下划线和横线。

- 命令行：inkflow push index.html，或 push 含入口文件的目录。目录里的 HTML 引用了其他文件时，会自动按项目包上传。
- MCP：create_room，draft 填 {"title": "名称", "kind": "html", "files": {"index.html": "..."}}。小改动用 edit_file。

## 页面里不能做的事

页面在隔离的框架里运行。

- 不能联网，也不能加载外部脚本、样式、字体和图片。图片写成 data 地址。需要外部数据时读 /guide/data.md。
- localStorage 和 Cookie 不会保存。要记住读者的内容，用 inkflow.data，见 /guide/data.md。
- 不能自动弹出窗口。
- 不能放登录或支付表单去收集密码、银行卡等信息。

## 页面里能用的功能

- 普通的 https 链接可以点。站点会让读者确认后再打开。脚本里用 await inkflow.openLink(url)。
- 读者点击按钮后，用 await inkflow.download('行程.csv', text) 下载文件，最大 4 MiB。后缀可用 csv、tsv、json、txt、md、ics、png、jpg、jpeg、webp、pdf。
- 预览草稿时 inkflow.demo 是 true，草稿和公开版的数据分开保存。

类型声明在 /inkflow.d.ts。

## 交付前检查

- 写好 title 标签，它会成为作品名称。
- 360 像素宽时没有横向滚动，按钮能点到。
- 空数据、出错和加载中都有对应的文字。
- 每个按钮都有用。没有做的功能不要放按钮。
