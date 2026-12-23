import '@fontsource-variable/hanken-grotesk/wght.css'
import './style.css'

// An invitation for the same work changes only the fragment. Reload the session
// so neither an old permission nor an old collaboration socket survives.
window.addEventListener('hashchange', event => {
  const from = new URL(event.oldURL), to = new URL(event.newURL)
  const before = new URLSearchParams(from.hash.slice(1))
  const after = new URLSearchParams(to.hash.slice(1))
  // Stepping through history between two works also changes the fragment. That is not the same work.
  if ((location.pathname.startsWith('/room/') && from.pathname === to.pathname && before.get('edit') !== after.get('edit')) ||
      (location.pathname === '/' && ['join', 'transfer', 'agent', 'invite', 'account'].some(name => after.has(name)))) location.reload()
})

/** A file that did not arrive, or that this browser cannot run, would leave only the plain words of the page. Try again, then say so. */
function again() {
  const tries = Number(sessionStorage.inkAgain) || 0
  if (tries < 2) {
    sessionStorage.inkAgain = tries + 1
    setTimeout(() => location.reload(), 600 * (tries + 1))
    return
  }
  delete sessionStorage.inkAgain
  // The words of a published work can still be read. A draft has none to show.
  document.documentElement.classList.add(location.pathname.startsWith('/p/') ? 'ink-words' : 'ink-stopped')
  const note = document.createElement('p'), retry = document.createElement('button')
  note.setAttribute('role', 'alert')
  note.style.cssText = 'position:fixed;inset:auto 16px 16px;z-index:9;display:flex;align-items:center;justify-content:space-between;gap:12px;max-width:440px;margin:0 auto;padding:10px 10px 10px 16px;border-radius:12px;background:#fff;color:#1a1b1e;box-shadow:0 0 0 1px #1a1b1e14,0 8px 28px #1a1b1e29;font:14px/1.5 system-ui,sans-serif'
  retry.style.cssText = 'flex:none;height:36px;padding:0 14px;border:0;border-radius:8px;background:#1a1b1e12;color:inherit;font:inherit'
  retry.textContent = '重试'
  retry.onclick = () => location.reload()
  note.textContent = '页面没有完整打开。请重试，或换一个浏览器。'
  note.appendChild(retry)
  document.body.appendChild(note)
}
const arrived = () => { delete sessionStorage.inkAgain }

// A browser frames the button last clicked as soon as any key goes down, even for a shortcut. The frame waits for a key that moves.
addEventListener('pointerdown', () => document.documentElement.setAttribute('data-pointer', ''), true)
addEventListener('keydown', event => { if (event.key === 'Tab' || event.key?.startsWith('Arrow')) document.documentElement.removeAttribute('data-pointer') }, true)

// The front page arrives as complete HTML, so it never waits for the editor.
if (location.pathname === '/' && !/^#(agent|join|transfer|invite|account)=/.test(location.hash)) {
  void import('./shell/home').then(home => { home.startHome(); arrived() }).catch(() => {
    // Opened while a new version was going out: its files have new names, so ask for the page once more.
    if (!sessionStorage.inkAgain) { sessionStorage.inkAgain = 1; location.reload() }
  })
} else {
  void import('./shell/App').then(arrived, again)
  if (/^\/room\/|[?&]sample\b/.test(location.pathname + location.search)) void import('./Studio').catch(() => {})
  else if (location.pathname === '/new') void import('./shell/Start').catch(() => {})
}
