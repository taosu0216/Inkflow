import { InkflowClient } from '../../sdk/public.ts'
import { board } from './board.mjs'
import { guide } from './document.mjs'

const { INKFLOW_ORIGIN, INKFLOW_CREATE_KEY, INKFLOW_PROJECT } = process.env
if (!INKFLOW_CREATE_KEY?.startsWith('ink_') || !INKFLOW_ORIGIN) {
  throw new Error('请设置站点地址和空间的 Agent 凭证。')
}

const client = new InkflowClient(INKFLOW_ORIGIN, INKFLOW_CREATE_KEY)
const route = await client.compose(board, INKFLOW_PROJECT)
console.log('路线白板草稿', client.inviteUrl(route))
const manual = await client.compose(guide(client.publicUrl(route.id)), INKFLOW_PROJECT)
console.log('观鸟手册草稿', client.inviteUrl(manual))
console.log('手册里的链接指向白板的公开版。请先核对白板内容，发布白板后链接可用。')
