import { DatabaseSync } from 'node:sqlite'
import { readFileSync, readdirSync } from 'node:fs'
import type { Database } from '../src/platform'

export function memoryDatabase():Database {
  const db=new DatabaseSync(':memory:')
  for (const file of readdirSync('migrations').filter(p=>p.endsWith('.sql')).sort()) db.exec(readFileSync('migrations/'+file,'utf8'))
  return {
    async one<T>(sql:string,...values:(number|string|null)[]) {return (db.prepare(sql).get(...values)??null) as T|null},
    async all<T>(sql:string,...values:(number|string|null)[]) {return db.prepare(sql).all(...values) as T[]},
    async run(sql,...values) {return Number(db.prepare(sql).run(...values).changes)},
    async batch(commands) {
      db.exec('BEGIN')
      try { for (const [sql,...values] of commands) db.prepare(sql).run(...values); db.exec('COMMIT') }
      catch(e) { db.exec('ROLLBACK'); throw e }
    },
  }
}
