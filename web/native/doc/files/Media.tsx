import { Rows } from '../../../shell/Wait'
import { useRef, useState, type CSSProperties } from 'react'
import { useUrl, type Address } from './address'

export const Missing = ({ children }: { children: string }) => <p role="status" className="ink-attach-note">{children}</p>

export function Media({ kind, name, address, hold }: { kind: 'image' | 'video' | 'audio'; name: string; address: Address; /** Hands the player to what follows it. */ hold?: (player: HTMLMediaElement | null) => void }) {
  const { url, failed, reload, fail } = useUrl(address)
  const [sound, soundOnly] = useState(false)
  const resume = useRef({ tried: '', at: 0 })
  if (failed) return <Missing>{kind === 'image' ? '图片读取失败。' : '这个浏览器放不了这个文件，请下载后打开。'}</Missing>
  if (!url) return <Rows label="正在读取" shape="box" style={{ '--round': '0px', '--tall': kind === 'audio' ? '78px' : 'auto', aspectRatio: kind === 'audio' ? undefined : '16/9' } as CSSProperties} />
  if (kind === 'image') return <img className="ink-attach-picture" src={url} alt={name} draggable={false} onError={fail} />
  /* An address lasts an hour. A long pause gets one more, and carries on from the same place. */
  const retry = (player: HTMLMediaElement) => {
    if (resume.current.tried === url) return fail()
    resume.current = { tried: url, at: player.currentTime }
    // A new address loads by itself. The same one has to be asked for again.
    void reload().then(next => { if (next === url) player.load() })
  }
  const common = {
    controls: true, preload: 'metadata', 'aria-label': name,
    onError: (event: React.SyntheticEvent<HTMLMediaElement>) => retry(event.currentTarget),
  }
  // A time in the address makes iOS show the first frame instead of an empty box.
  return kind === 'video' && !sound ? <video {...common} ref={hold} playsInline src={url + '#t=0.001'} onLoadedMetadata={event => {
    const player = event.currentTarget
    if (!player.videoWidth) soundOnly(true)
    else if (resume.current.at) player.currentTime = resume.current.at
  }} /> : <audio {...common} ref={hold} src={url} onLoadedMetadata={event => { if (resume.current.at) event.currentTarget.currentTime = resume.current.at }} />
}
