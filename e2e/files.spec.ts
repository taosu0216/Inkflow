import {readFile} from 'node:fs/promises'
import {expect,test} from '@playwright/test'

test('读者自己确认导出，取消不下载，保留中文和二进制内容',async({page})=>{
  await page.setViewportSize({width:390,height:844})
  const html=`<label>我的备注<input value="海风"></label>
    <button onclick="exportFile('我的路线.csv', '行程,备注\\n海岸,' + document.querySelector('input').value)">导出表格</button>
    <button onclick="exportFile('海边.png', new Uint8Array([137,80,78,71,13,10,26,10]))">保存图片</button>
    <button onclick="exportFile('日志.txt',new Blob(['123']).slice())">保存文本</button>
    <button onclick="exportFile('../行程.csv','越界')">错误文件名</button>
    <button onclick="exportFile('照片.jpg',new Uint8Array(4194305))">过大</button><output></output>
    <script>async function exportFile(name,value){
      const result=document.querySelector('output')
      try{await inkflow.download(name,value); result.value='已请求'}
      catch(error){result.value=error.code}
    }
    exportFile('不该自动下载.txt','未点击')
    </script>`
  const files={'index.html':html}
  await page.request.post('/api/session',{data:{}})
  const res=await page.request.post('/api/rooms',{data:{kind:'html',title:'行程',files}})
  const {id,revision}=await res.json()
  const url='/api/rooms/'+id
  expect((await page.request.post(url+'/publish',{data:{revision}})).ok()).toBe(true)
  const started:string[]=[]
  page.on('download',d=>started.push(d.suggestedFilename()))
  try{
    await page.goto('/p/'+id)
    const app=page.frameLocator('iframe')
    const click=(name:string)=>app.getByRole('button',{name,exact:true}).click()
    const dialog=page.getByRole('dialog',{name:'下载作品生成的文件'})
    await expect(app.locator('output')).toHaveText('forbidden')
    await expect(dialog).toHaveCount(0)
    await click('错误文件名')
    await expect(app.locator('output')).toHaveText('invalid_command')
    await click('过大')
    await expect(app.locator('output')).toHaveText('limit_exceeded')
    await click('导出表格')
    await expect(dialog).toContainText('我的路线.csv')
    await dialog.getByRole('button',{name:'取消'}).click()
    await expect(dialog).toHaveCount(0)
    expect(started).toHaveLength(0)
    await app.getByLabel('我的备注').fill('想坐电车')
    const download=async(button:string,filename:string)=>{
      const trigger=app.getByRole('button',{name:button,exact:true})
      // Chrome can complete a download before the embedded page receives pointer
      // events again. Verify the pointer reached the button before a single click.
      await expect.poll(async()=>{
        await trigger.hover()
        return trigger.evaluate(el=>el.matches(':hover'))
      }).toBe(true)
      await trigger.click()
      await expect(dialog).toContainText(filename)
      const [result]=await Promise.all([page.waitForEvent('download'),dialog.getByRole('button',{name:'确认下载'}).click()])
      await expect(dialog).toHaveCount(0)
      expect(result.suggestedFilename()).toBe(filename)
      return readFile(await result.path())
    }
    expect((await download('导出表格','我的路线.csv')).toString()).toEqual('行程,备注\n海岸,想坐电车')
    expect([...await download('保存图片','海边.png')]).toEqual([137,80,78,71,13,10,26,10])
    expect((await download('保存文本','日志.txt')).toString()).toEqual('123')
    expect(started).toHaveLength(3)
  }finally{
    await page.request.post(url+'/unpublish',{data:{revision}})
  }
})
