import { cloudflare } from './cloudflare'
import { retryClosing } from './connect/panel'
import { createGateway } from './gateway'
import type { Env } from './env'
import { createRegistry } from './connectors'
import { available } from './registry'
import { handleMcp } from './mcp'
import { portableRuntime } from './portable'
export { ArtifactRoom } from './room'

const registry=createRegistry(available)
const provide=(env:Env)=>{
  const provider=cloudflare(env)
  return {...provider,registry,mcp:handleMcp,runtime:provider.runtime??portableRuntime}
}
const site=createGateway(provide)

export default {
  fetch:site.fetch,
  // An account disconnected while its source could not be reached is removed there once it can.
  scheduled:(_event:unknown,env:Env,context:ExecutionContext)=>context.waitUntil(
    retryClosing(provide(env),env.INKFLOW_SITE?.split(',')[0]??'https://inkflow.invalid')),
}
