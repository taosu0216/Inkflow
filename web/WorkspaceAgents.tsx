import { useState } from 'react'

/** Copy without leaving the panel. Browsers that refuse show the text for manual selection. */
function Copyable({ label, text, name }: { label: string; text: string; name: string }) {
  const [status, report] = useState<'copied' | 'manual'>()
  return <>
    <button className="ink-accent" onClick={async () => {
      try { await navigator.clipboard.writeText(text); report('copied') } catch { report('manual') }
    }}>{status === 'copied' ? '已复制' : label}</button>
    {status === 'manual' && <textarea aria-label={name} value={text} readOnly onFocus={e => e.target.select()} />}
  </>
}

type Setup = { name: string; text: (url: string) => string; after: string }
const setups: Setup[] = [
  { name: 'Claude Code', text: url => 'claude mcp add --transport http inkflow "' + url + '"', after: '在终端执行。然后打开 Claude Code，输入 /mcp，选择 inkflow 登录。' },
  { name: 'Codex', text: url => 'codex mcp add inkflow --url "' + url + '" && codex mcp login inkflow', after: '在终端执行，浏览器会打开批准页面。' },
  { name: 'Cursor', text: url => JSON.stringify({ mcpServers: { inkflow: { url } } }, null, 2), after: '加进 ~/.cursor/mcp.json，再到 Cursor 的 MCP 设置里登录。' },
  { name: '其他', text: url => url, after: '在助手的连接器或 MCP 设置里新建连接，类型选 Streamable HTTP。需要填凭证时，用下面生成的访问凭证。' },
]

export default function AgentSetup({ project, roomId }: { project: string; roomId?: string }) {
  const [chosen, choose] = useState(setups[0])
  const { origin } = location
  const mcp = origin + '/mcp'
  const note = [
    '请阅读 ' + origin + '/llms.txt，用 inkFlow 完成我接下来说的任务。',
    'INKFLOW_ORIGIN=' + origin,
    'INKFLOW_PROJECT=' + project,
    ...(roomId ? ['请修改这件作品 ' + origin + '/room/' + roomId + ' 。先读取最新草稿和未解决的评论，保留其他人的改动。', '只连接这件作品时，MCP 地址是 ' + mcp + '?room=' + roomId]
      : ['新作品放进上面的项目。', 'MCP 地址是 ' + mcp]),
    '需要登录时，把网址和短码发给我，我在浏览器里批准。不要让我在对话里发送凭证。',
    '做好后把草稿网址发给我。只有我明确要求时才公开。',
  ].join('\n')
  return <>
    <div className="ink-copy">
      <p>把说明发给任何能执行命令的助手。它会自己下载工具，再请你在浏览器里批准登录。{roomId && '说明里已写明当前作品。'}</p>
      <Copyable key={note} label="复制给 Agent 的说明" text={note} name="给 Agent 的说明" />
    </div>
    <details>
      <summary>用 MCP 连接助手</summary>
      <p>MCP 让助手直接读写作品。连接一次，以后的对话都能用。</p>
      <div className="ink-stack">
        <select aria-label="选择助手" value={chosen.name} onChange={e => choose(setups.find(item => item.name === e.target.value)!)}>
          {setups.map(item => <option key={item.name}>{item.name}</option>)}
        </select>
        <div className="ink-copy">
          <pre>{chosen.text(mcp)}</pre>
          <p>{chosen.after}</p>
          <Copyable key={chosen.name} label="复制" text={chosen.text(mcp)} name="连接设置" />
        </div>
      </div>
    </details>
    <p><a href="/docs/agents" target="_blank" rel="noreferrer">命令行、技能和其他连接方式</a></p>
  </>
}
