import {test,expect} from '@playwright/test'
import { side } from './side'

test('连续写作折叠显示，展开后能标记任意一次保存，重开保留名称',async({page})=>{
  const btn=(name:string)=>page.getByRole('button',{name,exact:true})
  await page.request.post('/api/session',{data:{}})
  const response=await page.request.post('/api/compose',{data:{
    title:'换书会',kind:'document',blocks:[{type:'paragraph',text:'书架'}],
  }})
  const {id}=await response.json()
  const path='/api/rooms/'+id
  await page.goto('/room/'+id)
  await expect(page.getByTitle('已保存',{exact:true})).toBeVisible()
  const text=page.getByRole('textbox',{name:'文档正文'})
  await text.click()
  await page.keyboard.type('BOOKS')
  await expect(text).toContainText('BOOKS')
  await expect(page.getByTitle('已保存',{exact:true})).toBeVisible()
  await side(page,'版本')
  const previous=page.locator('.if-version').filter({has:page.getByText('版本 3',{exact:true})})
  const expand=page.getByRole('button',{name:/展开.*次保存/}).first()
  await expect(expand).toBeVisible()
  await expect(previous).not.toBeVisible()
  await expand.click()
  await previous.getByRole('button',{name:'命名版本'}).click()
  await page.getByLabel('版本名称').fill('确认换书规则')
  await btn('保存名称').click()
  await expect(previous.getByText('确认换书规则')).toBeVisible()
  const history=await (await page.request.get(path+'/history')).json()
  const latest=history[0].revision
  expect(history.find((row:{revision:number})=>row.revision===3).label).toBe('确认换书规则')
  expect((await page.request.patch(path+'/history/3',{data:{label:'另一个名称',expected:''}})).status()).toBe(409)
  await page.reload()
  await side(page,'版本')
  await expect(previous.getByText('确认换书规则')).toBeVisible()
  await previous.getByRole('button',{name:'预览'}).click()
  await expect(page.getByRole('dialog',{name:'历史版本预览'}).getByRole('document')).toContainText('BO')
  await btn('退出预览').click()
  expect((await (await page.request.get(path)).json()).revision).toBe(latest)
  await expect(text).toContainText('BOOKS')
})
