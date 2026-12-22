# 写文档

适合方案、报告、纪要和要人确认的事项。多人可以同时编辑、评论。

```json
{
  "title": "发布方案",
  "kind": "document",
  "blocks": [
    {"type": "heading", "level": 1, "text": "周三发布新版"},
    {"type": "paragraph", "text": [
      {"text": "发布时间定在"},
      {"choice": {"options": ["周三", "周五"], "recommend": "周三"}},
      {"text": "，"},
      {"text": "先备份", "marks": ["bold"]},
      {"text": "。"}
    ]},
    {"type": "table", "rows": [["事项", "负责人"], ["检查数据", "甲"]]},
    {"type": "callout", "tone": "warning", "blocks": [
      {"type": "paragraph", "text": "发布期间不能下单。"}
    ]},
    {"type": "code", "language": "mermaid", "text": "flowchart LR\n  A[检查] --> B[发布]"}
  ]
}
```

title 显示在页面顶栏和作品列表，不会出现在正文里。正文要自己写一级标题。

命令行把它存成 .json 后 push。MCP 调用 create_document，传 title、blocks 和可选的 theme。

## 段落类型

| type | 字段 |
| --- | --- |
| heading | text，level 1 至 6，可选 align |
| paragraph | text，可选 align |
| bullet、number、task | text，可选 children（下级段落）。number 可填 start，task 可填 checked。每一项写成一个段落 |
| table | rows，每行是单元格数组。首行默认是表头，header 填 false 可关闭。最多 200 行、30 列 |
| callout | blocks，tone 可用 note、tip、warning |
| quote | blocks |
| code | text，可选 language。mermaid 会画成图 |
| embed | html，可选 height（80 至 1600）。适合小的可交互内容 |
| divider | 无 |

- text 可以是一段文字，也可以是片段数组。片段有 {text, marks, href}、{break: true} 和 {choice}。
- marks 可用 bold、italic、underline、strike、code、highlight。code 不能和其他样式一起用。
- align 可用 center、right、justify。
- 单元格可以是文字、片段数组，或 {text, header, colspan, rowspan, widths}。合并后每行的列数仍要相同。
- theme 可用 ink、paper、pine、night。
- 全文不超过 768 KiB。

## 请人做决定

choice 是句子里的选项，2 至 12 个，每个最多 80 个字。recommend 填你的建议，并在旁边写清理由。用户选完后，再次读取会看到 answer。答案可能是用户自己写的，不在 options 里。

不要把决定藏在长段落里。一件事一个 choice，放在说明它的那句话里。

## 修改

读取会返回 blocks 和 revision。段落从 0 编号，每个列表项算一段。一次可以提交 1 至 64 项，按顺序执行，编号以前面几项执行后的结果为准。

```json
[
  {"op": "splice", "index": 3, "deleteCount": 1, "blocks": [{"type": "paragraph", "text": "改后的段落"}]},
  {"op": "splice", "index": 5, "deleteCount": 0, "blocks": [{"type": "task", "text": "通知客服"}]}
]
```

- 命令行：inkflow show 作品，再 inkflow patch 作品 changes.json --revision 版本。
- MCP：read_composition，再 patch_composition。

只提交要改的段落。整篇重写会丢掉其他人正在输入的内容和评论位置，也会清掉用户已经选好的答案。
