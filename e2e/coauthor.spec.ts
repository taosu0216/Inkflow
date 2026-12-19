import {test as base,expect,type Page} from '@playwright/test'
import {InkflowClient} from '../sdk/client'

const test=base.extend<{agent:InkflowClient}>({
  agent:async({page,baseURL},use)=>{
    const {workspaces}=await (await page.request.post('/api/session',{data:{}})).json()
    const path='/api/workspaces/'+workspaces[0].id+'/tokens'
    const {id,token}=await (await page.request.post(path,{data:{name:'协作测试'}})).json()
    try { await use(new InkflowClient(baseURL!,token)) }
    finally { await page.request.delete(path+'/'+id) }
  },
})

async function open(page:Page,id:string){
  let joins=0
  page.on('websocket',ws=>{if(new URL(ws.url()).pathname.endsWith('/collab')) joins++})
  await page.goto('/room/'+id)
  await expect(page.getByTitle('已保存',{exact:true})).toBeVisible()
  return ()=>joins
}

test('助手插入一段话，写作中的光标、交互块和未发布的内容都保留',async({agent,page})=>{
  const room=await agent.compose({
    kind:'document',title:'课程备忘',blocks:[
      {type:'heading',text:'上午'}, {type:'paragraph',text:'集合地点'},
      {type:'embed',html:'<label>人数<input value="1"></label>',height:100},
    ],
  })
  const joins=await open(page,room.id)
  const editor=page.getByRole('textbox',{name:'文档正文'})
  const field=page.frameLocator('iframe').getByRole('textbox',{name:'人数'})
  await field.fill('12')
  await editor.getByText('集合地点').click()
  await page.keyboard.press('End')
  const {revision}=await agent.composition(room)
  await agent.patchComposition(room,[{
    op:'splice', index:1, deleteCount:0, blocks:[{type:'paragraph',text:'记得带伞'}],
  }],revision)
  await expect(editor).toContainText('记得带伞')
  await expect(editor).toBeFocused()
  await page.keyboard.insertText('东门')
  await expect(editor).toContainText('集合地点东门')
  await expect(field).toHaveValue('12')
  await expect.poll(async()=>JSON.stringify((await agent.composition(room)).composition)).toContain('集合地点东门')
  expect(joins()).toBe(1)
  await expect(agent.loadPublished(room.id)).rejects.toMatchObject({status:404})
})

test('助手移动便签时画板保持连接，评论者可见变化，修改权仍归编辑者',async({agent,page,browser})=>{
  const room=await agent.compose({kind:'board',title:'展位',shapes:[
    {type:'note',id:'front',x:120,y:180,text:'舞台'},
  ]})
  const path='/api/rooms/'+room.id
  const invitation=await page.request.post(path+'/invite',{data:{access:'comment'}})
  const {key,inviteId}=await invitation.json()
  const viewer=await browser.newPage()
  try{
    const joins=await open(page,room.id)
    await viewer.goto('/room/'+room.id+'#edit='+key)
    await expect(viewer.getByText('舞台',{exact:true})).toBeVisible()
    const move={op:'update' as const,id:'front',changes:{x:280,text:'主舞台'}}
    const rejected=await viewer.request.patch(path+'/composition',{
      headers:{Authorization:'Bearer '+key},data:{changes:[move],revision:room.revision},
    })
    expect(rejected.status()).toBe(403)
    await agent.patchComposition(room,[move],room.revision)
    await expect(page.locator('[data-shape="front"]')).toHaveAttribute('transform',/translate\(280 /)
    await expect(viewer.getByText('主舞台',{exact:true})).toBeVisible()
    await expect(page.getByTitle('已保存',{exact:true})).toBeVisible()
    expect(joins()).toBe(1)
  }finally{
    await viewer.close()
    await page.request.delete(path+'/invite/'+inviteId)
  }
})
