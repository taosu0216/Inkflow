import { InkflowClient } from '../../sdk/public.ts'
import { project } from './document.mjs'

const { INKFLOW_ORIGIN, INKFLOW_CREATE_KEY, INKFLOW_PROJECT } = process.env
if (!INKFLOW_ORIGIN || !INKFLOW_CREATE_KEY?.startsWith('ink_')) {
  throw new Error('请设置站点地址和空间的 Agent 凭证。')
}

const client = new InkflowClient(INKFLOW_ORIGIN, INKFLOW_CREATE_KEY)
const room = await client.compose(project, INKFLOW_PROJECT)
console.log('设计评审草稿', client.inviteUrl({ id: room.id, key: '' }))
