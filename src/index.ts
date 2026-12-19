import { cloudflare } from './cloudflare'
import { createGateway } from './gateway'
import type { Env } from './env'
import { createRegistry } from './connectors'
import { available } from './registry'
import { handleMcp } from './mcp'
import { portableRuntime } from './portable'
export { ArtifactRoom } from './room'

const registry=createRegistry(available)
export default createGateway((env:Env)=>{
  const provider=cloudflare(env)
  return {...provider,registry,mcp:handleMcp,runtime:provider.runtime??portableRuntime}
})
