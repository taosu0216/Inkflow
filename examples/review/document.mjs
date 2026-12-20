import { readFileSync } from 'node:fs'
const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
const embed = (name, height) => ({
  type: 'embed',
  height,
  html: read('src/' + name + '.html').replace('/* shared */', () => read('src/shared.js')),
})
const paragraph = (...text) => ({
  type: 'paragraph',
  text:
    text.length === 1 && typeof text[0] === 'string'
      ? text[0]
      : text.map((part) => (typeof part === 'string' ? { text: part } : part)),
})
const bold = (text) => ({ text, marks: ['bold'] })
export const project = {
  title: '预约流程 · 设计评审',
  kind: 'document',
  manifest: { collections: { decisions: 'shared' }, connections: [] },
  blocks: [
    { type: 'heading', level: 1, text: '手作课满员，学员下一步怎么选？' },
    paragraph('周六的手捏陶杯课只剩一个名额。学员点「确认预约」时，另一人订走了最后一席。'),
    { type: 'quote', blocks: [{ type: 'paragraph', text: '本场已满。最后一个名额刚被订走。本次未扣款。' }] },
    paragraph(
      '只想上周六这节课的人可以',
      bold('加入候补'),
      '，时间灵活的人可以',
      bold('改选场次'),
      '。两个入口都保留。',
    ),
    embed('decision', 148),
    { type: 'heading', level: 2, text: '试一遍预约流程' },
    paragraph('请试试两个入口。换个决定，看看哪个按钮更醒目。课程和名额均为虚构，试用不会产生订单。'),
    embed('phone', 568),
    { type: 'heading', level: 2, text: '评审记录' },
    paragraph('选中想改的句子写评论，也可以直接改正文。每完成一项检查，请打勾。'),
    { type: 'task', text: '候补结果写明排第几位、是否订到座位、收到通知后有多久能确认。', checked: false },
    { type: 'task', text: '改选周日下午场，预约结果显示周日 14:00，不再显示周六。', checked: false },
    paragraph(bold('待讨论　'), '退出候补前，要不要提醒学员会失去排位？'),
  ],
}
