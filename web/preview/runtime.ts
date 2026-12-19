// Bundled separately so authored modules only ever execute inside the sandbox.
import React from 'react'
import * as jsx from 'react/jsx-runtime'
import * as client from 'react-dom/client'

type Exports = Record<string, unknown>
type Factory = (module: { exports: Exports }, exports: Exports, require: (path: string) => unknown) => void

function mount(files: Record<string, Factory>) {
  const cache = new Map<string, { exports: Exports }>()
  function load(request: string, from: string): Exports {
    if (!request.startsWith('./') && !request.startsWith('../')) {
      if (request === 'react') return React as unknown as Exports
      if (request === 'react/jsx-runtime') return jsx
      if (request === 'react-dom/client') return client
      throw Error('暂不支持这个依赖包 · ' + request)
    }
    const parts = from.split('/').slice(0, -1)
    for (const part of request.split('/')) {
      if (part === '..') {
        if (!parts.length) throw Error('路径超出项目范围 · ' + request)
        parts.pop()
      } else if (part && part !== '.') parts.push(part)
    }
    const name = parts.join('/')
    if (name === 'styles.css') return {}
    const path = ['', '.tsx', '.ts', '.jsx', '.js', '/index.tsx', '/index.ts', '/index.jsx', '/index.js']
      .map(suffix => name + suffix).find(key => Object.hasOwn(files, key))
    if (!path) throw Error('找不到文件 · ' + request + '（' + from + '）')
    const cached = cache.get(path)
    if (cached) return cached.exports
    const module = { exports: {} }
    cache.set(path, module)
    files[path]!(module, module.exports, next => load(next, path))
    return module.exports
  }
  const App = load('./main.tsx', '').default
  if (!App) throw Error('请在 main.tsx 中用 export default 导出组件')
  const root = client.createRoot(document.getElementById('root')!, {
    onUncaughtError(error) { window.reportError(error) },
  })
  root.render(React.createElement(App as React.ComponentType))
}

Object.assign(window, { mount })
