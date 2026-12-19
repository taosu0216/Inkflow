import { expect,test } from '@playwright/test'
import {createWorkspace} from '../sdk/public'

test('从空目录创建空间后，作者能在浏览器接管自己的作品，登录链接只能用一次',async({page,browser,baseURL})=>{
  const work=await createWorkspace(baseURL!,'插画师')
  const draft=await work.client.create({title:'展览',kind:'html',files:{'index.html':'<h1>秋季展</h1>'}})
  const entry=await work.signInUrl()
  const session=await page.request.post('/api/session/transfer',{data:{},headers:{Authorization:'Bearer '+work.token}})
  expect(session.status()).toBe(403)
  await page.goto(entry)
  await expect(page).toHaveURL(baseURL!+'/')
  await page.getByRole('button',{name:'切换账户'}).click()
  await expect(page.getByRole('button',{name:'展开墨流菜单'})).toBeVisible()
  await page.goto('/room/'+draft.id)
  await expect(page.frameLocator('iframe').getByRole('heading')).toHaveText('秋季展')
  const info=await (await page.request.get('/api/rooms/'+draft.id+'?access=1')).json()
  expect(info.canInvite).toBe(true)
  const guest=await browser.newPage()
  try {
    await guest.goto(entry)
    await guest.getByRole('button',{name:'切换账户'}).click()
    await expect(guest.getByRole('alert')).toContainText('失效')
    expect((await guest.request.get('/api/rooms/'+draft.id)).status()).toBe(403)
  } finally {await guest.close()}
})
