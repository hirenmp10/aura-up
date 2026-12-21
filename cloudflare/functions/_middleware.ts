// Runs before every request to the friends-only site: pages, built files, media and the API. See coach/gate.ts.
import { gate } from '../coach/gate.ts'
import type { GatewayEnv } from '../coach/types.ts'

export const onRequest = (context: { request: Request; env: GatewayEnv; next: () => Promise<Response> }) => gate(context.request, context.env, context.next)
