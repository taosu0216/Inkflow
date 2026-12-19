import { describe, expect, it, vi } from 'vitest'
import { createRegistry } from '../src/connectors'
const entry={name:'atlas.place',description:'Place',url:'https://example.org/places/{area}',inputs:{area:['coast','ridge']},fields:['title','region']}
describe('public connection registry',()=>{
  it('accepts a different public service by configuration and only returns declared fields',async()=>{
    const send=vi.fn(async (_url:string, _init:RequestInit)=>Response.json({title:'Town',region:'West',internal:3}))
    const registry=createRegistry([entry],send)
    const result=await registry.invoke('atlas.place',{area:'coast'})
    expect(send.mock.calls[0][0]).toBe('https://example.org/places/coast')
    expect(send.mock.calls[0][1].redirect).toBe('error')
    expect(await result.json()).toEqual({title:'Town',region:'West'})
    expect(registry.describe()[0]).not.toHaveProperty('url')
  })
  it('does not call a provider for arbitrary actions or unlisted input',async()=>{
    const send=vi.fn()
    const registry=createRegistry([entry],send)
    expect((await registry.invoke('unregistered',{})).status).toBe(403)
    expect((await registry.invoke('atlas.place',{area:'city'})).status).toBe(400)
    expect((await registry.invoke('atlas.place',{area:'coast',other:42})).status).toBe(400)
    expect(send).not.toHaveBeenCalled()
  })
  it('reports a generic failure when a required field disappears',async()=>{
    const registry=createRegistry([entry],async()=>Response.json({private:'message'}))
    const result=await registry.invoke('atlas.place',{area:'coast'})
    expect(result.status).toBe(502)
    expect(await result.text()).not.toContain('message')
  })
})
