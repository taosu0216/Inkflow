import '@fontsource-variable/hanken-grotesk/wght.css'
import './style.css'

// An invitation for the same work changes only the fragment. Reload the session
// so neither an old permission nor an old collaboration socket survives.
window.addEventListener('hashchange', event => {
  const before = new URLSearchParams(new URL(event.oldURL).hash.slice(1))
  const after = new URLSearchParams(new URL(event.newURL).hash.slice(1))
  if ((location.pathname.startsWith('/room/') && before.get('edit') !== after.get('edit')) ||
      (location.pathname === '/' && (after.has('join') || after.has('transfer') || after.has('agent')))) location.reload()
})

// The front page arrives as complete HTML, so it never waits for the editor.
if (location.pathname === '/' && !/^#(agent|join|transfer)=/.test(location.hash)) void import('./shell/home').then(home => home.startHome())
else {
  void import('./shell/App')
  if (/^\/room\/|[?&]sample\b/.test(location.pathname + location.search)) void import('./Studio')
  else if (location.pathname === '/new') void import('./shell/Start')
}
