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

- 不能联网，也不能加载外部脚本、样式、字体和图片。图片写成 data 地址，或者先上传到这件作品（MCP 用 upload_image），把返回的 `asset:...` 地址原样写进 `src` 或 CSS 的 `url()`，草稿和公开页打开时会换成图片。项目包里的图片放在包里。需要外部数据时读 /guide/data.md。
- localStorage 和 Cookie 不会保存。要记住读者的内容，用 inkflow.data，见 /guide/data.md。
- 不能自动弹出窗口。
- 不能放登录或支付表单去收集密码、银行卡等信息。

## 页面里能用的功能

- 普通的 https 链接可以点。站点会让读者确认后再打开。脚本里用 await inkflow.openLink(url)。
- 读者点击按钮后，用 await inkflow.download('行程.csv', text) 下载文件，最大 4 MiB。后缀可用 csv、tsv、json、txt、md、ics、png、jpg、jpeg、webp、pdf。
- 预览草稿时 inkflow.demo 是 true，草稿和公开版的数据分开保存。
- 让评审的人调参数，用 inkflow.values，见下一节。

类型声明在 /inkflow.d.ts。

## 让评审的人调参数

动画时长、间距、颜色这类要用眼睛定的值，做成页面上的控件，用 inkflow.values 记下用户调到的值。

```html
<!doctype html>
<title>弹簧手感</title>
<label>硬度 <input type="range" min="0" max="10" value="3"></label> <output></output>
<script>
  const input = document.querySelector('input'), show = () => { document.querySelector('output').textContent = input.value }
  inkflow.values.get('stiffness').then(value => { if (value !== null) input.value = value; show() })
  input.oninput = show
  input.onchange = () => inkflow.values.set('stiffness', Number(input.value))
</script>
```

| 调用 | 结果 |
| --- | --- |
| inkflow.values.get(name) | 上次记下的值，没有时是 null |
| inkflow.values.set(name, value) | 记下 JSON 值。只能在用户刚点过或按过页面时调用，例如事件处理函数里，加载时调用返回 false。true 表示已保存，false 表示没有权限或保存失败。value 传 null 清除 |

- name 用 1 至 40 个字母、数字、横线或下划线，以字母或数字开头。同一件作品里同名就是同一个值。
- 每个值最多 2 KiB。在松手时保存（change 事件），不要拖动中连续写。
- 网页改版后值还在。用户按「提交给助手」，你用 inkflow review 读到 name 和 value。
- 只在草稿页记录。公开页上控件照常能用，get 和 set 都返回 null。定下来的值要写回代码再发布。

## 外观

读者先看到内容，再看到控件。没有指定风格时照这里做。用户说了风格，或项目有自己的样式，就用他们的。

- 选中的行用很浅的底色，约为文字颜色的 7%，文字颜色不变。不要把整行涂成黑色或深色。
- 切换视图用一行文字，选中的加深并在下面加一条 2 像素的线。选项只有两三个字时，也可以放进一条浅灰底的圆角条，选中的那格用白底。不要给每个选项都画框。
- 一屏最多一个实心深色按钮，留给最重要的动作。其余按钮用浅底或只有文字。
- 按钮高 32 至 36 像素，字号 14，字重不超过 500。触屏上用 `@media (pointer: coarse)` 把高度加到 44。
- 表格的字一律横排，表头也是。不要用 writing-mode 或旋转把字竖过来。列太多放不下时，先把行和列对调，让名字多的一边竖着往下排；还放不下就让表头折行，外层左右滚动。
- 内容区的高度跟着内容走，不要写固定的最小高度。内容少的时候会留下一大块空白。
- 键盘焦点框用 2 像素的线，加 4 像素圆角，和文字隔开 4 像素。
- 边框用 1 像素的浅灰。能用留白分开的不画框，框里不再套框。
- 正文 16 像素，标题 28 至 40 像素，字重 600 以内。全页一个强调色，分类标签用灰字，不要每类一种颜色。
- 深色模式也要看得清。颜色写成变量，用 prefers-color-scheme 切换。

```css
:root { --ink: #1f2328; --soft: #68707a; --line: #e4e6e9; --tint: color-mix(in srgb, var(--ink) 7%, transparent) }
.row[aria-pressed=true] { background: var(--tint) }
.tabs { display: flex; gap: 20px; border-bottom: 1px solid var(--line) }
.tabs button { padding: 8px 0; border: 0; border-bottom: 2px solid transparent; margin-bottom: -1px; background: none; color: var(--soft); font: inherit }
.tabs button[aria-selected=true] { color: var(--ink); border-color: var(--ink) }
```

## 交付前检查

- 写好 title 标签，它会成为作品名称。
- 360 像素宽时没有横向滚动，按钮能点到。
- 空数据、出错和加载中都有对应的文字。
- 每个按钮都有用。没有做的功能不要放按钮。
