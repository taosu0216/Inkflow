import type { Action } from './connectors'

// Deployment defaults. An installation can remove these without changing the runtime.
export const available: Action[] = [
  {
    name:'registry.release', description:'查询公开的软件包版本', url:'https://registry.npmjs.org/{package}/latest',
    inputs:{package:['react','hono','vite','yjs','marked','typescript','svelte','vue']}, fields:['name','version'],
  },
]
