import { test,expect,type Page } from '@playwright/test'
const canvas=(page:Page)=>page.frameLocator('iframe[title="作品预览"]')
async function create(page:Page,project:object) {
  await page.request.post('/api/session',{data:{}})
  const response=await page.request.post('/api/rooms',{data:project})
  expect(response.ok()).toBeTruthy()
  return (await response.json()).id as string
}
test('Markdown 的两个交互块共用作品数据，多个读者能同步变化和重连',async({page,browser})=>{
  const id=await create(page,{title:'共读笔记',kind:'markdown',files:{
    'index.md':['# 读书会','','```inkflow','count.html','```','','```inkflow','join.html','```'].join('\n'),
    'count.html':'<p id="count"></p><script>async function refresh(){document.getElementById("count").textContent=(await inkflow.data.list("members")).length+" 人参加"} inkflow.data.subscribe("members",refresh);refresh()</script>',
    'join.html':'<button onclick="inkflow.data.put(\'members\',\'me\',true)">加入</button><button onclick="inkflow.data.remove(\'members\',\'me\')">退出</button>',
    'inkflow.json':JSON.stringify({collections:{members:'public'}}),
  }})
  const room='/api/rooms/'+id
  await page.goto('/room/'+id)
  await canvas(page).getByText('加入').click()
  await expect(canvas(page).getByText('1 人参加')).toBeVisible()
  expect((await page.request.post(room+'/publish',{data:{revision:1}})).ok()).toBe(true)
  const guest=await browser.newPage()
  try{
    await page.goto('/p/'+id)
    await guest.goto('/p/'+id)
    await expect(canvas(guest).getByText('0 人参加')).toBeVisible()
    await canvas(guest).getByText('加入').click()
    await expect(canvas(page).getByText('1 人参加')).toBeVisible()
    await canvas(page).getByText('加入').click()
    await expect(canvas(guest).getByText('2 人参加')).toBeVisible()
    await guest.reload()
    await canvas(guest).getByText('退出').click()
    await expect(canvas(page).getByText('1 人参加')).toBeVisible()
  } finally{
    await guest.close()
    await page.request.post(room+'/unpublish',{data:{revision:1}})
  }
})
test('多文件 React 能导入本地组件，保存私有设置，读者看不到编辑授权',async({page,browser})=>{
  const id=await create(page,{title:'阅读偏好',kind:'react',files:{
    'main.tsx':"import Panel from './parts/Panel'; export default function App(){return <Panel/>}",
    'parts/Panel.tsx':"import {useState,useEffect} from 'react'; export default function Panel(){const [theme,set]=useState('…');useEffect(()=>{window.inkflow.data.list('prefs').then(rows=>set(rows[0]?.value||'浅色'))},[]);return <button onClick={async()=>{await window.inkflow.data.put('prefs','theme','深色');set('深色')}}>{theme}</button>}",
    'styles.css':'button{font-size:26px}',
    'inkflow.json':JSON.stringify({collections:{prefs:'private'}}),
  }})
  await page.request.post('/api/rooms/'+id+'/publish',{data:{revision:1}})
  const guest=await browser.newPage()
  try{
    await page.goto('/p/'+id)
    const button=canvas(page).getByRole('button')
    await expect(button).toHaveText('浅色')
    await button.click()
    await expect(button).toHaveText('深色')
    await page.reload()
    await expect(button).toHaveText('深色')
    await guest.goto('/p/'+id)
    await expect(canvas(guest).getByRole('button')).toHaveText('浅色')
    await expect(guest.getByRole('dialog')).toHaveCount(0)
    await expect(guest.locator('iframe')).toHaveAttribute('sandbox','allow-scripts allow-forms')
  }finally{
    await guest.close()
    await page.request.post('/api/rooms/'+id+'/unpublish',{data:{revision:1}})
  }
})
