import { createElement, lazy, useState, type ComponentType } from 'react'

/** Like lazy, but code already fetched shows at once, so moving between works never flashes a placeholder. */
export function preloadable<P extends object>(load: () => Promise<{ default: ComponentType<P> }>) {
  let ready: ComponentType<P> | undefined, asked: Promise<{ default: ComponentType<P> }> | undefined
  const fetch = () => asked ??= load().then(module => {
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
