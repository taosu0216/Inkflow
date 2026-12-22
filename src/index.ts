import { cloudflare } from './cloudflare'
import { retryClosing } from './connect/panel'
import { retryRevocations } from './connect/revoke'
import { createGateway } from './gateway'
import type { Env } from './env'
import { createRegistry } from './connectors'
import { available } from './registry'
import { handleMcp } from './mcp'
import { portableRuntime } from './portable'
import { purgeExpired } from './trash'
export { ArtifactRoom } from './room'

const registry=createRegistry(available)
const provide=(env:Env)=>{
  const provider=cloudflare(env)
  return {...provider,registry,mcp:handleMcp,runtime:provider.runtime??portableRuntime}
}
const site=createGateway(provide)

export default {
  fetch:site.fetch,
  // An account disconnected, or deleted, while its service could not be reached is taken back there once it can.
  // Works deleted long enough ago are cleared away.
  scheduled:(_event:unknown,env:Env,context:ExecutionContext)=>{
    const services=provide(env),origin=env.INKFLOW_SITE?.split(',')[0]??'https://inkflow.invalid'
    context.waitUntil(Promise.all([retryClosing(services,origin),retryRevocations(services,origin),purgeExpired(services,new Request(origin))]))
  },
}
