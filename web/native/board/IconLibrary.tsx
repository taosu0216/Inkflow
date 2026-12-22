import { BoardIcon, findIcons, iconLabel } from './icons'

export default function IconLibrary({ query, insert }: { query: string; insert: (name: string) => void }) {
  const names = findIcons(query)
  if (!names.length) return <p role="status">没有找到图标，换个词试试。</p>
  return <div className="ink-icon-grid">{names.map(name => <button key={name} type="button" title={iconLabel(name)}
    aria-label={'插入图标 ' + iconLabel(name)} onClick={() => insert(name)}>
    <BoardIcon name={name} width={22} height={22} strokeWidth={1.7} />
  </button>)}</div>
}
