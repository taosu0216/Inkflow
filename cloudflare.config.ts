import { bindings, defineConfig, exports, triggers } from 'cf/config'

const name = process.env.INKFLOW_WORKER || 'inkflow-test'
const domain = process.env.INKFLOW_DOMAIN
const domains = domain ? [domain] : []
if (domain && process.env.INKFLOW_WWW === 'on') domains.push('www.' + domain)
const databaseId = process.env.INKFLOW_DB_ID

export default defineConfig({
  worker: {
    name, compatibilityDate: '2026-06-01', compatibilityFlags: ['nodejs_compat'],
    entrypoint: './src/index.ts',
    assets: { runWorkerFirst: true, htmlHandling: 'none' },
    domains,
    // Finishes disconnecting accounts which could not be removed at the time.
    triggers: [triggers.scheduled({ schedule: '*/10 * * * *' })],
    workersDev: !domain, previewUrls: false,
    exports: { ArtifactRoom: exports.durableObject({ storage: 'sqlite' }) },
    env: {
      ASSETS: bindings.assets(),
      ROOMS: bindings.durableObject({ worker: name, exportName: 'ArtifactRoom' }),
      DB: bindings.d1(databaseId ? {id:databaseId} : {name}),
      BUNDLES: bindings.r2({ name: process.env.INKFLOW_BUCKET || name+'-bundles' }),
      LOADER: process.env.INKFLOW_LOADER === 'on' ? bindings.workerLoader() : false,
      // The connector gateway has no address of its own. This binding is the only way to it.
      CONNECTORS: process.env.INKFLOW_CONNECTORS ? bindings.worker({ worker: process.env.INKFLOW_CONNECTORS }) : false,
      // Links that leave the site are built from this list, never from the request's Host header.
      INKFLOW_SITE: domains.length ? bindings.text(domains.map(item => 'https://' + item).join(',')) : false,
      // Each deployment of an account counts apart, so the test site cannot use up the real one's share.
      LIMITER: bindings.rateLimit({ namespace: name.includes('test') ? '1002' : '1001', simple: { limit: 60, period: 60 } }),
    },
  },
})
