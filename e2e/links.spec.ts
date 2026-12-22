import {expect,test} from '@playwright/test'

test('读者可核对署名链接并选择是否打开，网页不能替读者打开新窗口',async({page,context})=>{
  await page.setViewportSize({width:375,height:812})
  await page.request.post('/api/session',{data:{}})
  const url='https://example.org/field-notes?day=1#sources'
  const response=await page.request.post('/api/rooms',{data:{
    title:'地理观察笔记',kind:'html',files:{
      'index.html':'<a href="'+url+'" target="_blank">资料来源</a><script>document.querySelector("a").click()</script>',
    },
  }})
  const {id,revision}=await response.json()
  const path='/api/rooms/'+id
  expect((await page.request.post(path+'/publish',{data:{revision}})).ok()).toBe(true)
  const requests:string[]=[]
  await context.route('https://example.org/**',route=>{
    requests.push(route.request().url())
    return route.fulfill({contentType:'text/html; charset=utf-8',body:'<h1>来源</h1>'})
  })
  try {
    await page.goto('/p/'+id)
    const link=page.frameLocator('iframe').getByRole('link',{name:'资料来源'})
    await expect(link).toBeVisible()
    const dialog=page.getByRole('dialog',{name:'打开外部链接'})
    await expect(dialog).not.toBeVisible()
    // Chrome 可能丢掉发给刚载入的沙箱框架的点击，所以点到出现对话框为止。
    const follow=()=>expect(async()=>{
      await link.click({timeout:2000})
      await expect(dialog).toBeVisible({timeout:2000})
    }).toPass({timeout:20000})
    await follow()
    const open=dialog.getByRole('link',{name:'打开网页'})
    await expect(open).toHaveAttribute('href',url)
    await expect(open).toHaveAttribute('rel',/noopener/)
    await dialog.getByRole('button',{name:'取消'}).click()
    await expect(dialog).not.toBeVisible()
    expect(requests).toEqual([])
    await follow()
    await expect(dialog).toContainText('example.org')
    const [other]=await Promise.all([context.waitForEvent('page'),open.click()])
    await expect(other.getByRole('heading')).toHaveText('来源')
    expect(await other.evaluate(()=>document.referrer)).toBe('')
    await other.close()
    await expect(link).toBeVisible()
    expect(requests).toHaveLength(1)
  } finally {
    await page.request.post(path+'/unpublish',{data:{revision}})
  }
})
