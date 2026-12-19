const ink='#153e38', pine='#197260', teal='#267d87', ochre='#b26814', rust='#ae4631', grey='#566760'
const shapes=[]
function obj(id,type,x,y,w,h,text,color=ink) {
  shapes.push({id,type,x,y,w,h,text,color})
}
function pen(id,x,y,points,color=pine){
  shapes.push({id,type:'pen',x,y,points,color})
}
function flow(id,from,to,color=pine){shapes.push({id,type:'arrow',from,to,color})}
function txt(id,x,y,w,h,text,color=ink){obj(id,'text',x,y,w,h,text,color)}
function box(id,x,y,w,h,text,color=ink){obj(id,'rect',x,y,w,h,text,color)}
function sticky(id,x,y,w,h,text,color=ochre){obj(id,'note',x,y,w,h,text,color)}
function bird(id,x,y,w,color=pine) {
  pen(id,x,y,[[0,0],[.16,.02],[.36,.12],[.46,.24],[.5,.34],[.56,.23],[.66,.14],[.8,.08],[1,.06]].map(p=>p.map(i=>Math.round(i*w))),color)
}
bird('swift',44,39,46)
bird('swift2',86,27,27,ochre)
txt('name',135,20,445,46,'柳汊湾   /   春季观鸟路线图',ink)
txt('date',585,20,340,46,'4 月 10 日  ·  虚构点位  ·  示意图',grey)
pen('rule',44,79,[[0,0],[882,0]],pine)
txt('line1',44,93,480,45,'主线  A → B → C → D   /   预计 08:25 结束',pine)
txt('closure',530,93,400,45,'浮桥封闭护巢，B 点改走榉树坡。',rust)
flow('ab','a','b')
flow('bc','b','c')
flow('cd','c','d')
flow('be','b','e',teal)
flow('ed','e','d',teal)
box('a',44,155,163,106,'A   柳门钟楼\n06:40  集合\n06:50  出发',ink)
box('b',283,155,163,106,'B   芦沟弯\n07:02 – 07:17\n听苇丛鸟鸣',pine)
box('c',522,155,163,106,'C   榉树坡\n07:33 – 07:48\n看林冠',pine)
box('d',761,155,163,106,'D   鱼鳞亭\n08:00 – 08:15\n数水鸟',ink)
txt('abTime',208,160,73,40,'12 分',pine)
txt('bcTime',447,160,73,40,'16 分',pine)
txt('cdTime',686,160,73,40,'12 分',pine)
txt('alt',44,300,300,44,'备选  A → B → E → D',teal)
txt('criteria',44,348,358,103,'坡道积水或离开 B 点晚于 07:17，\n走石桥南，跳过 C 点。\n步行少用 10 分钟。',grey)
box('e',522,337,163,106,'E   石桥南\n07:27 – 07:42\n看浅滩',teal)
txt('beTime',398,338,95,42,'10 分',teal)
txt('edTime',745,338,92,42,'8 分',teal)
txt('finish',715,395,218,75,'备选 07:50 到 D\n08:15 散队',ink)
pen('rule2',44,481,[[0,0],[882,0]],pine)
sticky('lead',44,514,208,111,'领队  /  选路\nA 点清点人数。\nB 点选 C 或 E。','#f8d88f')
sticky('spot',268,514,208,111,'观察员  /  识鸟\n听声、目击分开报。\n不追鸟，不放录音。','#bce3c5')
sticky('recorder',492,514,208,111,'记录员  /  计数\n记点位和只数。\n存疑写「待核」。','#c1e4e8')
sticky('tail',716,514,208,111,'收队员  /  计时\n转弯后清点人数。\nD 点复核名单。','#f8dfaf')
txt('legend',44,647,882,48,'D 点留 10 分钟核对，08:40 前散队。   /   编辑时拖动点位，双击改字，加便签说明改道。',grey)
pen('reeds',414,395,[[0,9],[7,18],[10,32],[9,14],[5,1],[10,11],[13,30],[21,14],[22,4],[17,13],[15,30],[30,17]],pine)
pen('ripples',401,431,[[0,2],[20,2],[25,0],[28,2],[57,2]],teal)
pen('ripples2',426,440,[[0,0],[21,0]],teal)
export const board={title:'柳汊湾春季观鸟 · 路线白板',kind:'board',shapes}
