import { describe, expect, it } from 'vitest'
import { save, publish, parseProject, type Snapshot } from '../src/domain'

const project = (html:string) => ({title:'Demo', kind:'html' as const, files:{'index.html':html}})
const initial:Snapshot = {revision:1, draft:project('first'), published:null}
describe('room revisions', () => {
  it('does not leak a changed draft to a published link', () => {
    const live = publish(initial,1)!
    const draft = save(live,1,project('second'))!
    expect(draft.published?.files['index.html']).toBe('first')
    expect(publish(draft,1)).toBeNull()
    expect(publish(draft,2)?.published).toEqual(project('second'))
  })
  it('only accepts one writer based on a revision', () => {
    const next = save(initial,1,project('winner'))!
    expect(save(next,1,project('late'))).toBeNull()
    expect(next.draft.title).toBe('Demo')
    expect(next.draft.files['index.html']).toBe('winner')
  })
  it('bounds the encoded project and requires a valid entry', () => {
    expect(parseProject(project('字'.repeat(34000)))).toBeNull()
    expect(parseProject({...project(''),kind:'react'})).toBeNull()
    expect(parseProject({...project(''),files:{'index.html':'ok','../bad':'no'}})).toBeNull()
  })
})
