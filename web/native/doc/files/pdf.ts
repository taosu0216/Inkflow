// The legacy build also runs in browsers a few years old, once older.ts has filled what it takes for granted.
import './older'
import { getDocument, GlobalWorkerOptions, TextLayer } from 'pdfjs-dist/legacy/build/pdf.mjs'
import worker from './pdf-worker?worker&url'
import { pictureOf, stopped, type Sheets } from './sheets'

GlobalWorkerOptions.workerSrc = worker
// Character maps and stand-in fonts come from this site. A reader's PDF is never reported to another one.
const local = { cMapUrl: '/pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: '/pdfjs/fonts/', wasmUrl: '/pdfjs/wasm/', iccUrl: '/pdfjs/iccs/' }

const reasons: Record<string, string> = {
  PasswordException: '这个 PDF 设了密码，页面里打不开。请下载后用阅读器打开。',
  InvalidPDFException: '这个 PDF 已经损坏，无法显示。可以下载后用其他阅读器试试。',
}

export async function open(url: string): Promise<Sheets> {
  // Only the parts being looked at are fetched.
  const task = getDocument({ url, ...local, disableAutoFetch: true, disableStream: true, rangeChunkSize: 256 * 1024 })
  try {
    const pdf = await task.promise
    const size = async (number: number) => { const { width, height } = (await pdf.getPage(number)).getViewport({ scale: 1 }); return { width, height } }
    const at = async (number: number, width: number) => {
      const page = await pdf.getPage(number)
      return { page, viewport: page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width }) }
    }
    const draw: Sheets['draw'] = async (number, width, ratio, signal) => {
      const { page, viewport } = await at(number, width)
      stopped(signal)
      const canvas = document.createElement('canvas')
      canvas.width = Math.floor(viewport.width * ratio)
      canvas.height = Math.floor(viewport.height * ratio)
      const drawing = page.render({ canvas, viewport, transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0] })
      const stop = () => drawing.cancel()
      signal.addEventListener('abort', stop)
      try { await drawing.promise } finally { signal.removeEventListener('abort', stop) }
      return canvas
    }
    return {
      count: pdf.numPages, first: await size(1), size, draw,
      async words(number, width, layer, signal) {
        const { page, viewport } = await at(number, width)
        stopped(signal)
        const words = new TextLayer({ textContentSource: page.streamTextContent(), container: layer, viewport })
        signal.addEventListener('abort', () => words.cancel())
        await words.render()
      },
      async take(number) {
        try {
          const bytes: Uint8Array | null = await pdf.extractPages([{ document: null, includePages: [number - 1] }])
          if (!bytes?.length) throw Error('nothing came out')
          return { blob: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }), ending: 'pdf' }
        } catch {
          // Some files do not let their pages be copied out. A picture of the page still works.
          return { blob: await pictureOf(await draw(number, 1600, 1, new AbortController().signal)), ending: 'png' }
        }
      },
      close: () => void task.destroy(),
    }
  } catch (error) {
    void task.destroy()
    throw Error(reasons[(error as Error).name] ?? 'PDF 读取失败。请重试，或下载后打开。')
  }
}
