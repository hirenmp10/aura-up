/**
 * Account deletion. Runtime-agnostic: the Edge Function supplies the dependencies.
 * Needs a valid session AND the account password, so a left-open or stolen session
 * cannot delete the account by itself.
 */
export interface AccountDeps {
  authenticate(token: string): Promise<{ id: string; email: string } | null>
  verifyPassword(email: string, password: string): Promise<boolean>
  /** removes the auth user; every table cascades from it */
  deleteUser(id: string): Promise<void>
  allowedOrigin: string
}

export async function handleAccount(request: Request, deps: AccountDeps): Promise<Response> {
  const headers = {
    'access-control-allow-origin': deps.allowedOrigin,
    'access-control-allow-headers': 'authorization, content-type, apikey, x-client-info',
    'access-control-allow-methods': 'POST, OPTIONS',
    'content-type': 'application/json',
    'cache-control': 'no-store',
  }
  const reply = (status: number, body: Record<string, unknown>) => new Response(JSON.stringify(body), { status, headers })
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  if (request.method !== 'POST') return reply(405, { error: 'method_not_allowed' })
  try {
    const token = request.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1]
    const user = token ? await deps.authenticate(token) : null
    if (!user) return reply(401, { error: 'unauthorised' })

    if (Number(request.headers.get('content-length') ?? 0) > 2000) return reply(413, { error: 'too_large' })
    const raw = await request.text()
    if (raw.length > 2000) return reply(413, { error: 'too_large' })
    let body: unknown
    try {
      body = JSON.parse(raw)
    } catch {
      return reply(400, { error: 'bad_request' })
    }
    const { confirm, password, ...rest } = (body ?? {}) as Record<string, unknown>
    // Only the signed-in account can be deleted: no user id is accepted from the caller.
    if (confirm !== 'DELETE' || typeof password !== 'string' || !password || Object.keys(rest).length) return reply(400, { error: 'bad_request' })
    if (!(await deps.verifyPassword(user.email, password))) return reply(403, { error: 'wrong_password' })
    await deps.deleteUser(user.id)
    return reply(200, { deleted: true })
  } catch {
    // No details: errors can contain personal data.
    return reply(500, { error: 'server_error' })
  }
}
