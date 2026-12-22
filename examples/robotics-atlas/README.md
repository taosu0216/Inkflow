# 机器人行业地图

把公开的融资报道做成一个三页的网站：全景、公司图谱、关系网络。收录 140 家公司，资料截至 2026 年 11 月底。

![关系网络。选中一家投资方，图上亮起它投过的公司。](../../docs/media/network.png)

## 运行

在仓库根目录执行，使用 Node.js 24。

```sh
npm --prefix examples/robotics-atlas ci
npm --prefix examples/robotics-atlas run dev
npm --prefix examples/robotics-atlas run build
npm --prefix examples/robotics-atlas test
node sdk/bundle.ts check ./examples/robotics-atlas
```

## 数据从哪来

- 海外公司取自 F-Prime Capital 的 [Robotics Roundup](https://roboticsroundup.substack.com) 月报，2025 年 1 月到 2026 年 11 月。中国公司取自 36氪、新浪财经、腾讯新闻等报道。每笔融资和每位创始人都带来源链接。
- 这是挑选过的名单，不代表整个行业。中国公司多数来自 2026 年 5 月、10 月和 11 月的盘点，所以页面不画中国的季度趋势。
- 趋势图按月报里的 511 笔融资统计，也包括无人机、自动驾驶和军工。收购、上市和重复刊登的条目已剔除。
- 人民币按 1 美元兑 6.8 元、欧元按 1.16 美元换算。「数亿元」等模糊金额保留原文，不计入合计。
- 原文没写的城市、成立年份和团队标为「未查到」。
- 投资方名称做了合并。例如 NVentures 计入 NVIDIA，美团龙珠计入美团。

地图轮廓来自 [Natural Earth](https://www.naturalearthdata.com)，属于公共领域。

## 平台接口

收藏和对比存在 `private` 记录里，每位读者只能看到自己的。来源链接由站点弹窗确认后打开。关系图的布局在浏览器里计算，没有使用图表库。
