import { useEffect } from 'react'
import type { Room } from '../sdk/client'

type Annotations = { readOnlyHint?: boolean; untrustedContentHint?: boolean; consequentialHint?: boolean }
type Tool = { name: string; description: string; inputSchema: { type: string; properties: Record<string, unknown>; required?: string[] }; annotations?: Annotations }
type Execute = (input: object) => Promise<unknown>
type Registered = Tool & { execute: Execute }
type Manager = { registerTool(tool: object, options: { signal: AbortSignal }): unknown }

/** WebMCP is still a draft. The current text uses window.toolManager; earlier browsers used document.modelContext. */
function register(tool: Registered, signal: AbortSignal) {
  const { toolManager } = window as unknown as { toolManager?: Manager }
  const { modelContext } = document as unknown as { modelContext?: Partial<Manager> }
  const { name, description, inputSchema, annotations, execute } = tool
  try {
    const pending = toolManager
      ? toolManager.registerTool({ name, execute, naturalLanguageProperties: { description, inputSchema, outputSchema: { type: 'object' }, annotations } }, { signal })
      : modelContext?.registerTool?.({ name, description, inputSchema, annotations, execute }, { signal })
    void Promise.resolve(pending).catch(() => {})
  } catch { /* A browser with another draft of the interface keeps working without tools. */ }
}
export const supported = () => 'toolManager' in window || 'registerTool' in ((document as { modelContext?: object }).modelContext ?? {})

// Publishing, restoring and deleting stay with the person looking at the page.
const offered = ['read_room', 'read_composition', 'patch_composition', 'read_file', 'edit_file', 'write_file', 'list_comments', 'add_comment', 'resolve_comment', 'list_history', 'guide']

/** Give an agent inside the browser the same tools as /mcp, limited to the open work and this person's permission. */
export function WorkTools({ room: { id, key }, access }: { room: Room; access: string }) {
  useEffect(() => {
    if (!supported()) return
    const stop = new AbortController()
    const rpc = async (method: string, params: object = {}) => {
      const response = await fetch('/mcp?room=' + id, { method: 'POST', signal: stop.signal,
        headers: { 'Content-Type': 'application/json', ...(key && { Authorization: 'Bearer ' + key }) },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })
      const { result, error } = await response.json() as { result?: any; error?: { message: string } }
      if (error) throw new Error(error.message)
      return result
    }
    void rpc('tools/list').then(({ tools }: { tools: Tool[] }) => {
      for (const tool of tools.filter(item => offered.includes(item.name) && (access === 'edit' || item.annotations?.readOnlyHint || access === 'comment' && item.name.endsWith('_comment')))) {
        register({ ...tool, annotations: { readOnlyHint: tool.annotations?.readOnlyHint ?? false, untrustedContentHint: true }, execute: async input => {
          const result = await rpc('tools/call', { name: tool.name, arguments: input })
          if (result.isError) throw new Error(result.content[0].text)
          return result.structuredContent
        } }, stop.signal)
      }
    }).catch(() => {})
    return () => stop.abort()
  }, [id, key, access])
  return null
}

/** Readers can only read. */
export function ReaderTools({ id }: { id: string }) {
  useEffect(() => {
    if (!supported()) return
    const stop = new AbortController()
    register({ name: 'read_page', description: '以 Markdown 读取当前这件公开作品的文字。', inputSchema: { type: 'object', properties: {} },
      annotations: { readOnlyHint: true, untrustedContentHint: true },
      execute: async () => {
        const response = await fetch('/p/' + id + '.md')
        if (!response.ok) throw new Error('无法读取这件作品。')
        return { text: await response.text() }
      } }, stop.signal)
    return () => stop.abort()
  }, [id])
  return null
}
