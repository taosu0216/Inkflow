import { pictureOf, stopped, type Paged, type Sheets, type Size } from './sheets'

const reasons: Record<string, string> = {
  encrypted: '这个文件设了密码，页面里打不开。请下载后打开。',
  'unsupported-encryption': '这个文件设了密码，页面里打不开。请下载后打开。',
  'legacy-binary-format': '这个旧格式的文件页面里打不开，请下载后打开。',
  'not-ooxml': '这个文件已经损坏，或者不是它后缀写的那种文件。请下载后打开。',
}
/** Chinese words in a font this computer lacks are drawn in its own Chinese font. No font is fetched from another site. */
const common = { mode: 'worker', cjkFallback: 'sc' } as const

type Pages = Pick<Sheets, 'count' | 'close' | 'words'> & { sizes: (page: number) => Size; bitmap: (page: number, width: number, ratio: number) => Promise<ImageBitmap> }

async function word(bytes: ArrayBuffer): Promise<Pages> {
  const [{ DocxDocument, buildDocxTextLayer }, { math }] = await Promise.all([import('@silurus/ooxml/docx'), import('@silurus/ooxml/math')])
  const file = await DocxDocument.load(bytes, { ...common, math })
  await file.waitUntilLayoutComplete()
  const sizes = (page: number) => { const { widthPt, heightPt } = file.pageSize(page - 1); return { width: widthPt, height: heightPt } }
  return {
    count: file.pageCount, sizes, close: () => file.destroy(),
    bitmap: (page, width, dpr) => file.renderPageToBitmap(page - 1, { width, dpr }),
    async words(page, width, layer, signal) {
      const runs = await file.collectPageRuns(page - 1, { width }), { width: own, height } = sizes(page)
      stopped(signal)
      buildDocxTextLayer(layer, runs, width, width * height / own)
    },
  }
}

async function slides(bytes: ArrayBuffer): Promise<Pages> {
  const [{ PptxPresentation, buildPptxTextLayer }, { math }] = await Promise.all([import('@silurus/ooxml/pptx'), import('@silurus/ooxml/math')])
  const file = await PptxPresentation.load(bytes, { ...common, math })
  await file.waitUntilLayoutComplete()
  // Slides are measured in units of which a point has 12700.
  const size = { width: file.slideWidth / 12700, height: file.slideHeight / 12700 }
  return {
    count: file.slideCount, sizes: () => size, close: () => file.destroy(),
    bitmap: (page, width, dpr) => file.renderSlideToBitmap(page - 1, { width, dpr }),
    async words(page, width, layer, signal) {
      const runs = await file.collectSlideRuns(page - 1, width)
      stopped(signal)
      buildPptxTextLayer(layer, runs, width, width * size.height / size.width)
    },
  }
}

export async function open(url: string, kind: Paged): Promise<Sheets> {
  const response = await fetch(url).catch(() => undefined)
  if (!response?.ok) throw Error('文件读取失败，请检查网络和访问权限。')
  try {
    const { sizes, bitmap, ...pages } = await (kind === 'word' ? word : slides)(await response.arrayBuffer())
    const draw: Sheets['draw'] = async (page, width, ratio, signal) => {
      stopped(signal)
      const picture = await bitmap(page, width, ratio)
      const canvas = document.createElement('canvas')
      canvas.width = picture.width
      canvas.height = picture.height
      canvas.getContext('2d')!.drawImage(picture, 0, 0)
      picture.close()
      stopped(signal)
      return canvas
    }
    return {
      ...pages, first: sizes(1), size: async page => sizes(page), draw,
      take: async page => ({ blob: await pictureOf(await draw(page, 1600, 1, new AbortController().signal)), ending: 'png' }),
    }
  } catch (error) {
    throw Error(reasons[(error as { code?: string }).code ?? ''] ?? '这个文件页面里打不开，请下载后打开。')
  }
}
