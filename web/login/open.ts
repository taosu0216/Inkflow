import { useEffect, useState } from 'react'
import { workspaceApi } from '../workspace-api'

export type Ask = {
  view: 'login' | 'taken' | 'notice'
  /** Where to be afterwards, when reloading this address would lose something. */
  next?: string
  message?: string
}
export const openAccount = (ask: Ask) => window.dispatchEvent(new CustomEvent('inkflow:account', { detail: ask }))

/** Which ways of signing in this site offers. None of them means no entry is shown anywhere. */
export type Ways = { email: boolean; google: boolean; local: boolean }
let asked: Promise<Ways> | undefined
export function useWays() {
  const [ways, set] = useState<Ways>()
  useEffect(() => {
    asked ??= workspaceApi<Ways>('login')
    asked.then(set, () => { asked = undefined })
  }, [])
  return ways && { ...ways, any: ways.email || ways.google }
}

/** Leaves for Google. The server builds the address, and no script of Google runs here. */
export async function goToGoogle(options: { intent: 'signin' | 'link' | 'switch'; move?: boolean; next: string }) {
  const { url } = await workspaceApi<{ url: string }>('login/google', 'POST', options)
  location.assign(url)
}

/** Every page reads the account when it loads, so a change of account starts the page again. */
export function arrive(next = location.pathname === '/' ? '/new?open=workspace' : undefined) {
  if (next) history.replaceState(null, '', next)
  location.reload()
}
/** Test accounts, on a developer's own computer. */
export const tryAs = (name: string, next?: string) => workspaceApi('login/test', 'POST', { name }).then(() => arrive(next))
export const reason = (error: unknown) => error instanceof Error ? error.message : '操作失败，请重试。'
