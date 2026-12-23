import type { ReactNode } from 'react'
import type { Address } from './address'
import { Missing } from './Media'
import { Pages } from './Pages'
import { BlankPaper, large as loading } from './Blank'
import { Paper } from './Paper'
import { useSheets, type Paged } from './sheets'

type Props = { src: string; name: string; kind: Paged; address: Address; page: number; turn: (page: number) => void }

/** On the page it is a stack of paper. Enlarged, it is laid out for reading. */
export default function PagedView({ src, name, kind, address, large, paused, read, label, tools, ...at }: Props & { large: boolean; paused: boolean; read: () => void; label: ReactNode; tools: ReactNode }) {
  const { sheets, problem, retry } = useSheets(src, kind, address)
  if (problem) {
    const said = <><Missing>{problem}</Missing><p className="ink-attach-retry"><button type="button" onClick={retry}>重试</button></p></>
    return large ? said : <div className="ink-desk-off"><div className="ink-stack-foot"><div>{label}</div>{tools}</div>{said}</div>
  }
  if (!sheets) return large ? loading : <BlankPaper label={label} />
  return large ? <Pages sheets={sheets} name={name} {...at} /> : <Paper sheets={sheets} name={name} read={read} paused={paused} label={label} tools={tools} {...at} />
}
