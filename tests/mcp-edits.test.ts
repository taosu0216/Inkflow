import {describe,expect,it} from 'vitest'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import {createWorkspace,describeNative} from '../sdk/public'
import {nativeData} from '../src/native'

const origin=process.env.ROOM_TEST_URL

describe.skipIf(!origin)('文档和白板局部修改',()=>{
  it('两个助手抢同一版，只有一份进入草稿。冲突和无效指令不改变正文、附件、协作代号或公开页',async()=>{
    const {client}=await createWorkspace(origin!,'合稿')
    const room=await client.compose({
      title:'小组纪要',kind:'document',blocks:[{type:'paragraph',text:'上午'}],
      files:{'cafe.txt':'窗边'},manifest:{collections:{prefs:'private'}},
    })
    const original=(await client.read(room)).draft
    await client.publish(room,room.revision)
    let latest=room.revision
    try{
      const edits=await Promise.allSettled(['方案甲','方案乙'].map(text=>client.patchComposition(room,[
        {op:'splice',index:1,deleteCount:0,blocks:[{type:'task',text}]},
      ],room.revision)))
      expect(edits.filter(r=>r.status==='fulfilled')).toHaveLength(1)
      expect(edits.find(r=>r.status==='rejected')?.reason).toMatchObject({status:409})
      const after=await client.read(room)
      latest=after.revision
      expect(latest).toBe(room.revision+1)
      expect(nativeData(after.draft).epoch).toBe(nativeData(original).epoch)
      expect(describeNative(after.draft)).toMatchObject({
        blocks:[{text:'上午'},{text:expect.stringMatching(/^方案[甲乙]$/)}],
        files:{'cafe.txt':'窗边'},manifest:{collections:{prefs:'private'}},
      })
      await expect(client.patchComposition(room,[
        {op:'splice',index:1,deleteCount:1,blocks:[]},
        {op:'splice',index:5,deleteCount:0,blocks:[{type:'paragraph',text:'不存在的位置'}]},
      ],latest)).rejects.toMatchObject({status:400})
      expect(await client.read(room)).toEqual(after)
      expect(await client.loadPublished(room.id)).toEqual(original)
    }finally{
      await client.unpublish(room,(await client.read(room)).revision)
    }
  },60000)

  it('助手通过真实 MCP 客户端读取白板、改便签并添加连线，拒绝过期修改和悬空连线',async()=>{
    const {client,token}=await createWorkspace(origin!,'调度助手')
    const room=await client.compose({kind:'board',title:'交接',shapes:[
      {id:'a',type:'note',text:'待送',x:0,y:0},
    ]})
    const mcp=new Client({name:'editor',version:'1.0'})
    const transport=new StreamableHTTPClientTransport(new URL('/mcp?room='+room.id,origin),{
      requestInit:{headers:{Authorization:'Bearer '+token}},
    })
    try{
      await mcp.connect(transport)
      const tools=(await mcp.listTools()).tools.map(tool=>tool.name)
      expect(tools).toEqual(expect.arrayContaining(['read_composition','patch_composition']))
      const before=await mcp.callTool({name:'read_composition',arguments:{}})
      expect(JSON.stringify(before.content)).toContain('待送')
      const request={name:'patch_composition',arguments:{revision:room.revision,changes:[
        {op:'update',id:'a',changes:{x:28,text:'送出'}},
        {op:'add',shape:{id:'b',type:'rect',text:'签收',x:300,y:0}},
        {op:'add',shape:{id:'route',type:'arrow',from:'a',to:'b'}},
      ]}}
      const applied=await mcp.callTool(request)
      expect(applied.isError).not.toBe(true)
      expect((await mcp.callTool(request)).isError).toBe(true)
      const {composition,revision}=await client.composition(room)
      expect(composition).toMatchObject({shapes:[
        {id:'a',x:28,text:'送出'},{id:'b',text:'签收'},{id:'route',from:'a',to:'b'},
      ]})
      await expect(client.patchComposition(room,[{op:'remove',id:'b'}],revision)).rejects.toMatchObject({status:400})
      await client.patchComposition(room,[{op:'remove',id:'b'},{op:'remove',id:'route'}],revision)
      expect((await client.composition(room)).composition).toMatchObject({shapes:[{id:'a'}]})
      const restored=await client.restore(room,revision,revision+1)
      expect(describeNative(restored.draft)).toEqual(composition)
    } finally {
      await mcp.close()
    }
  },60000)
})
