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

// The front page arrives as complete HTML, so it never waits for the editor.
if (location.pathname === '/' && !/^#(agent|join|transfer|invite|account)=/.test(location.hash)) {
  void import('./shell/home').then(home => home.startHome()).catch(() => {
    // Opened while a new version was going out: its files have new names, so ask for the page once more.
    if (!sessionStorage.inkAgain) { sessionStorage.inkAgain = 1; location.reload() }
  })
} else {
  void import('./shell/App')
  if (/^\/room\/|[?&]sample\b/.test(location.pathname + location.search)) void import('./Studio')
  else if (location.pathname === '/new') void import('./shell/Start')
}
