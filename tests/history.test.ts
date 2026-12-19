import {it,expect} from 'vitest'
import {groupHistory} from '../web/shell/history'
import type {HistoryEntry} from '../src/room/types'

const entry=(revision:number,options:Partial<HistoryEntry>={}):HistoryEntry=>({
  revision,actor:'甲',title:'初稿',kind:'document',restoredFrom:null,published:false,
  createdAt:new Date(1000*revision).toISOString(),...options,
})
it('keeps named, restored, published, initial and other authors’ revisions distinct',()=>{
  const records=[
    entry(12),entry(11),entry(10,{label:'定稿'}),entry(9),entry(8,{published:true}),entry(7,{restoredFrom:4}),
    entry(6,{actor:'乙'}),entry(5,{actor:'乙'}),entry(4,{title:'修改'}),entry(3),entry(2),entry(1),
  ]
  const groups=groupHistory(records)
  expect(groups.map(group=>group.map(item=>item.revision))).toEqual([[12,11],[10],[9],[8],[7],[6,5],[4],[3,2],[1]])
  expect(groups.flat()).toEqual(records)
})
it('does not hide independent uploads or join edits across long breaks',()=>{
  expect(groupHistory([entry(4,{kind:'bundle'}),entry(3,{kind:'bundle'})])).toHaveLength(2)
  expect(groupHistory([entry(4,{createdAt:new Date(700000).toISOString()}),entry(3)])).toHaveLength(2)
})
