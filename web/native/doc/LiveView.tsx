import type { Live } from '../../../src/review'

export function LiveView({ live }: { live: Live }) {
  return <p>{live.title ?? live.connection}</p>
}
