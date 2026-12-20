function watchDecision(render) {
  const collection = 'decisions'
  const key = 'full-session'
  const choices = ['wait', 'switch', 'open']
  let value = 'open', version = 0, phase = 'loading', notice = ''
  let serial = 0
  let listening = false, loading = false, pending = false, writing = false, dispose
  const view = () => render({value, phase, notice, version})
  function receive(rows) {
    const next = rows.find(row => row.key === key)
    if (next && (!choices.includes(next.value?.choice) || !Number.isInteger(next.version))) throw Error()
    // A slow read must not replace the result of a newer write.
    if (next && next.version < version) return
    version = next?.version ?? 0
    value = next?.value?.choice ?? 'open'
  }
  async function refresh() {
    if (loading || writing) { pending = true; return }
    pending = false
    loading = true
    const started = serial
    try {
      const data = window.inkflow.data
      if (!listening) {
        dispose = data.subscribe(collection, refresh)
        listening = true
      }
      const rows = await data.list(collection)
      if (started !== serial) return
      receive(rows)
      phase = 'ready'
    } catch {
      if (started === serial) phase = 'offline'
    } finally {
      loading = false
      view()
      if (pending) refresh()
    }
  }
  async function choose(choice) {
    if (phase !== 'ready' || writing || !choices.includes(choice)) return
    if (choice === value) { notice = ''; view(); return }
    const expected = version
    serial++
    notice = ''
    phase = 'saving'
    writing = true
    view()
    try {
      const rows = await window.inkflow.data.put(collection, key, {choice}, expected)
      receive(rows)
      phase = 'ready'
    } catch (error) {
      notice = error?.code === 'conflict' ? '同事改了选择，请核对后再选。' : '请核对保存结果，必要时重选。'
      phase = 'loading'
      pending = true
    } finally {
      writing = false
      view()
      if (pending) refresh()
    }
  }
  window.addEventListener('online', refresh)
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh() })
  const timer = setInterval(() => { if (!document.hidden) refresh() }, 15000)
  window.addEventListener('pagehide', event => {
    if (event.persisted) return
    clearInterval(timer)
    dispose?.()
  })
  view()
  refresh()
  return {choose, refresh}
}
