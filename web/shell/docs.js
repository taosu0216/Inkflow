// How the header, the page list and the outline of a documentation page respond to the reader. No dependencies.
const $ = (selector, root = document) => root.querySelector(selector)
const calm = matchMedia('(prefers-reduced-motion: reduce)')
const slot = $('.slot'), top = $('.top'), list = $('.list'), outline = $('.outline')

// The header belongs to the page until the page's opening has left the screen. Then it floats.
const away = { opacity: 0, transform: 'translateY(-24px)', filter: 'blur(8px)' }
let leaving
function placeHeader() {
  const past = slot.getBoundingClientRect().bottom <= 0, floating = top.classList.contains('bar')
  if (past && leaving) {
    // The reader turned around in the middle of the exit. Keep the bar.
    leaving.cancel()
    leaving = undefined
  } else if (past && !floating) {
    top.classList.add('bar')
    if (!calm.matches) top.animate([away, { opacity: 1, transform: 'none', filter: 'blur(0)' }], { duration: 320, easing: 'ease-out' })
  } else if (!past && floating && !leaving) {
    if (calm.matches) return top.classList.remove('bar')
    const exit = leaving = top.animate(away, { duration: 120, easing: 'ease-out', fill: 'forwards' })
    exit.onfinish = () => { top.classList.remove('bar'); exit.cancel(); leaving = undefined }
  }
}

// The section being read is the last heading above a line 20% down the window.
const sections = outline ? [...outline.querySelectorAll('a')].map(link => ({ link, heading: document.getElementById(decodeURIComponent(link.hash.slice(1))) })) : []
let here, name
function markSection() {
  let next
  for (const section of sections) if (section.heading.getBoundingClientRect().top <= innerHeight * .2) next = section
  if (next === here) return
  here?.link.removeAttribute('aria-current')
  next?.link.setAttribute('aria-current', 'location')
  here = next
  if (name) name.textContent = here ? here.link.textContent : '本页内容'
  if (here) reveal($('nav', outline), here.link)
}

/** Scroll a list by itself, and only if the entry is out of sight. */
function reveal(box, link) {
  const a = box.getBoundingClientRect(), b = link.getBoundingClientRect()
  if (b.top < a.top + 40 || b.bottom > a.bottom - 56) box.scrollTop += b.top + b.height / 2 - a.top - a.height / 2
}

const arrow = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>'
/** Fade an edge and offer an arrow only while more of the list waits beyond it. The arrows are for the mouse. */
function showMore(side) {
  const box = $('nav', side)
  const look = () => {
    side.toggleAttribute('data-more-above', box.scrollTop > 1)
    side.toggleAttribute('data-more-below', box.scrollHeight - box.clientHeight - box.scrollTop > 1)
  }
  for (const [edge, way] of [['above', -1], ['below', 1]]) {
    const button = Object.assign(document.createElement('button'), { type: 'button', className: 'more ' + edge, tabIndex: -1, innerHTML: arrow })
    button.setAttribute('aria-hidden', 'true')
    button.onclick = () => box.scrollBy({ top: way * box.clientHeight * .6, behavior: calm.matches ? 'auto' : 'smooth' })
    side.append(button)
  }
  box.addEventListener('scroll', look, { passive: true })
  addEventListener('resize', look)
  look()
}

/** One half of the bottom bar, and the sheet it opens. */
function sheetButton(label, icon, source, title) {
  const button = Object.assign(document.createElement('button'), { type: 'button', innerHTML: icon + '<span></span>' })
  $('span', button).textContent = label
  button.setAttribute('aria-haspopup', 'dialog')
  button.onclick = () => {
    const sheet = Object.assign(document.createElement('dialog'), { className: 'sheet' })
    sheet.setAttribute('aria-label', title)
    sheet.innerHTML = '<div class="sheet-head"><span></span><button type="button" aria-label="关闭"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>'
    $('span', sheet).textContent = title
    const entries = $('nav', source).cloneNode(true)
    // The sheet already carries the outline's title.
    if (source === outline) $('b', entries).remove()
    sheet.append(entries)
    sheet.onclose = () => sheet.remove()
    sheet.onclick = event => {
      const link = event.target.closest('a')
      // A click outside the sheet reaches the dialog itself.
      if (event.target === sheet || link || event.target.closest('button')) sheet.close()
      if (link?.hash && link.pathname === location.pathname) {
        event.preventDefault()
        history.pushState(null, '', link.hash)
        document.getElementById(decodeURIComponent(link.hash.slice(1)))?.scrollIntoView()
      }
    }
    document.body.append(sheet)
    sheet.showModal()
    $('[aria-current]', sheet)?.scrollIntoView({ block: 'center' })
  }
  return button
}

const pages = $('nav', list), saved = 'inkflow-docs-list'
try { pages.scrollTop = Number(sessionStorage.getItem(saved)) } catch {}
const current = $('[aria-current]', pages)
if (current) reveal(pages, current)
pages.addEventListener('scroll', () => { try { sessionStorage.setItem(saved, pages.scrollTop) } catch {} }, { passive: true })
showMore(list)
if (outline) showMore(outline)

const drawing = path => `<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`
const dock = Object.assign(document.createElement('div'), { className: 'dock' })
dock.append(sheetButton(current?.textContent ?? '全部文档', drawing('M4 6h16M4 12h16M4 18h16'), list, '全部文档'))
if (outline) {
  const half = sheetButton('本页内容', drawing('M4 6h10M8 12h12M8 18h12'), outline, '本页内容')
  name = $('span', half)
  dock.append(half)
}
document.body.append(dock)

// Everything that follows the scroll position runs at most once per frame.
let queued = false
function follow() {
  if (queued) return
  queued = true
  requestAnimationFrame(() => { queued = false; placeHeader(); markSection() })
}
addEventListener('scroll', follow, { passive: true })
addEventListener('resize', follow)
follow()
