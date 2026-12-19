import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { afterEach, describe, expect, it } from 'vitest'
import { InkflowClient } from '../sdk/client.ts'
import type { Project } from '../src/domain.ts'

const root = () => mkdtempSync(join(tmpdir(), 'inkflow-sdk-'))
const run = promisify(execFile)
const state = '.inkflow.local.json'
let dir: string
afterEach(() => { if(dir) rmSync(dir, {recursive:true,force:true}) })

async function cli(args:string[], env:Record<string,string>={},expectFailure=false) {
  const result = await run(process.execPath, ['sdk/cli.ts', ...args], {env:{PATH:process.env.PATH,...env}}).catch(error=>error)
  if (expectFailure) {
    expect(result.code).toBeGreaterThan(0)
    expect(result.stdout).toBe('')
    return JSON.parse(result.stderr)
  }
  expect(result.stderr).toBe('')
  return JSON.parse(result.stdout)
}

describe('author CLI', () => {
  it('checks the explicit file list and rejects symlinks or paths outside the source folder', async()=>{
    dir=root()
    const app=join(dir,'app')
    await cli(['init',app,'markdown'])
    const file=join(app,'project.json')
    const config=JSON.parse(readFileSync(file,'utf8'))
    const source=join(app,'src')
    writeFileSync(join(source,'.env'),'private')
    expect((await cli(['check',app])).files).toEqual(['index.md'])
    mkdirSync(join(dir,'elsewhere'))
    symlinkSync(join(dir,'elsewhere'),join(source,'linked'))
    writeFileSync(join(dir,'elsewhere','code.js'),'outside')
    for(const name of ['.env','../project.json','linked/code.js']) {
      writeFileSync(file,JSON.stringify({...config,files:['index.md',name]}))
      expect((await cli(['check',app],{},true)).ok).toBe(false)
    }
  })
  it('round trips exact sources, separates credentials and publishes only the saved revision',async()=>{
    dir=root()
    const a=join(dir,'first'), b=join(dir,'second')
    let draft:Project, published:Project|null=null
    let revision=1
    const requests: Array<[string,string,string|undefined]> = []
    const server=createServer(async(req,res)=>{
      requests.push([req.method!,req.url!,req.headers.authorization])
      let text=''
      for await(const chunk of req) text+=chunk
      const body=text?JSON.parse(text):null
      const reply=(value:unknown)=>res.end(JSON.stringify(value))
      if(req.url==='/api/sdk') return reply({version:1,limits:{},connections:[]})
      if(req.url==='/api/rooms'){draft=body;return reply({id:'demo',key:'private-edit',revision})}
      if(req.url==='/api/p/demo')return reply(published)
      if(req.method==='GET')return reply({revision,draft,published})
      if(revision!==body.revision){res.statusCode=409;return reply({})}
      if(req.method==='PUT'){draft=body.draft; revision++}
      else published=draft
      reply({revision})
    })
    await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve))
    try{
      const addr=server.address() as {port:number}
      const origin='http://127.0.0.1:'+addr.port
      const env={INKFLOW_ORIGIN:origin,INKFLOW_CREATE_KEY:'private-create'}
      await cli(['init',a])
      const configFile=join(a,'project.json')
      const config=JSON.parse(readFileSync(configFile,'utf8'))
      config.files.push('assets/app.css')
      writeFileSync(configFile,JSON.stringify(config))
      mkdirSync(join(a,'src/assets'))
      writeFileSync(join(a,'src/assets/app.css'),'\uFEFF/* 样式 */\r\n')
      writeFileSync(join(a,'src/ignore.js'),'unlisted')
      expect((await cli(['discover'],env)).version).toBe(1)
      const created = await cli(['push',a],env)
      expect(JSON.stringify(created)).not.toContain('private-')
      expect(statSync(join(a,state)).mode & 0o077).toBe(0)
      expect(readFileSync(join(a,state),'utf8')).not.toContain('private-create')
      expect(Object.keys(draft!.files)).toEqual(config.files)
      expect(published).toBeNull()
      const {inviteUrl}=await cli(['invite',a])
      expect(inviteUrl).toBe(origin+'/room/demo#edit=private-edit')
      await cli(['pull',b],{...env,INKFLOW_INVITE_URL:inviteUrl})
      expect(readFileSync(join(b,'src/assets/app.css'),'utf8')).toBe('\uFEFF/* 样式 */\r\n')
      await cli(['pull',b,a],env,true)
      writeFileSync(join(a,'src/index.html'),'<p>saved</p>')
      await cli(['publish',a],env,true)
      expect(published).toBeNull()
      await cli(['push',a],env)
      const stale=await cli(['push',b],env,true)
      expect(stale.status).toBe(409)
      expect(JSON.stringify(stale)).not.toContain('private-')
      expect(published).toBeNull()
      await cli(['publish',a],env)
      expect((await new InkflowClient(origin).loadPublished('demo')).files['index.html']).toBe('<p>saved</p>')
      expect(requests.filter(r=>r[2]==='Bearer private-create')).toEqual([['POST','/api/rooms','Bearer private-create']])
      expect(requests.filter(r=>r[1].startsWith('/api/rooms/')).every(r=>r[2]==='Bearer private-edit')).toBe(true)
      await cli(['push',a],{INKFLOW_ORIGIN:'https://example.invalid'},true)
      await cli(['pull',join(dir,'third')],{...env, INKFLOW_INVITE_URL:'https://example.invalid/room/demo#edit=private-edit'},true)
    }finally{server.close()}
  },20000)
})

it.skipIf(!process.env.ROOM_TEST_URL)('author CLI against the selected test Worker',async()=>{
  dir=root()
  const env={INKFLOW_ORIGIN:process.env.ROOM_TEST_URL!, INKFLOW_CREATE_KEY:process.env.ROOM_CREATE_KEY??''}
  const first=join(dir,'first'), second=join(dir,'second')
  expect((await cli(['discover'],env)).version).toBe(1)
  await cli(['init',first,'react'])
  expect((await cli(['push',first],env)).revision).toBe(1)
  await cli(['pull',second,first],env)
  expect(readFileSync(join(second,'src/main.tsx'),'utf8')).toBe(readFileSync(join(first,'src/main.tsx'),'utf8'))
  expect((await cli(['push',second],env)).revision).toBe(2)
  expect((await cli(['push',first],env,true)).status).toBe(409)
},20000)
