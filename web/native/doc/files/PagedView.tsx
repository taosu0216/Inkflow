import type { Address } from './address'
import { Missing } from './Media'
import { Pages } from './Pages'
import { Paper } from './Paper'
import { useSheets, type Paged } from './sheets'

type Props = { src: string; name: string; kind: Paged; address: Address; page: number; turn: (page: number) => void }

/** On the page it is a stack of paper. Enlarged, it is laid out for reading. */
export default function PagedView({ src, name, kind, address, large, paused, read, ...at }: Props & { large: boolean; paused: boolean; read: () => void }) {
  const { sheets, problem, retry } = useSheets(src, kind, address)
  if (problem) return <><Missing>{problem}</Missing><p className="ink-attach-retry"><button type="button" onClick={retry}>重试</button></p></>
  if (!sheets) return <Missing>正在打开文件…</Missing>
  return large ? <Pages sheets={sheets} name={name} {...at} /> : <Paper sheets={sheets} name={name} read={read} paused={paused} {...at} />
}
