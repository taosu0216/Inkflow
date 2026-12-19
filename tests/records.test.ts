import {describe, expect, it} from 'vitest'
import {createMemoryStore} from '../src/records'
import {manifest,validateProject,type Project,type Manifest} from '../src/domain'

const spec: Manifest = {collections:{notes:'private', posts:'public', board:'shared'},connections:[]}
const put = (collection: string, value: unknown, ifVersion?:number) => ({op:'put', collection, key:'entry', value, ifVersion})
const list = (collection: string) => ({op:'list',collection})
describe('runtime capabilities', () => {
  it('fails closed on an incomplete or invalid permission declaration', () => {
    const project: Project = {title:'demo',kind:'html',files:{'index.html':'','inkflow.json':'{'}}
    expect(manifest(project)).toEqual({collections:{}, connections:[]})
    expect(validateProject(project).length).toBeGreaterThan(0)
    project.files['inkflow.json'] = '{"collections":{"notes":"public"},"connectons":["oops"]}'
    expect(validateProject(project).length).toBeGreaterThan(0)
    project.files['inkflow.json'] = JSON.stringify(spec)
    expect(validateProject(project)).toEqual([])
    expect(manifest(project)).toEqual(spec)
  })
  it('prevents private records from leaking after a change in visibility', () => {
    const run = createMemoryStore()
    run(spec,'one',put('notes','mine'))
    expect(run(spec,'two',list('notes'))).toEqual([])
    expect(run({...spec,collections:{notes:'public'}},'two',list('notes'))).toEqual([])
    expect(()=>run(spec,'two',list('anything'))).toThrow()
    expect(()=>run(spec,'two',list('constructor'))).toThrow()
  })
  it('lets others read a public contribution without revealing the writer credential or enabling overwrite', () => {
    const run = createMemoryStore()
    run(spec,'private-token',put('posts',1))
    const rows=run(spec,'two',put('posts',2))
    expect(JSON.stringify(rows)).not.toContain('private-token')
    expect(rows.map(row=>[row.value,row.mine])).toEqual([[1,false],[2,true]])
    expect(run(spec,'two',{op:'remove',collection:'posts',key:'entry'}).map(r=>r.value)).toEqual([1])
  })
  it('rejects stale versions even when a shared key is deleted and recreated', () => {
    const run = createMemoryStore()
    const [first]=run(spec,'one',put('board','first',0))
    expect(()=>run(spec,'two',put('board','lost',0))).toThrow()
    run(spec,'two',{op:'remove',collection:'board',key:'entry',ifVersion:first.version})
    run(spec,'two',put('board','replacement',0))
    expect(()=>run(spec,'one',put('board','lost',first.version))).toThrow()
    expect(run(spec,'one',list('board'))[0].value).toBe('replacement')
  })
})
