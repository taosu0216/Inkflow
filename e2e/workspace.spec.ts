import { test,expect,type Page } from '@playwright/test'
import { InkflowClient } from '../sdk/client'
import { manageSpaces, members, side } from './side'

const button=(page:Page,name:string)=>page.getByRole('button',{name,exact:true})
const selection=(page:Page)=>page.getByLabel('当前空间与项目')
/** Only someone with an account has a space in the list. A first visit does not make one. */
const signIn=(page:Page)=>page.request.post('/api/session',{data:{}})
async function space(page:Page){
  await manageSpaces(page)
  await ready(page)
}
// The list on the left also links recent works, so links are looked for in the panel.
const panel=(page:Page)=>page.getByRole('dialog')
async function ready(page:Page){
  await expect(selection(page)).toBeVisible()
  await expect(selection(page)).toBeEnabled()
}
async function add(page:Page,kind:'项目'|'空间',name:string){
  await button(page,'新建'+kind).click()
  await page.getByLabel('名称',{exact:true}).fill(name)
  await button(page,'创建').click()
  await expect(selection(page).locator('option:checked')).toContainText(name)
}
async function createRoom(page:Page,title:string) {
  const result=await page.request.post('/api/rooms',{data:{title,kind:'html',files:{'index.html':'<h1>'+title+'</h1>'}}})
  expect(result.ok()).toBeTruthy()
  return (await result.json()).id as string
}

test('切换空间、新建项目，复制作品后原稿和副本互相独立',async({page})=>{
  await signIn(page)
  await page.goto('/new')
  await space(page)
  const original=await selection(page).inputValue()
  const id=await createRoom(page,'独立项目')
  await page.goto('/room/'+id)
  await expect(page.frameLocator('iframe').getByRole('heading')).toHaveText('独立项目')
  await space(page)
  await expect(panel(page).getByRole('link',{name:/独立项目/})).toBeVisible()
  await add(page,'空间','展览')
  await add(page,'项目','装置')
  await expect(page.getByText('这个项目还没有作品')).toBeVisible()
  await button(page,'复制当前作品到此项目').click()
  await page.waitForURL(url=>url.pathname.startsWith('/room/')&&url.pathname!=='/room/'+id)
  const copyId=new URL(page.url()).pathname.split('/').at(-1)
  await expect(page.frameLocator('iframe').getByRole('heading')).toHaveText('独立项目')
  await space(page)
  await expect(panel(page).getByRole('link',{name:/独立项目 · 副本/})).toBeVisible()
  const data=await (await page.request.get('/api/rooms/'+copyId)).json()
  data.draft.files['index.html']='<h1>更改副本</h1>'
  expect((await page.request.put('/api/rooms/'+copyId,{data})).ok()).toBe(true)
  await selection(page).selectOption(original)
  await expect(panel(page).getByRole('link',{name:/独立项目/})).toHaveCount(1)
  await expect(panel(page).getByRole('link',{name:/独立项目/})).toHaveAttribute('href','/room/'+id)
  await panel(page).getByRole('link',{name:/独立项目/}).click()
  await expect(page).toHaveURL(new RegExp('/room/'+id+'$'))
  await expect(page.frameLocator('iframe').getByRole('heading')).toHaveText('独立项目')
})

test('改变团队邀请的权限后需重新生成链接，已发出的邀请保留原权限',async({page,browser})=>{
  await signIn(page)
  await page.goto('/new')
  await side(page,members)
  const role=page.getByLabel('邀请权限')
  await role.selectOption('edit')
  await button(page,'生成团队邀请').click()
  const link=page.getByLabel(/团队邀请链接/)
  await expect(link).toBeVisible()
  const first=await link.inputValue()
  await role.selectOption('read')
  await expect(link).toHaveCount(0)
  await expect(page.getByText(/原邀请.*有效/)).toBeVisible()
  await button(page,'生成团队邀请').click()
  await expect(link).toHaveAccessibleName(/团队邀请链接.*只读/)
  const second=await link.inputValue()
  expect(first!==second).toBe(true)
  for (const [url,access] of [[first,'可编辑'],[second,'只读']]) {
    const guest=await browser.newPage()
    try {
      await guest.goto(url)
      await button(guest,'接受邀请').click()
      await ready(guest)
      await expect(panel(guest).getByText(access,{exact:true})).toBeVisible()
    } finally {await guest.close()}
  }
})

test('另一个窗口切换空间后，新建与导入仍保存到作者选定的项目',async({page,context})=>{
  const personal=(await (await page.request.post('/api/session',{data:{}})).json()).activeProject
  const peer=await context.newPage()
  await page.goto('/new')
  await button(page,'新建作品').click()
  await button(page,'网页').click()
  await page.getByLabel('作品名称').fill('个人草稿')
  const dest=page.getByLabel('保存到项目')
  await expect(dest).toHaveValue(personal)
  await peer.goto('/new')
  await space(peer)
  await add(peer,'空间','夏季协作')
  const team=await selection(peer).inputValue()
  await expect(dest).toHaveValue(personal)
  await button(page,'创建并打开').click()
  await expect(page.frameLocator('iframe').getByRole('heading',{name:'我的网页'})).toBeVisible()
  const titles=async(id:string)=>{
    const list=await (await page.request.get('/api/rooms?project='+id)).json()
    return list.rooms.map((r:{title:string})=>r.title)
  }
  expect(await titles(personal)).toEqual(['个人草稿'])
  expect(await titles(team)).toEqual([])
  await space(page)
  await expect(selection(page)).toHaveValue(personal)
  await expect(panel(page).getByRole('link',{name:/个人草稿/})).toBeVisible()
  await page.goto('/new')
  await button(page,'新建作品').click()
  await page.getByLabel('导入 inkFlow 草稿').setInputFiles({
    name:'show.json', mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({title:'导入展板',kind:'markdown',files:{'index.md':'# 夏季展板'}})),
  })
  await dest.selectOption(team)
  await selection(peer).selectOption(personal)
  await expect(panel(peer).getByRole('link',{name:/个人草稿/})).toBeVisible()
  await button(page,'创建并打开').click()
  await expect(page.frameLocator('iframe').getByRole('heading',{name:'夏季展板'})).toBeVisible()
  expect(await titles(personal)).toEqual(['个人草稿'])
  expect(await titles(team)).toEqual(['导入展板'])
  await space(page)
  await expect(selection(page)).toHaveValue(team)
})

test('成员接受一次性邀请，权限变更和移除会作用于已打开的作品',async({page,browser})=>{
  const context=await browser.newContext()
  const guest=await context.newPage()
  try{
    await page.request.post('/api/session',{data:{name:'管理者'}})
    const room=await createRoom(page,'团队任务')
    await page.goto('/new')
    await side(page,members)
    await page.getByLabel('邀请权限').selectOption('read')
    await button(page,'生成团队邀请').click()
    const link=await page.getByLabel(/团队邀请链接/).inputValue()
    await guest.request.post('/api/session',{data:{name:'伙伴'}})
    await guest.goto(link)
    await button(guest,'接受邀请').click()
    await ready(guest)
    await panel(guest).getByRole('link',{name:/团队任务/}).click()
    // The open work says what the guest may do, and lists who can open it.
    await button(guest,'仅查看').click()
    const own=guest.getByRole('list',{name:'能打开这件作品的人'}).getByRole('listitem').filter({hasText:'伙伴'})
    await expect(own).toContainText('仅查看')
    await expect(own).toContainText('你')
    await manageSpaces(page)
    await side(page,members)
    await page.getByLabel('伙伴的权限').selectOption('edit')
    const url='/api/rooms/'+room+'?access=1'
    await expect.poll(async()=> (await(await guest.request.get(url)).json()).access).toBe('edit')
    await expect(guest.locator('.if-top [role=status]')).toHaveText('已保存')
    await expect(own).toContainText('可编辑')
    await button(page,'移除').click()
    await button(page,'确认移除').click()
    await expect.poll(async()=> (await guest.request.get(url)).status()).toBe(403)
    await expect(guest.getByText(/无效|失效|撤销|权限|无法访问/).first()).toBeVisible()
    await guest.goto(link)
    await button(guest,'接受邀请').click()
    await expect(guest.getByRole('alert')).toContainText('失效')
  } finally {await context.close()}
})

test('Agent 凭证能在指定空间创作、发布、接手评论，撤销后失效',async({page,baseURL,browser})=>{
  await signIn(page)
  await page.goto('/new')
  await space(page)
  const first=await selection(page).inputValue()
  await add(page,'空间','共同创作')
  await side(page,'连接 AI 助手')
  await page.getByLabel('Agent 名称').fill('作图助手')
  await button(page,'生成凭证').click()
  const input=page.getByLabel(/访问凭证只显示一次/)
  await expect(input).toHaveAttribute('type','password')
  const api=new InkflowClient(baseURL!,await input.inputValue())
  const project={kind:'html' as const,title:'速写',files:{'index.html':'<h1>远端作品</h1>'}}
  await expect(api.create(project,undefined,first)).rejects.toMatchObject({status:403})
  const room=await api.create(project)
  expect(room.key).toBe('')
  expect((await api.rooms()).rooms.length).toBe(1)
  const comment=await api.comment(room,'@画师 试试蓝色',{author:'作图助手'})
  expect(comment.mentions).toEqual(['画师'])
  await api.resolve(room,comment.id)
  expect((await api.comments(room))[0].resolved).toBe(true)
  await api.publish(room,room.revision)
  const reader=await browser.newPage()
  try{
    await reader.goto(api.publicUrl(room.id))
    await expect(reader.frameLocator('iframe').getByRole('heading')).toHaveText('远端作品')
  } finally {await reader.close()}
  await button(page,'撤销').click()
  await button(page,'确认撤销').click()
  await expect(input).toHaveCount(0)
  await expect(api.read(room)).rejects.toMatchObject({status:403})
  await expect(api.rooms()).rejects.toMatchObject({status:403})
  expect((await page.request.post('/api/rooms/'+room.id+'/unpublish',{data:{revision:room.revision}})).ok()).toBeTruthy()
})

test('从手机视口创建个人登录链接，只能在第二台设备使用一次',async({page,browser})=>{
  await page.setViewportSize({width:375,height:720})
  await signIn(page)
  await page.goto('/new')
  await space(page)
  const original=await selection(page).inputValue()
  await side(page,members)
  await page.getByText('在另一台设备登录').click()
  await button(page,'生成登录链接').click()
  const url=await page.getByLabel(/个人登录链接/).inputValue()
  const peer=await browser.newPage()
  try{
    await peer.goto(url)
    await button(peer,'切换账户').click()
    await ready(peer)
    expect(await selection(peer).inputValue()).toBe(original)
    await peer.goto(url)
    await button(peer,'切换账户').click()
    await expect(peer.getByRole('alert')).toContainText('失效')
  }finally{await peer.close()}
})
