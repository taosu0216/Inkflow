import { agentLogo } from './logos'

/** An agent without a known logo gets two letters, because several share an initial. */
export function AgentMark({ name }: { name: string }) {
  const logo = agentLogo(name)
  return logo ? <img src={logo} alt="" draggable={false} /> : <>{[...name.replace(/\s/g, '')].slice(0, 2).join('')}</>
}

const tints = ['#c23b22', '#2f6db3', '#2c7d59', '#7a55b0', '#b5651d', '#0f7f8a']
/** One person keeps one colour wherever their name shows. */
export const tint = (name: string) => tints[[...name].reduce((sum, letter) => sum + letter.codePointAt(0)!, 0) % tints.length]
