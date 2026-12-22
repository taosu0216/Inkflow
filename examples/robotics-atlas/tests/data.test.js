import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = name => JSON.parse(readFileSync(new URL(`../src/data/${name}.json`, import.meta.url)))
const companies = read('companies'), world = read('world')

test('every financing and person links to a source', () => {
  for (const c of companies) {
    assert.ok(c.rounds.length, `${c.name} 没有融资记录`)
    for (const x of [...c.rounds, ...c.people]) assert.match(x.src, /^https?:\/\//, c.name)
  }
})
test('company names are unique and dates fall inside the stated period', () => {
  assert.equal(new Set(companies.map(c => c.name)).size, companies.length)
  for (const c of companies) for (const r of c.rounds) assert.ok(r.date >= '2025-01' && r.date < '2026-12', `${c.name} ${r.date}`)
})
test('vague amounts carry no number', () => {
  for (const c of companies) for (const r of c.rounds) if (/^(合计|三轮合计)?数|亿元级|未披露/.test(r.amt)) assert.equal(r.usd, null, `${c.name} ${r.amt}`)
})
test('a company with no confirmed city has no map position', () => {
  for (const c of companies) if (!c.city) assert.equal(c.lat, null, c.name)
})
test('each trend series covers the same quarters', () => {
  for (const series of Object.values(world.trend)) assert.equal(series.length, world.quarters.length)
  for (const i of world.quarters.keys()) {
    const parts = Object.entries(world.trend).filter(([k]) => k !== '全球').reduce((n, [, v]) => n + v[i][0], 0)
    assert.ok(parts <= world.trend['全球'][i][0])
  }
})
