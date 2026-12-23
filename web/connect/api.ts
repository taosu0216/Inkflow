import { useEffect, useRef, useState } from 'react'
import { workspaceApi as api } from '../workspace-api'

export type Offer = {
  service: string; label: string; icon?: string; source: string; sign: 'approve' | 'paste' | 'none'
  fields?: Field[]; connected?: string
}
export type Field = { name: string; label: string; secret: boolean; optional?: boolean; help?: string; link?: string }
export type Ability = { id: string; name: string; title: string; description: string; reads: boolean; agent: boolean; inputs: Record<string, unknown> }
export type Service = {
  id: string; service: string; name: string; account?: string; host?: string
  sign: Offer['sign']; expired: boolean; closing: boolean; shared: boolean; fields?: Field[]; actions: Ability[]
}
export type Listing = { canShare: boolean; alone: boolean; services: Service[]; offers: Offer[] }
export type Step =
  | { state: 'connected'; id: string }
  | { state: 'approve'; url: string; request: string }
  | { state: 'key'; message: string }
  | { state: 'preview'; preview: string; name: string }

export const loadServices = (workspace?: string) => api<Listing>('services' + (workspace ? '?workspace=' + workspace : ''))
export const said = (problem: unknown) => problem instanceof Error ? problem.message : '没有成功，请重试。'

type Waiting = { request: string; url: string; blocked: boolean }

/** An approval on another site's page: opens it, then watches until the account arrives. */
export function useApproval(done: (id?: string) => void, fail: (message: string) => void) {
  const [waiting, wait] = useState<Waiting>()
  const latest = useRef({ done, fail })
  latest.current = { done, fail }

  useEffect(() => {
    if (!waiting) return
    let current = true, asking = false
    const check = async () => {
      if (asking) return
      asking = true
      try {
        const found = await api<{ state: 'waiting' | 'connected' | 'failed'; id?: string; reason?: string }>('services/requests/' + waiting.request)
        if (!current || found.state === 'waiting') return
        wait(undefined)
        if (found.state === 'connected') latest.current.done(found.id)
        else latest.current.fail(found.reason ?? '没有完成授权。')
      } catch (problem) {
        // Another view already took the finished request.
        if (current && (problem as { status?: number }).status === 404) { wait(undefined); latest.current.done() }
      } finally { asking = false }
    }
    const timer = setInterval(check, 2000), patience = setTimeout(() => wait(undefined), 600_000)
    const channel = window.BroadcastChannel ? new BroadcastChannel('inkflow:service') : undefined
    if (channel) channel.onmessage = () => void check()
    addEventListener('focus', check)
    return () => {
      current = false
      clearInterval(timer)
      clearTimeout(patience)
      channel?.close()
      removeEventListener('focus', check)
    }
  }, [waiting?.request])

  /** `popup` is a window opened inside the click. One opened after waiting for an answer may be blocked. */
  function follow(step: { url: string; request: string }, popup?: Window | null) {
    if (new URL(step.url).protocol !== 'https:') throw Error('授权地址需要使用 HTTPS。')
    let opened = popup && !popup.closed ? popup : null
    if (opened) opened.location.replace(step.url)
    else {
      opened = window.open(step.url, '_blank')
      if (opened) opened.opener = null
    }
    wait({ ...step, blocked: !opened })
  }
  return { waiting, follow, cancel: () => wait(undefined) }
}

export function blank() {
  const popup = window.open('about:blank', '_blank')
  if (popup) {
    // The other site never gets a handle on this page.
    popup.opener = null
    popup.document.title = '等待授权'
    // Nothing of this page's style reaches there.
    popup.document.body.innerHTML = '<main style="display:grid;place-content:center;justify-items:center;gap:14px;height:100vh;margin:-8px;background:#fff;color:#6d7076;font:15px/1.5 system-ui,sans-serif"><img src="' + location.origin + '/inkflow.svg" width="40" height="40" alt="inkFlow" style="border-radius:10px">正在打开授权页…</main>'
  }
  return popup
}

/** A second line under a tile, only where one service has two accounts. */
export function accountLine(service: Service, all: Service[]) {
  const same = all.filter(item => item.service === service.service)
  return same.length > 1 ? service.account ?? '账号 ' + (same.indexOf(service) + 1) : undefined
}
