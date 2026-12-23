import type { CSSProperties, ReactNode } from 'react'
import { Rows } from '../../../shell/Wait'

/** An empty sheet, as large as the first page will be, while the file is on its way. */
export const BlankPaper = ({ label }: { label?: ReactNode }) => <div className="ink-desk"><div className="ink-stack" style={{ width: 256, height: 352, background: '#fff', color: '#1a1b1e', padding: '30px 26px', boxSizing: 'border-box', '--rows': '#fff' } as CSSProperties}>
  <Rows label="正在打开文件" shape="lines" count={7} /></div>
  <div className="ink-stack-foot" style={{ width: 256 }}><div>{label ?? ' '}</div></div></div>

export const large = <Rows label="正在打开文件" shape="box" style={{ '--tall': 'min(70dvh,900px)', width: 'min(100%,680px)', margin: '0 auto' } as CSSProperties} />
