import type { Shown } from '../../../../src/live'

export type Answer = {
  shown?: Shown; at?: number; audience?: string
  /** The connector's name, and what its author says it is for. */
  source?: string; label?: string
  /** Which settings shaped the answer. It differs while a change is still on its way to the server. */
  of?: string
  error?: string; message?: string; fix?: ('personal' | 'team' | 'public')[]
}

export async function readLive(target: { id: string; key?: string }, published: boolean, block: string, fresh: boolean): Promise<Answer> {
  const headers = new Headers({ 'Content-Type': 'application/json' })
  if (target.key) headers.set('Authorization', 'Bearer ' + target.key)
  try {
    const response = await fetch('/api/' + (published ? 'p/' : 'rooms/') + target.id + '/live/' + block, {
      method: 'POST', headers, body: JSON.stringify({ fresh }), credentials: 'same-origin', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(16_000),
    })
    const answer = await response.json() as Answer
    if (response.ok || answer.message) return answer
    return { ...answer, message: answer.error === 'not_found' ? published ? '公开版里还没有这一块。作者发布新版后才能看到。' : '这一块还没有保存好。'
      : answer.error === 'forbidden' ? '你没有查看这份数据的权限。' : '暂时读不到数据。' }
  } catch {
    return { error: 'offline', message: '网络不通，没有读到数据。' }
  }
}

/** Failures that may pass by themselves. The last answer stays on screen beside them. */
export const passing = (error?: string) => ['offline', 'timeout', 'provider_error', 'unavailable'].includes(error ?? '')
