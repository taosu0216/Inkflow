import { describe, expect, it, vi } from 'vitest'
import { createGateway } from '../src/gateway'
import { createRegistry } from '../src/connectors'

function setup(creationKey?:string) {
  const dispatch = vi.fn(async (_id:string,_op:string, _req: Request) => Response.json({ok:true}))
  const assets = vi.fn(async (_request:Request)=>new Response('<html></html>'))
  const app = createGateway(()=>({creationKey, rooms:{dispatch}, assets,registry:createRegistry([])}))
  const send = (url:string, key = '')=>app.request(url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},body:'{}'})
  return {app,dispatch,assets,send}
}
describe('Inkflow host', () => {
  it('keeps room creation closed on the public network and enforces the configured key', async () => {
    const url='https://example.org/api/rooms'
    expect((await setup().send(url)).status).toBe(403)
    const {dispatch,send}=setup('private')
    expect((await send(url,'bad')).status).toBe(403)
    expect(dispatch).not.toHaveBeenCalled()
    expect((await send(url,'private')).ok).toBe(true)
    expect(dispatch.mock.calls[0][2].headers.has('Authorization')).toBe(false)
  })
  it('serves each shell with the same iframe and referrer restrictions',async()=>{
    const {app}=setup()
    for(const path of ['/','/room/1','/p/1']){
      const res=await app.request(path)
      expect(res.headers.get('Content-Security-Policy')).toContain('frame-src data:')
      expect(res.headers.get('Referrer-Policy')).toBe('no-referrer')
    }
    expect((await app.request('/api/unknown')).status).toBe(404)
  })
  it('rejects cross-origin writes, invalid identifiers, and oversized requests before reaching storage',async()=>{
    const {app,dispatch}=setup('key')
    const init={method:'POST',body:'{}',headers:{Origin:'https://unexpected.invalid',Authorization:'Bearer key','Content-Type':'application/json'}}
    expect((await app.request('https://example.org/api/rooms',init)).status).toBe(403)
    expect((await app.request('/api/rooms/no')).status).toBe(404)
    expect((await app.request('/api/rooms',{method:'POST',headers:{'Content-Type':'application/json'},body:'x'.repeat(130*1024)})).status).toBe(413)
    expect(dispatch).not.toHaveBeenCalled()
  })
})
