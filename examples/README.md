# 助手创作的示例

创作者从空目录开始，读取站点的公开说明，编写本地项目。观鸟、陶艺和维修三个示例使用虚构数据，头顶和机器人行业地图使用公开资料。源码和测试不含个人账号或访问凭证。

## 首页上的四件作品

[头顶](overhead/README.md)把 16,957 颗正在工作的卫星按真实轨道画出来。一张白板、一份文档、一个能改代码的工作台和一张全屏网页，讲的是同一件事，首页展示的就是它们。

## 在文档里评审一个交互原型

[手作课预约](review/README.md)让两个同事决定课程满员时，主按钮该写「加入候补」还是「改选场次」。他们可以合写正文、选句讨论，操作同一份设计的不同版本。一人改选，两人的手机预览都会更新。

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

## 把公开报道做成可以查询的行业网站

[机器人行业地图](robotics-atlas/README.md)有全景、公司图谱和关系网络三个页面。读者可以按国家看公司分布，搜索投资方，查两家机构之间的联系，收藏和对比公司。

![公司分布和融资趋势。圆点越大，公司越多。](../docs/media/atlas.png)

```sh
npm --prefix examples/robotics-atlas ci
npm --prefix examples/robotics-atlas run build
npm --prefix examples/robotics-atlas test
node sdk/bundle.ts push ./examples/robotics-atlas "机器人行业地图"
```

这些示例共用一套[开发工具](../docs/SDK.md)。评审选择、路线计算和维修工单由作品自己处理。
