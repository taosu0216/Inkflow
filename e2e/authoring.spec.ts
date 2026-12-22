import {test,expect} from '@playwright/test'
import {InkflowClient,pack,uploadBundle} from '../sdk/public'
import { manageSpaces, side } from './side'

test('交给助手的说明指向当前作品和项目，切换项目不夹带旧作品或访问凭证',async({page,baseURL})=>{
  await page.setViewportSize({width:360,height:800})
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
      writeText:async(value:string)=>{document.body.dataset.copied=value},
    }})
  })
  const click=(name:string)=>page.getByRole('button',{name,exact:true}).click()
  const {activeProject}=await (await page.request.post('/api/session',{data:{}})).json()
  const {id}=await (await page.request.post('/api/rooms',{data:{title:'采购单',kind:'html',files:{'index.html':'<h1>三月</h1>'}}})).json()
  await page.goto('/room/'+id)
  await manageSpaces(page)
  await expect(page.getByRole('dialog').getByRole('link',{name:/采购单/})).toBeVisible()
  await side(page,'连接 AI 助手')
  await page.getByLabel('Agent 名称').fill('小组助手')
  await click('生成凭证')
  const token=await page.getByLabel(/访问凭证只显示一次/).inputValue()
  const instructions=async()=>{
    await click('复制给 Agent 的说明')
    return (await page.locator('body').getAttribute('data-copied'))!
  }
  const note=await instructions()
  expect(note).toContain(baseURL+'/llms.txt')
  expect(note).toContain('INKFLOW_PROJECT='+activeProject)
  expect(note).toContain(baseURL+'/mcp?room='+id)
  expect(!note.includes(token)).toBe(true)
  expect(note).not.toContain('#edit=')
  await click('撤销')
  await click('确认撤销')
  await expect(page.getByLabel(/访问凭证只显示一次/)).toHaveCount(0)
  await manageSpaces(page)
  await click('新建项目')
  await page.getByLabel('名称',{exact:true}).fill('远行')
  await click('创建')
  await expect(page.getByText('这个项目还没有作品')).toBeVisible()
  const target=await page.getByLabel('当前空间与项目').inputValue()
  await side(page,'连接 AI 助手')
  const next=await instructions()
  expect(next).toContain('INKFLOW_PROJECT='+target)
  expect(next).not.toContain(id)
  expect(next).not.toContain(activeProject)
})

test('作者确认发布前能看见服务端专用集合及外部操作',async({page,baseURL})=>{
  const {workspaces}=await (await page.request.post('/api/session',{data:{}})).json()
  const url='/api/workspaces/'+workspaces[0].id+'/tokens'
  const {token,id}=await (await page.request.post(url,{data:{name:'验收'}})).json()
  try{
    const bundle=pack({
      'dist/index.html':'<h1>调度台</h1>',
      'server.js':'export default {fetch(){return Response.json({ok:true})}}',
      'inkflow.json':JSON.stringify({collections:{orders:'server',ticker:'public'},serverConnections:['delivery.dispatch']}),
    })
    const room=await uploadBundle(new InkflowClient(baseURL!,token),bundle,{title:'调度台'})
    await page.goto('/room/'+room.id)
    const click=(name:string)=>page.getByRole('button',{name,exact:true}).click()
    await click('发布')
    await expect(page.getByText(/orders/)).toBeVisible()
    await expect(page.getByText(/ticker/)).toBeVisible()
    await expect(page.getByText(/仅服务端.*delivery.dispatch/)).toBeVisible()
    await expect(page.getByRole('button',{name:'确认发布'})).toBeEnabled()
  }finally{
    await page.request.delete(url+'/'+id)
  }
})
