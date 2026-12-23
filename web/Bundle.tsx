import { useContext, useEffect, useLayoutEffect, useMemo, useState } from 'react'
import type { Unzipped } from 'fflate'
import { downloadBundle, readArchive, versionOf } from '../sdk/archive'
import { InkflowClient, RequestError } from '../sdk/client'
import { Frame, loadInspector, type PreviewProps } from './Preview'
import { InspectContext } from './edit/link'
import { bundlePage } from './bundle/inline'
import { resolveFile } from './bundle/modules'
import { Outline } from './shell/Wait'

function message(error: unknown) {
  return error instanceof RequestError ? error.message : '作品包加载失败。请检查文件和网络。'
}

type Props=PreviewProps & {localPreview?:boolean}
function Pages({ files,localPreview, ...props }: Props & { files: Unzipped }) {
  const [path, visit] = useState('dist/index.html')
  const content = useMemo(() => {
    try { return { html: bundlePage(files, path) } }
    catch (error) { return { error: message(error) } }
  }, [files, path])
  const inspect = useContext(InspectContext)
  const [inspector, take] = useState<string>()
  useEffect(() => { if (inspect) void loadInspector().then(take) }, [inspect])
  // What is tried on a page of a package belongs to that page.
  useLayoutEffect(() => { if (inspect) inspect.page = path === 'dist/index.html' ? '' : path }, [inspect, path])
  function openPage(value: string) {
    const target = resolveFile(files, value, path)
    if (!target?.endsWith('.html')) throw new RequestError(404, '找不到作品包内的页面。')
    visit(target)
  }
  if (!content.html) return <p role="alert">{content.error}</p>
  if (inspect && inspector === undefined) return <Outline look={props.cover ?? 'html'} open={!!props.publishedId} />
  if (inspect) inspect.code = inspector
  return <Frame {...props} room={localPreview?undefined:props.room} html={content.html} onPage={openPage} />
}

export default function Bundle(props: Props) {
  const { project, room, publishedId } = props
  const [state, update] = useState<{ files?: Unzipped; error?: string }>({})
  const [retry, refresh] = useState(0)
  const metadata = project.files['inkflow.bundle.json']
  useEffect(() => {
    let active = true
    update({})
    async function load() {
      if (!room && !publishedId) throw new RequestError(400, '请使用作品链接打开这个包。')
      const blob = await downloadBundle(new InkflowClient(location.origin), versionOf(project),
        publishedId ? { publishedId } : { room: room! })
      if (active) update({ files: readArchive(blob, true) })
    }
    load().catch(error => { if (active) update({ error: message(error) }) })
    return () => { active = false }
  }, [room, publishedId, metadata, retry])

  if (state.files) return <Pages {...props} files={state.files} />
  if (!state.error) return <Outline look={props.cover ?? 'html'} open={!!publishedId} />
  return <div role="alert" style={{ padding: '12vh 24px', font: '15px system-ui', textAlign: 'center' }}>
    {state.error}
    <p><button onClick={() => refresh(n => n + 1)}>重试</button></p>
  </div>
}
