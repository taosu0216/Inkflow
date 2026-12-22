# 头顶

首页用这四件作品讲同一件事：几个人和几个 agent，一起把 16,957 颗正在工作的卫星画成一张网页。首页和这里用的是同一份代码。

| 作品 | 源文件 | 类型 |
| --- | --- | --- |
| 《头顶》怎么做 | [board.json](board.json) | 白板 |
| 天上有多少颗卫星 | [document](document) | 文档，里面嵌了一张能换排法的图 |
| 三个 agent 一起做《头顶》 | [workspace](workspace) | 网页。改 `scene.ts` 里的数字，右边的地球跟着变 |
| 头顶 | [page](page) | 网页。点任意一颗卫星，看它叫什么、飞多高 |

## 运行

在仓库根目录执行，使用 Node.js 24。

```sh
npm ci
node examples/overhead/build.mjs
inkflow push examples/overhead/board.json
inkflow push examples/overhead/document/dist/document.json
inkflow push examples/overhead/workspace --title "三个 agent 一起做《头顶》"
inkflow push examples/overhead/page --title "头顶"
```

发布后，把四个公开网址填进 `web/shell/home/works.json`，首页上才会出现「打开这件作品」。

## 数据从哪来

- 轨道来自 [CelesTrak](https://celestrak.org/NORAD/elements/) 的在轨卫星名单，2026 年 12 月 22 日下载。没有公开轨道的卫星不在里面。
- 位置按下载时的轨道往后推算，考虑了地球扁率带来的缓慢偏转，没有算大气阻力。过几周误差会变大，隔一段时间要重新下载：

  ```sh
  curl -o active.csv "https://celestrak.org/NORAD/elements/gp.php?GROUP=active&FORMAT=csv"
  python3 examples/overhead/orbits.py active.csv
  ```

  数量会变。更新后，文档、白板、网页和首页里写的数字也要一起改。
- 归类按卫星名字和高度判断。「其他宽带星座」指一网、千帆、国网、铱星这类通信星座。「科研、遥感和其他」是剩下的全部。
- 地面、夜间灯光和云图来自 NASA：Blue Marble Next Generation、Black Marble 2016，以及 VIIRS 卫星 2026 年 9 月 22 日的影像。

## 其他素材

| 素材 | 来源 | 许可 |
| --- | --- | --- |
| 图标 | [kubai-icons](https://www.npmjs.com/package/kubai-icons) | MIT |
| Claude Code、Codex 等标志 | [Lobe Icons](https://github.com/lobehub/lobe-icons) | MIT。标志归各自公司所有 |
| 头像 | [Unsplash](https://unsplash.com/license) | Unsplash License |
| 未来荧黑、思源宋体、龙藏体、Hanken Grotesk | [Fontsource](https://fontsource.org) | SIL OFL 1.1 |
