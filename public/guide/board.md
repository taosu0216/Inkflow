# 画白板

适合流程、结构图和便签讨论。多人可以同时移动、编辑和评论。

```json
{
  "title": "下单流程",
  "kind": "board",
  "shapes": [
    {"id": "zone", "type": "frame", "x": 40, "y": 40, "w": 760, "h": 260, "text": "用户侧"},
    {"id": "cart", "type": "rect", "x": 80, "y": 120, "w": 200, "h": 100, "text": "购物车", "fill": "semi", "color": "#2f6db3"},
    {"id": "pay", "type": "diamond", "x": 400, "y": 100, "w": 200, "h": 140, "text": "支付成功？"},
    {"id": "a1", "type": "arrow", "from": "cart", "to": "pay", "text": "提交"}
  ]
}
```

命令行把它存成 .json 后 push。MCP 调用 create_board，传 title 和 shapes。

## 图形

坐标向右、向下增大，x 和 y 是左上角。没有写 w 和 h 时用默认尺寸。

| type | 默认尺寸 | 用途 |
| --- | --- | --- |
| rect、ellipse、diamond、triangle | 176 × 110 | 步骤和判断 |
| hexagon、star、cloud | 176 × 144 | 需要区分的节点 |
| note | 192 × 162 | 便签 |
| text | 220 × 48 | 标题和说明 |
| frame | 480 × 320 | 分区。写在数组前面，其他图形会盖在它上面 |
| icon | 72 × 72 | 图标，必须填 icon，不能带 text |
| image | 320 × 240 | 图片，必须填 src，可填 alt，不能带 text |
| arrow、line | 无 | 连线，用 from 和 to 填图形 id |
| pen | 无 | 手绘，用 points |

- 每个图形都填 id。连线和之后的修改都靠它。
- 连线会跟着图形移动。text 是线上的文字。bend 是弯曲的像素，正数往前进方向的左侧弯，例如向右的线往上弯。heads 可用 end、both、none，只用于 arrow。
- 不连图形的线要自己填 x、y、w、h，w 和 h 是终点相对起点的距离。
- color 用六位颜色值，例如 #2f6db3。
- 图片的 src 是上传后得到的 asset: 地址，和文档里的图片相同。命令行可以直接写本地图片路径，从 JSON 文件所在目录算起。MCP 先用 upload_image。其他方式把文件发到 POST /api/rooms/{id}/assets。alt 是给看不到图的人的说明。图片按原比例放在 w 和 h 的框里。

| 样式 | 可用值 | 用在 |
| --- | --- | --- |
| fill | none、semi、solid | 七种几何图形 |
| stroke | draw、solid、dashed、dotted | 几何图形、连线、手绘 |
| size | s、m、l、xl | 除 frame 和图片外 |
| font | sans、hand、serif、mono | 带文字的图形和连线，frame 除外 |
| align | left、center、right | 几何图形、便签、文字 |
| rotation | 角度 | 除 frame 和连线外 |
| opacity | 0.1 至 1 | 全部 |
| group | 相同名称的图形一起移动 | 全部 |

## 排版

- 图形之间留 80 以上的空隙，线上有文字时留 140 以上。
- frame 的标题显示在边框上方，高约 22，不占框内空间。上下两个分区之间留 50 以上。
- 先定行和列再填坐标，同一列的 x 相同，同一行的 y 相同。
- 连线不要穿过其他图形。绕不开时调整位置，或加 bend。
- 颜色只用来区分类别，三四种就够。
- check、push 和 MCP 的返回里有 warnings 时，说明文字可能放不下、图形重叠或连线穿过图形。改完再交给用户。

默认尺寸能放的汉字如下，英文约多一倍。size 选 s 或 l 时，字号从 18 变成 14 或 26。

| 图形 | 每行汉字 | 行数 |
| --- | --- | --- |
| rect | 8 | 3 |
| ellipse | 7 | 3 |
| diamond | 5 | 3 |
| triangle | 5 | 1 |
| note | 8 | 5 |
| text | 9 | 1 |

## 修改

```json
[
  {"op": "update", "id": "cart", "changes": {"text": "确认订单", "x": 100}},
  {"op": "add", "shape": {"id": "done", "type": "ellipse", "x": 720, "y": 115, "text": "完成"}},
  {"op": "add", "shape": {"id": "a2", "type": "arrow", "from": "pay", "to": "done"}},
  {"op": "remove", "id": "old"}
]
```

一次 1 至 64 项，全部成功才保存。删除图形时，把连着它的箭头一起删除。不能更改已有图形的 id 和 type。

- 命令行：inkflow show 作品，再 inkflow patch 作品 changes.json --revision 版本。
- MCP：read_composition，再 patch_composition。

## 图标名称

```text
check x circle-check circle-x triangle-alert info circle-question-mark star heart thumbs-up thumbs-down smile
frown meh laugh party-popper flag bookmark tag map-pin map compass navigation globe house building-2 store
school hospital factory tent tree-pine trees leaf flower sprout sun moon cloud cloud-rain snowflake zap flame
droplet umbrella mountain waves car bus train-front bike plane ship truck rocket footprints user users
user-check baby bot brain hand handshake eye ear message-circle mail phone video mic bell megaphone send link
calendar clock alarm-clock hourglass file-text folder clipboard-check list-checks notebook-pen book-open
newspaper image camera film music headphones palette brush pencil scissors ruler lightbulb target trophy medal
gift cake coffee utensils pizza apple shopping-cart shopping-bag credit-card wallet banknote receipt percent
chart-column chart-line chart-pie trending-up trending-down database server cpu monitor laptop smartphone
printer wifi battery plug key lock lock-open shield-check bug wrench hammer settings package box layers puzzle
code terminal git-branch workflow network search funnel download upload refresh-cw play power trash-2
arrow-right arrow-left arrow-up arrow-down plus minus dog cat bird fish paw-print stethoscope pill dumbbell
gamepad-2 ticket luggage bed glasses shirt gem crown ghost anchor
```
