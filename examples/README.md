# 两份助手独立创作的项目

这两个例子来自独立的试用。创作者从空目录开始，读取站点的公开说明，在本地写项目。这里保留可供修改的源码、虚构数据和测试。没有测试站的访问凭证、个人账号或已有作品编号。

## 用文档和白板安排一次活动

[观鸟手册](field-guide/document.mjs)包含待办、说明、[路线计算器](field-guide/planner.html)和一张[路线白板](field-guide/board.mjs)的链接。

![手册里的行程试算。切换路线或调整停留时间，页面会重新计算抵达时间。](../docs/media/field.png)

1. 在仓库根目录执行 `npm ci`，使用 Node.js 24。
2. 打开站点「空间与项目 → Agent」，将站点域名、空间访问凭证交给运行环境，分别设为 `INKFLOW_ORIGIN` 和 `INKFLOW_CREATE_KEY`。如需指定项目，请设置 `INKFLOW_PROJECT`。
3. 执行 `node examples/field-guide/create.mjs`。每次运行都会创建两件新草稿，只有空间成员可以打开。
4. 在白板拖动点位、查看连线。在手册中调整出发时间和路线，再邀请同事修改待办。手册中的白板链接指向公开版。准备好分享时，先发布白板，再发布手册。两件作品分别管理版本和访问权限。

## 把报价原型做成一套可试用的工单

[单车维修](service-desk/README.md)有顾客和技师两个页面。顾客选项目，服务端计算报价、生成工单。空间编辑者和所有者可以处理工单，其他读者只能凭工单号查看。这个例子用于虚构的维修流程，不收款。

![单车维修的顾客页。选择服务后可核对报价和工时。](../docs/media/service.png)

在仓库根目录运行以下命令。前四条命令只构建和测试，最后一条会用上面设置的环境变量上传一份草稿。

```sh
npm --prefix examples/service-desk ci
npm --prefix examples/service-desk run build
npm --prefix examples/service-desk test
node sdk/bundle.ts check ./examples/service-desk
node sdk/bundle.ts push ./examples/service-desk "单车维修"
```

用有编辑权限的浏览器打开草稿。试用后由作者选择是否发布。发布时请在两个不同浏览器中分别检查顾客查单和技师改进度，确认普通读者无权操作技师页面。

两个例子都通过同一个 [SDK](../docs/SDK.md) 使用站点提供的功能。项目自身的页面与服务端决定如何计算路线、选择维修项目和处理状态。
