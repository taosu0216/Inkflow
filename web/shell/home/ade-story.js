import { $, F, cursorsOf, on } from './core.js'
import { createAde } from './ade.js'
import { phone } from './world.js'
export function adeStory(G) {
  const f = F.web,
    { el, clock } = f,
    host = $('.ade-host', el),
    cur = cursorsOf(f)
  let ade = null
  const open = () => {
    ade ??= createAde(host, G, clock, phone)
  }
  const free = async () => {
    while (ade.busyUser()) await clock.wait(1200)
  }
  async function run() {
    const { xiaolin, ayuan, claude } = cur,
      tree = id => $(`.ade-trees [data-tree=${id}]`, host)
    for (;;) {
      ade.reset()
      ade.select('photo')
      xiaolin.place(1420, 260)
      ayuan.place(-60, 700)
      claude.place(620, 860)
      await clock.wait(1300)
      await ade.edit('lights', '1.6')
      await clock.wait(500)
      await ade.print('<p><i class="b g"></i>灯光接上了，亮度 1.6。</p>', 1100)
      await free()
      await xiaolin.to(ade.pickBtn, 0.5, 0.6)
      await xiaolin.press()
      ade.pickBtn.setAttribute('aria-pressed', 'true')
      await xiaolin.to($('.s-count b', host), 0.5, 0.6)
      ade.outline($('.s-count', host))
      await clock.wait(500)
      await xiaolin.press()
      ade.pickBtn.setAttribute('aria-pressed', 'false')
      xiaolin.act('type', 6e5)
      await ade.ask('[h1.count] 这个数字再大一点')
      xiaolin.act('')
      await free()
      await ade.edit('count', '104')
      ade.picked.classList.remove('on')
      await ade.print('<p><i class="b g"></i>改到 104 了。</p>', 700)
      ade.state('photo', 'done', '改好了，等你看')
      xiaolin.move([1330, 640])
      await clock.wait(3000)
      await free()
      await ayuan.to(tree('print'), 0.6, 0.5)
      await ayuan.press()
      ade.select('print')
      await clock.wait(4200)
      await free()
      await ayuan.to(tree('poster'), 0.6, 0.5)
      await ayuan.press()
      ade.select('poster')
      await clock.wait(1500)
      await free()
      const b = $('[data-answer=over]', host)
      if (b) {
        await ayuan.to(b, 0.5, 0.6)
        await ayuan.press()
        ade.answer('over')
        ade.state('poster', 'done', '改好了，等你看')
      }
      ayuan.move([ayuan.x + 40, ayuan.y + 90])
      await clock.wait(5200)
      await free()
    }
  }
  /* Phones: only the page and its code. The agent changes a number, someone points at the page, the agent changes another. */
  async function small() {
    const { xiaolin } = cur,
      w = host.offsetWidth
    for (;;) {
      ade.reset()
      ade.select('photo')
      xiaolin.place(w + 80, 420)
      await clock.wait(900)
      await ade.edit('lights', '1.6')
      await clock.wait(1500)
      await xiaolin.to($('.s-count b', host), 1.02, 0.5)
      ade.outline($('.s-count', host))
      await xiaolin.press()
      await xiaolin.say('再大一点', 1500)
      ade.picked.classList.remove('on')
      xiaolin.move([w * 0.62, host.offsetTop + 250], 800)
      await ade.edit('count', '104')
      await clock.wait(2600)
      await ade.edit('lon', '10')
      await clock.wait(6500)
    }
  }
  return {
    cursors: cur,
    start: open,
    go: () => (phone ? small() : run()),
    pose() {
      for (const [k, x, y] of [
        ['xiaolin', 1230, 640],
        ['ayuan', 160, 330],
        ['claude', 620, 640],
      ])
        cur[k].place(x, y)
    },
    ready: open,
    lively: () => ade?.lively(),
    render(dt, d) {
      open()
      ade.render(dt, d)
    },
    still() {
      open()
      ade.set($('textarea', host).value.replace('lights: 0', 'lights: 1.6').replace('count: 52', 'count: 104'))
    },
  }
}
