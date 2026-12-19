import type { Database, Statement } from './platform'

export function cloudDatabase(db:D1Database):Database {
  const prepare=([sql,...params]:Statement) => db.prepare(sql).bind(...params)
  return {
    one<T>(...query:Statement) {return prepare(query).first<T>()},
    async all<T>(...query:Statement) {return (await prepare(query).all<T>()).results},
    async run(...query:Statement) {return (await prepare(query).run()).meta.changes},
    async batch(queries) {await db.batch(queries.map(prepare))},
  }
}
