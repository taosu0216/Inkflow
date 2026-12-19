import {DatabaseSync, type SQLInputValue} from 'node:sqlite'
import {expect, it} from 'vitest'
import * as Y from 'yjs'
import * as sync from 'y-protocols/sync'
import * as encoding from 'lib0/encoding'
import {nativeState,replaceNative,syncUpdate} from '../src/room/native'
import {RoomStore} from '../src/room/storage'
import type {Project} from '../src/domain'

function storage() {
  const db=new DatabaseSync(':memory:')
  const sql={exec(query:string,...params:SQLInputValue[]){
    if(query.trimStart().startsWith('CREATE'))return db.exec(query)
    const list=db.prepare(query).all(...params)
    return Object.assign(list,{toArray:()=>list})
  }}
  return {db,open:()=>new RoomStore({sql} as unknown as DurableObjectStorage)}
}

it.each(['board','document'] as const)('restores any %s revision after hibernation, without copying every keystroke',kind=>{
  const {db,open}=storage()
  const live=open()
  const doc=new Y.Doc()
  const text=doc.getText('notes')
  text.insert(0,'初稿'.repeat(3000))
  const update=Buffer.from(Y.encodeStateAsUpdate(doc)).toString('base64')
  let project:Project={kind,title:'行程',files:{[kind+'.json']:JSON.stringify({version:1,epoch:'start',update})}}
  live.append(1,project,'甲')
  const versions=[project]
  for(let i=2;i<=75;i++) {
    if(i===43) {
      project=replaceNative(versions[7])
      live.append(i,project,'乙',8)
    } else {
      const edited=nativeState(project)!.doc
      const vector=Y.encodeStateVector(edited)
      const line=edited.getText('notes')
      if(i%3===0)line.delete(0,2)
      else line.insert(0,'第'+i+'站')
      const packet=encoding.createEncoder()
      encoding.writeVarUint(packet,0)
      sync.writeUpdate(packet,Y.encodeStateAsUpdate(edited,vector))
      const change=syncUpdate(project,encoding.toUint8Array(packet))
      project=change.draft!
      live.append(i,project,'甲',null,change.delta)
    }
    versions.push(project)
    if(i===15)live.publish(i)
  }
  const restored=open()
  for(const [offset,expectation] of versions.entries()){
    const saved=restored.project(offset+1)!
    expect(saved).toEqual(expectation)
  }
  expect(restored.project(76)).toBeNull()
  const bytes=Number(db.prepare('SELECT sum(length(body)) AS n FROM revisions').get()!.n)
  const baseline=versions.reduce((n,v)=>n+JSON.stringify(v).length,0)
  expect(bytes).toBeLessThan(baseline/4)
  db.close()
})
