import {build} from 'esbuild'
import {readFileSync, writeFileSync, existsSync} from 'node:fs'
import {createRequire} from 'node:module'

const require=createRequire(import.meta.url)
function put(file,content) {
  if(!existsSync(file)||!readFileSync(file).equals(content)) writeFileSync(file,content)
}
async function bundle(entry,output,format) {
  const result=await build({entryPoints:[entry],bundle:true,minify:true,write:false,format,platform:'browser',target:'es2022',legalComments:'inline'})
  put(output,result.outputFiles[0].contents)
}
const wasm=readFileSync(require.resolve('@jitl/quickjs-wasmfile-release-sync/wasm'))
put('src/engine.generated.wasm',wasm)
await Promise.all([
  bundle('web/preview/runtime.ts','web/preview/runtime.generated.js','iife'),
  bundle('sdk/public.ts','public/sdk.js','esm'),
])
