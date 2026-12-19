import type {HistoryEntry} from '../../src/room/types'

function ordinary(item:HistoryEntry) {
  return (item.kind==='board'||item.kind==='document')&&item.revision>1&&
    !item.label&&!item.published&&item.restoredFrom===null
}

/** Entries arrive newest first. Group for display only, preserving each recoverable revision. */
export function groupHistory(entries:HistoryEntry[]) {
  const groups:HistoryEntry[][]=[]
  for(const item of entries) {
    const group=groups.at(-1)
    const previous=group?.at(-1)
    if(group&&previous&&ordinary(previous)&&ordinary(item)&&previous.revision===item.revision+1&&
      item.title===previous.title&&item.actor===previous.actor&&item.kind===previous.kind&&
      Date.parse(previous.createdAt)-Date.parse(item.createdAt)<=60000&&
      Date.parse(group[0].createdAt)-Date.parse(item.createdAt)<=5*60000) group.push(item)
    else groups.push([item])
  }
  return groups
}
