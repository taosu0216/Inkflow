import { createElement, lazy, useState, type ComponentType } from 'react'

/** A phone on the move loses a file now and then. Ask again twice before giving up on it. */
export async function insist<T>(load: () => Promise<T>, waits = [400, 1500]): Promise<T> {
  try { return await load() } catch (error) {
    if (!waits.length) throw error
    await new Promise(resolve => setTimeout(resolve, waits[0]))
    return insist(load, waits.slice(1))
  }
}

/** Like lazy, but code already fetched shows at once, so moving between works never flashes a placeholder. */
export function preloadable<P extends object>(load: () => Promise<{ default: ComponentType<P> }>) {
  let ready: ComponentType<P> | undefined, asked: Promise<{ default: ComponentType<P> }> | undefined
  const fetch = () => asked ??= insist(load).then(module => {
    ready = module.default
    return module
  }, error => {
    asked = undefined
    throw error
  })
  const Later = lazy(fetch)
  function Fetched(props: P) {
    // One instance keeps the component it started with, or React would mount it again.
    const [Shown] = useState<ComponentType<P>>(() => ready ?? Later as unknown as ComponentType<P>)
    return createElement(Shown, props)
  }
  return Object.assign(Fetched, { fetch })
}
