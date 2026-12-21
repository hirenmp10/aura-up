// Pages Function entry for /api/*: deployed only when Wrangler runs from the cloudflare/ folder, never by the guest deploy.
import { handleRequest } from '../../coach/handler.ts'
import type { GatewayEnv } from '../../coach/types.ts'

export const onRequest = (context: { request: Request; env: GatewayEnv }) => handleRequest(context.request, context.env)
