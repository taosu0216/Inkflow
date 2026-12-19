import { test,expect } from '@playwright/test'
import { InkflowClient } from '../sdk/client'

test('Agent 在空白浏览器打开未发布草稿，临时权限只对选中的作品有效',async({page,browser,baseURL})=>{
  const info=await (await page.request.post('/api/session',{data:{name:'设计者'}})).json()
  const tokens='/api/workspaces/'+info.workspaces[0].id+'/tokens'
  const key=await (await page.request.post(tokens,{data:{name:'预览助手'}})).json()
  const sdk=new InkflowClient(baseURL!,key.token)
  const work=await sdk.compose({kind:'document',title:'开馆',blocks:[{type:'paragraph',text:'开馆前检查设备'}]})
  const other=await sdk.create({title:'其他资料',kind:'html',files:{'index.html':'<b>另一个作品</b>'}})
  await page.goto('/room/'+work.id)
  const owner=page.getByRole('textbox',{name:'文档正文'})
  await expect(owner).toContainText('开馆前检查设备')
  const context=await browser.newContext()
  try{
    const url=await sdk.preparePreview(work,context.request)
    expect(new URL(url).hash).toBe('')
    const peer=await context.newPage()
    await peer.goto(url)
    const body=peer.getByRole('textbox',{name:'文档正文'})
    await expect(body).toContainText('开馆前检查设备')
    const access=await (await context.request.get('/api/rooms/'+work.id+'?access=1')).json()
    expect(access.canInvite).toBe(false)
    expect((await context.request.get('/api/rooms/'+other.id)).status()).toBe(403)
    expect((await context.request.get('/api/rooms')).status()).toBe(403)
    await body.click()
    await peer.keyboard.insertText('检查音响')
    await expect(owner).toContainText('检查音响')
    expect((await page.request.delete(tokens+'/'+key.id)).ok()).toBe(true)
    await expect(peer.getByText(/此邀请已失效/)).toBeVisible()
    expect((await context.request.get('/api/rooms/'+work.id)).status()).toBe(403)
    await expect(owner).toHaveAttribute('contenteditable','true')
    await owner.click()
    await page.keyboard.insertText('已确认')
    await expect(page.getByTitle('已保存',{exact:true})).toBeVisible()
    await expect(owner).toContainText('已确认')
    const {revision}=await (await page.request.get('/api/rooms/'+work.id)).json()
    expect(revision).toBeGreaterThan(1)
    await expect.poll(async()=>{
      const {rooms}=await (await page.request.get('/api/rooms')).json()
      return rooms.find((room:{id:string})=>room.id===work.id)?.revision
    }).toBe(revision)
  } finally {await context.close()}
})
