import { bindings, defineConfig, exports } from 'cf/config'

const name = process.env.INKFLOW_WORKER || 'inkflow-test'
const domain = process.env.INKFLOW_DOMAIN
const domains = domain ? [domain] : []
if (domain && process.env.INKFLOW_WWW === 'on') domains.push('www.' + domain)
const databaseId = process.env.INKFLOW_DB_ID

export default defineConfig({
  worker: {
    name, compatibilityDate: '2026-06-01',
    entrypoint: './src/index.ts',
    assets: { runWorkerFirst: true, htmlHandling: 'none' },
    domains,
    workersDev: !domain, previewUrls: false,
    exports: { ArtifactRoom: exports.durableObject({ storage: 'sqlite' }) },
    env: {
      ASSETS: bindings.assets(),
      ROOMS: bindings.durableObject({ worker: name, exportName: 'ArtifactRoom' }),
      DB: bindings.d1(databaseId ? {id:databaseId} : {name}),
      BUNDLES: bindings.r2({ name: process.env.INKFLOW_BUCKET || name+'-bundles' }),
      LOADER: process.env.INKFLOW_LOADER === 'on' ? bindings.workerLoader() : false,
    },
  },
})
