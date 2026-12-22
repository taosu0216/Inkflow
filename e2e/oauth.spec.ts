import { expect, test } from '@playwright/test'
import { account } from '../src/account'
import { connectors } from '../src/connections'
import { createRegistry } from '../src/connectors'
import { randomCode } from '../src/http'
import { identify } from '../src/identity'
import type { Services } from '../src/services'
import { memoryDatabase } from '../tests/memory-db'
import { side, sidebar } from './side'

// Only the frontend is loaded from the selected deployment. No account or provider call leaves this test.
test('外部账户授权、团队写入、撤销和取消授权',async({page,context,baseURL})=>{
  const origin=new URL(baseURL!).origin
  const provider={
    origin,id:'records',label:'测试库存',resource:'https://api.example.org/v1/',
    authorizationUrl:'https://accounts.example.org/approve',tokenUrl:'https://accounts.example.org/token',
    revokeUrl:'https://accounts.example.org/revoke',clientId:'local',scopes:['read','write'],
  }
  const db=memoryDatabase(),token=randomCode()
  const unused=async()=>{throw Error('Not part of the simulated service')}
  const services:Services={db,cipher:randomCode(),oauth:JSON.stringify([provider]),rooms:{dispatch:unused},
    registry:createRegistry([]),assets:unused}
  const login=await account(new Request(origin+'/api/session',{method:'POST',body:'{}'}),{db,user:null,disconnect:unused})
  const user=await identify(db,new Request(origin,{headers:{cookie:login.headers.get('set-cookie')!}}))
  let saved=0,revoked=false
  await context.route(origin+'/api/**',async route=>{
    const incoming=route.request()
    const req=new Request(incoming.url(),{method:incoming.method(),body:incoming.postData()??undefined,
      headers:{'Content-Type':'application/json'}})
    const res=new URL(req.url).pathname.startsWith('/api/connections')?
      await connectors(req,services,user,async(url,init)=>{
        if(url===provider.tokenUrl) return Response.json({access_token:token,token_type:'Bearer',expires_in:3600})
        if(url===provider.revokeUrl) {
          revoked=new URLSearchParams(String(init.body)).get('token')===token
          return new Response(null,{status:204})
        }
        if(url===provider.resource+'items'&&init.method==='POST'&&new Headers(init.headers).get('Authorization')==='Bearer '+token) {
          saved=JSON.parse(String(init.body)).quantity
          return Response.json({saved})
        }
        return new Response(null,{status:400})
      }):await account(req,{db,user,disconnect:unused})
    await route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:await res.text()})
  })
  await context.route('https://accounts.example.org/**',async route=>{
    const url=new URL(route.request().url())
    const callback=new URL(url.searchParams.get('redirect_uri')!)
    expect(callback.origin).toBe(origin)
    callback.searchParams.set('state',url.searchParams.get('state')!)
    const link=callback.href
    await route.fulfill({contentType:'text/html; charset=utf-8',body:'<a href="'+link+'&code=approved">同意</a>'+
      '<a href="'+link+'&error=access_denied">取消</a>'})
  })
  const button=(name:string)=>page.getByRole('button',{name,exact:true})
  await page.goto('/new')
  await side(page,'连接器')
  async function consent(allow:boolean) {
    const launched=context.waitForEvent('page')
    await button('授权测试库存').click()
    const popup=await launched
    await popup.getByRole('link',{name:allow?'同意':'取消'}).click()
    await expect(popup.getByRole('heading')).toContainText(allow?'授权成功':'服务未授权')
    await expect(popup).toHaveURL(origin+'/api/connections/oauth/records/callback')
    await popup.close()
    await page.bringToFront()
  }
  await consent(false)
  await expect(button('授权测试库存')).toBeEnabled()
  await consent(true)
  await expect(button('撤销测试库存授权')).toBeVisible()
  await button('添加操作').click()
  await page.getByLabel('操作方式').selectOption('POST')
  await page.getByLabel('凭证类型').selectOption('oauth:records')
  await expect(page.getByLabel('服务地址')).toHaveValue(provider.resource)
  await page.getByLabel('服务地址').fill(provider.resource+'items')
  await page.getByLabel('作品调用的名称').fill('inventory.approve')
  await page.getByText('输入参数和返回字段').click()
  await page.getByLabel('输入参数',{exact:true}).fill('{"quantity":"number"}')
  await page.getByLabel('使用范围').selectOption('team')
  await button('保存操作').click()
  await page.getByText('试用此操作').click()
  await page.getByLabel('试用参数').fill('{"quantity":3}')
  await button('发送请求').click()
  await expect(page.locator('pre')).toContainText('"saved": 3')
  expect(saved).toBe(3)
  await button('撤销测试库存授权').click()
  await expect(page.getByRole('alert')).toContainText('1 项')
  await button('确认撤销').click()
  await expect(button('授权测试库存')).toBeVisible()
  await expect(page.getByText('inventory.approve')).toHaveCount(0)
  expect(revoked).toBe(true)
})

test('窄屏的作品菜单避开底栏，读者可移动入口、关联个人操作和解除授权',async({page,browser})=>{
  const size={width:375,height:812}
  await page.setViewportSize(size)
  await page.request.post('/api/session',{data:{}})
  const created=await page.request.post('/api/rooms',{data:{title:'库存工具',kind:'html',files:{
    'index.html':'<button style="position:fixed;bottom:0;right:0;width:200px;height:72px" onclick="this.textContent=1">确定</button>',
    'inkflow.json':JSON.stringify({connections:['items.list']}),
  }}})
  const {id,revision}=await created.json()
  await page.goto('/room/'+id)
  const menu=page.getByRole('button',{name:'展开 inkFlow 菜单'})
  await expect(menu).toBeVisible()
  // The list stays closed until asked for, so it covers none of the work.
  await expect(sidebar(page)).toHaveCount(0)
  await menu.click()
  await expect(sidebar(page).getByRole('button',{name:'新建作品',exact:true})).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(sidebar(page)).toHaveCount(0)
  const box=await menu.boundingBox()
  expect(box!.y+box!.height).toBeLessThan(size.height-72)
  const bottom=page.frameLocator('iframe[title="作品预览"]').getByRole('button')
  await bottom.click()
  await expect(bottom).toHaveText('1')
  await page.request.post('/api/rooms/'+id+'/publish',{data:{revision}})
  const reader=await browser.newPage({viewport:size})
  const button=(name:string)=>reader.getByRole('button',{name,exact:true})
  const links='/api/p/'+id+'/links'
  try {
    await reader.goto('/p/'+id)
    const entry=button('我的连接')
    await expect(entry).toBeVisible()
    expect((await reader.request.get('/api/session')).status()).toBe(403)
    const initial=(await entry.boundingBox())!
    await reader.mouse.move(initial.x+15,initial.y+15)
    await reader.mouse.down()
    await reader.mouse.move(54,140,{steps:12})
    await reader.mouse.up()
    await expect(reader.getByRole('dialog')).toHaveCount(0)
    expect((await entry.boundingBox())!.x).toBeLessThan(90)
    await entry.click()
    await button('添加个人操作').click()
    await expect(reader.getByLabel('作品调用的名称')).toHaveValue('items.list')
    await reader.getByLabel('服务地址').fill('https://example.org/items')
    await button('保存操作').click()
    await button('使用我的账户').click()
    await expect(reader.getByRole('alert')).toContainText('items.list')
    await button('确认关联').click()
    await expect(button('解除关联')).toBeVisible()
    const mine=(await (await reader.request.get(links)).json()).links
    expect(mine).toMatchObject([{name:'items.list',audience:'personal'}])
    expect((await (await page.request.get(links)).json()).links).toEqual([])
    await reader.reload()
    await entry.click()
    await button('解除关联').click()
    await expect(button('使用我的账户')).toBeVisible()
    expect((await (await reader.request.get(links)).json()).links).toEqual([])
    await reader.request.delete('/api/connections/'+mine[0].connection)
    await reader.keyboard.press('Escape')
    await expect(reader.getByRole('dialog')).toHaveCount(0)
  } finally {
    await reader.close()
    await page.request.post('/api/rooms/'+id+'/unpublish',{data:{revision}})
  }
})

test('服务暂时不可用时保留输入，读取工具和调用均由用户选择是否重试',async({page})=>{
  await page.setViewportSize({width:320,height:720})
  let lists=0,calls=0
  const inputs:string[]=[]
  await page.route('**/api/connections/discover',async route=>{
    if(++lists===1) return route.fulfill({status:503,json:{error:'unavailable'}})
    await route.fulfill({json:{tools:[{name:'adjust',inputSchema:{properties:{quantity:{type:'number'}}}}]}})
  })
  await page.route('**/api/connections/*/invoke',async route=>{
    inputs.push(route.request().postData()!)
    if(++calls===1) return route.fulfill({status:503,json:{error:'unavailable'}})
    await route.fulfill({json:{done:true}})
  })
  const button=(name:string)=>page.getByRole('button',{name,exact:true})
  await page.request.post('/api/session',{data:{}})
  await page.goto('/new')
  await side(page,'连接器')
  await button('添加操作').click()
  await page.getByLabel('操作方式').selectOption('MCP')
  await page.getByLabel('服务地址').fill('https://api.example.org/mcp')
  await button('读取可用工具').click()
  await expect(button('重新读取可用工具')).toBeVisible()
  expect(lists).toBe(1)
  await button('重新读取可用工具').click()
  await expect(page.getByLabel('选择工具')).toHaveValue('adjust')
  await button('保存操作').click()
  await page.getByText('试用此操作').click()
  await page.getByLabel('试用参数').fill('{"quantity":4}')
  await button('发送请求').click()
  await expect(page.getByRole('alert')).toContainText('可能已生效')
  expect(calls).toBe(1)
  await expect(page.getByLabel('试用参数')).toHaveValue('{"quantity":4}')
  await expect(page.getByRole('dialog').evaluate(box=>box.scrollWidth<=box.clientWidth)).resolves.toBe(true)
  await button('重新发送请求').click()
  await expect(page.locator('pre')).toContainText('"done": true')
  expect(inputs).toEqual(['{"input":{"quantity":4}}','{"input":{"quantity":4}}'])
  await button('删除操作').click()
  await button('确认删除所有关联').click()
  await expect(page.getByText(/操作已删除/)).toBeVisible()
})
