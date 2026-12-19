import {readFileSync} from 'node:fs'
const t=text=>({text}),bold=text=>({text,marks:['bold']})
const h=(text,level=2)=>({type:'heading',level,text})
const p=(...text)=>({type:'paragraph',text:text.map(v=>typeof v==='string'?t(v):v)})
const task=(role,text,checked=false)=>({type:'task',text:[bold(role+'　'),t(text)],checked})
export function guide(boardUrl) {
const link={text:'打开路线白板 ↗',href:boardUrl}
return {kind:'document',title:'柳汊湾春季观鸟 · 行动手册',blocks:[
  h('柳汊湾春季观鸟',1),
  p(bold('4 月 10 日（周六）06:40 集合'),'。认准 A 点柳门钟楼下的绿长椅。06:50 出发，08:40 前在 D 点鱼鳞亭散队。'),
  {type:'quote',blocks:[p(bold('浮桥封闭护巢。'),'B 点走榉树坡。坡道积水或离开 B 点晚于 07:17，改走石桥南，少走 10 分钟。')]},
  p(link,'　·　2027 年春季演练，点位和路况均为虚构。'),
  h('行程试算'),
  p('选路线，改出发时间或每站停留时长。若两条路线都超时，缩短停留时间。'),
  {type:'embed',height:415,html:readFileSync(new URL('./planner.html',import.meta.url),'utf8')},
  h('沿途看什么'),
  p(bold('07:02　B 芦沟弯'),'　在步道上听苇丛鸟鸣。听到叫声却没看清，记作「只听见」。'),
  p(bold('07:33　C 榉树坡'),'　站在林道转角看树冠。观察员报出树种和枝头方位，队友找鸟。'),
  p(bold('07:27　E 石桥南（备选）'),'　从桥南平台看浅滩。走 E 就跳过 C，07:50 到 D。'),
  p(bold('D 鱼鳞亭　主线 08:00 到达'),'　从左到右数水鸟。主线 08:25 散队，备选 08:15 散队。两条路线都留 10 分钟核对记录。'),
  {type:'divider'},
  h('分工与勾选'),
  task('领队','把浮桥绕行方案标到路线白板。',true),
  task('收队员','集合时清点人数，检查望远镜、纸笔和水。每次转弯后复点。'),
  task('领队','在 B 点确认路况，告诉全队走 C 还是 E。两条路都关闭就折返 A 点，清点人数后散队。'),
  task('观察员','区分听声和目击。发现鸟巢请退回步道，不追鸟，不播放鸟鸣。'),
  task('记录员','每站记时间、点位、鸟名、只数和观察方式。认不准的写「待核」。'),
  task('收队员','散队前核对人数。记录员合并重复记录，删除巢位细节。'),
  h('现场记录'),
  p(bold('示例　'),'07:08 ｜ B 芦沟弯 ｜ 待核 ｜ 至少 1 只 ｜ 只听见，芦苇中有两声短鸣。'),
  p('时间＿＿　点位＿＿　鸟名＿＿　只数＿＿　观察方式与特征＿＿'),
  p('改道记录　离开 B 点的时间＿＿　所选路线＿＿　原因＿＿')
]}
}
