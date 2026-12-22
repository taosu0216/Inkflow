import { createContext, useContext, useEffect, useState } from 'react'
import { client } from '../../session'
import { assetPattern } from '../../../src/review'
import { send } from '../doc/files/upload'
import { hold } from '../../shell/leaving'
import type { BoardShape } from '../model'
import type { Point } from '../geometry'

export const pictureTypes = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']
const largest = 25 * 1024 * 1024
/** A picture arrives no bigger than this on the board. A screenshot stays readable and leaves room around it. */
const fitted = { w: 480, h: 360 }

type Work = { id: string; key: string }
const fileName = (src: string) => src.slice(6).replace('.', '-')

/** Where the board gets a picture it names. A published work, a member and an invited reader each have their own way. */
export type PictureSource = (src: string) => Promise<string>
export function pictureSource(room?: Work, publishedId?: string): PictureSource | undefined {
  if (publishedId) return async src => '/api/p/' + publishedId + '/assets/' + fileName(src)
  if (!room) return
  // A picture element cannot send an invitation key, so its holder gets an address for one file.
  return async src => room.key ? (await client.assetLink(room, src)).url : '/api/rooms/' + room.id + '/assets/' + fileName(src)
}
export const Pictures = createContext<PictureSource | undefined>(undefined)

export function Picture({ shape: { src = '', alt, w, h } }: { shape: BoardShape }) {
  const source = useContext(Pictures)
  const [url, set] = useState<string>()
  // An address with a ticket lasts an hour, so one failure asks again before giving up.
  const [failures, fail] = useState(0)
  useEffect(() => {
    let current = true
    source?.(src).then(url => { if (current) set(url) }, () => { if (current) fail(2) })
    return () => { current = false }
  }, [source, src, failures])
  const broken = failures > 1 || !source
  return <>
    <rect className="ink-picture-frame" width={w} height={h} rx={4} />
    {broken ? <text className="ink-picture-lost" x={w / 2} y={h / 2}>图片打不开</text>
      : url && <image key={failures} href={url} width={w} height={h} preserveAspectRatio="xMidYMid meet" onError={() => fail(n => n + 1)}>
        <title>{alt || '图片'}</title>
      </image>}
  </>
}

export type Sending = { id: string; name: string; preview: string; x: number; y: number; w: number; h: number; part: number }
export type Problem = { text: string; passing?: boolean }

async function measure(file: File) {
  const picture = await createImageBitmap(file)
  // Closing a bitmap clears its size, so read it first.
  const { width, height } = picture
  picture.close()
  const scale = Math.min(1, fitted.w / width, fitted.h / height)
  return { w: Math.max(24, Math.round(width * scale)), h: Math.max(24, Math.round(height * scale)) }
}

/** Pictures on their way. Until a file has arrived only this browser shows its place, so no one meets a broken shape. */
export function usePictureUploads(room: Work | undefined, place: (shape: Omit<BoardShape, 'order'>) => void) {
  const [sending, show] = useState<Sending[]>([])
  const [problems, report] = useState<Problem[]>([])
  const tell = (text: string, passing = false) => report(list => list.some(item => item.text === text) ? list : [...list, { text, passing }])

  useEffect(() => {
    if (!problems.some(item => item.passing)) return
    const timer = setTimeout(() => report(list => list.filter(item => !item.passing)), 4000)
    return () => clearTimeout(timer)
  }, [problems])
  useEffect(() => {
    if (!sending.length) return
    const stay = (event: BeforeUnloadEvent) => event.preventDefault()
    addEventListener('beforeunload', stay)
    return () => removeEventListener('beforeunload', stay)
  }, [sending.length > 0])

  /** `at` is where the middle of the row of pictures goes. */
  async function add(files: File[], at: Point) {
    const pictures = files.filter(file => pictureTypes.includes(file.type))
    if (pictures.length < files.length) tell('白板只能放 PNG、JPG、WebP 和 GIF 图片。', true)
    if (!pictures.length) return
    if (!room) return tell('先把作品保存到你的空间，才能放图片。', true)
    report([])
    const ready: (Sending & { file: File })[] = []
    for (const file of pictures) {
      const name = file.name || '图片'
      try {
        if (file.size > largest) throw Error('超过 25 MiB，请压缩后再传。')
        const size = await measure(file).catch(() => { throw Error('读不出这张图片，文件可能已经损坏。') })
        ready.push({ file, name, ...size, x: 0, y: 0, part: 0, id: crypto.randomUUID(), preview: URL.createObjectURL(file) })
      } catch (error) {
        tell('没能放上「' + name + '」：' + (error as Error).message)
      }
    }
    let x = at.x - (ready.reduce((sum, item) => sum + item.w, 0) + 24 * (ready.length - 1)) / 2
    for (const item of ready) {
      item.x = x
      item.y = at.y - item.h / 2
      x += item.w + 24
    }
    show(list => [...list, ...ready])
    // One at a time, so they arrive in the order they were chosen.
    for (const { file, name, id, preview, x, y, w, h } of ready) {
      try {
        const src = await send(room, file, part => show(list => list.map(item => item.id === id ? { ...item, part } : item)))
        if (!assetPattern.test(src)) throw Error('这个文件不是能显示的图片。')
        const alt = file.name.replace(/\.\w+$/, '').trim().slice(0, 300)
        place({ id, type: 'image', src, alt: alt && alt !== 'image' ? alt : '图片', x, y, w, h, color: '#1d1c1a' })
      } catch (error) {
        tell('没能放上「' + name + '」：' + (error as Error).message)
      }
      show(list => list.filter(item => item.id !== id))
      URL.revokeObjectURL(preview)
    }
  }

  /** Pictures copied from another board have to be listed by this one before it can show them. */
  async function bring(from: string, srcs: string[]) {
    const missing = new Set<string>()
    // Held from the first fetch to the last file, so the board is not left halfway through a paste.
    await hold((async () => {
      for (const src of srcs) {
        try {
          if (!room) throw Error()
          const found = await fetch('/api/rooms/' + encodeURIComponent(from) + '/assets/' + fileName(src))
          if (!found.ok) throw Error()
          await send(room, new File([await found.blob()], '图片'), () => {})
        } catch {
          missing.add(src)
        }
      }
    })())
    if (missing.size) tell('有图片带不过来，请在原白板下载后再放进来。')
    return missing
  }

  return { sending, problems, add, bring, tell, dismiss: () => report([]) }
}

export function Arriving({ items }: { items: Sending[] }) {
  return <>{items.map(({ id, name, preview, x, y, w, h, part }) =>
    <g key={id} className="ink-arriving" transform={'translate(' + x + ' ' + y + ')'} role="progressbar" aria-label={'正在上传「' + name + '」'}
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(part * 100)}>
      <rect className="ink-picture-frame" width={w} height={h} rx={4} />
      <image href={preview} width={w} height={h} preserveAspectRatio="xMidYMid meet" />
      <rect className="ink-arriving-track" x={w * .12} y={h - 16} width={w * .76} height={5} rx={2.5} />
      <rect className="ink-arriving-bar" x={w * .12} y={h - 16} width={w * .76 * part} height={5} rx={2.5} />
    </g>)}</>
}
