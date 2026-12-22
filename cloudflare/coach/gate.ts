/**
 * The site-wide gate, run by functions/_middleware.ts before every request: pages, built files, media, the service
 * worker and previews. /api/* checks the session itself (and answers JSON); everything else needs a valid session
 * or gets the sign-in page (HTML requests) or a bare 401. Anything missing (client ID, invite list, app origin,
 * database) shows a "not set up" page instead of the app: it fails closed.
 *
 * The app's logo images are the only files served without a session (PUBLIC_ICONS): Android's installer may fetch
 * them without the sign-in cookie, and they are the same images that are public in the repository. The manifest
 * stays behind the gate; index.html asks for it with credentials.
 *
 * The sign-in page is the only page served without a session. It loads Google's own library
 * (accounts.google.com/gsi/client) under a strict, nonce-based CSP, and is only offered on the app's own address:
 * preview addresses can't sign in, so they stay locked.
 */
import { NONCE_COOKIE, SESSION_COOKIE, cookie, randomToken, readAuth, readCookie, sessionStore } from './auth.ts'
import type { GatewayEnv } from './types.ts'

export interface GateOptions { clock?: () => number }

const securityHeaders = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'x-robots-tag': 'noindex, nofollow',
  'strict-transport-security': 'max-age=31536000',
}

/** Exact paths only, GET/HEAD only: the logo in four sizes. No app code, data or page. */
export const PUBLIC_ICONS = new Set(['/icons/icon-192.png', '/icons/icon-512.png', '/icons/maskable-512.png', '/icons/apple-touch-icon.png'])

const page = (status: number, html: string, extra: Record<string, string> = {}, cookies: string[] = []) => {
  const headers = new Headers({ 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', ...securityHeaders, ...extra })
  for (const c of cookies) headers.append('set-cookie', c)
  return new Response(html, { status, headers })
}

const wantsHtml = (request: Request) =>
  request.method === 'GET' && (request.headers.get('sec-fetch-dest') === 'document' || (request.headers.get('accept') ?? '').includes('text/html'))

/** Responses from behind the gate may sit only in this browser's cache, never a shared one. */
function privately(res: Response, path: string): Response {
  const out = new Response(res.body, res)
  const hashed = path.startsWith('/assets/')
  out.headers.set('cache-control', hashed && res.ok ? 'private, max-age=31536000, immutable' : 'private, no-cache')
  out.headers.append('vary', 'cookie')
  out.headers.set('x-robots-tag', 'noindex, nofollow')
  return out
}

const shell = (title: string, body: string, nonce: string, head = '') => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow"><title>${title}</title>
<style nonce="${nonce}">
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0f14;color:#e8edf2;font:16px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
main{width:min(92vw,380px);padding:28px 24px;border-radius:20px;background:#141b23;box-shadow:0 10px 40px #0006;text-align:center}
h1{font-size:1.5rem;margin:0 0 6px}p{margin:8px 0;color:#aab6c3}#gsi{display:flex;justify-content:center;min-height:44px;margin:20px 0 8px}
#msg{min-height:1.5em;color:#ffb4a8}#msg.ok{color:#9be3b0}small{color:#7d8996}a{color:#9be3b0}
</style>${head}</head><body><main>${body}</main></body></html>`

function signInPage(clientId: string, nonce: string, cspNonce: string, publicGoogle: boolean): string {
  const script = `
(function(){
  var msg=document.getElementById('msg');
  var say=function(t,ok){msg.textContent=t;msg.className=ok?'ok':''};
  var texts={not_invited:'This Google account isn\\u2019t invited to the Aura-Up beta. Try another account, or ask the owner to invite you.',
    unverified_email:'Google hasn\\u2019t verified this account\\u2019s email address, so it can\\u2019t be used here.',
    invalid_credential:'That sign-in didn\\u2019t work. Please try again.'};
  function done(r){
    say('Signing you in\\u2026',true);
    fetch('/api/auth/google',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({credential:r.credential})})
      .then(function(res){return res.json().catch(function(){return {}}).then(function(b){
        if(res.ok){
          // Each account's data on this device is kept apart; tell the app whose it is before it opens.
          try{ if(typeof b.account==='string') localStorage.setItem('fitnessapp:cf-account',b.account) }catch(e){}
          location.reload();return}
        say(texts[b.error]||'Sign-in isn\\u2019t available right now. Please try again later.');
      })})
      .catch(function(){say('You seem to be offline. Connect to the internet to sign in.')});
  }
  var started=Date.now();
  (function init(){
    var id=window.google&&google.accounts&&google.accounts.id;
    if(!id){ if(Date.now()-started<15000) return setTimeout(init,100); return say('Google sign-in couldn\\u2019t load. Check your connection or content blocker and reload.') }
    id.initialize({client_id:${JSON.stringify(clientId)},callback:done,nonce:${JSON.stringify(nonce)},ux_mode:'popup',auto_select:false,context:'signin',itp_support:true});
    id.renderButton(document.getElementById('gsi'),{type:'standard',theme:'filled_black',size:'large',text:'signin_with',shape:'pill'});
  })();
})();`
  return shell('Sign in · Aura-Up', `<h1>Aura-Up</h1><p>${publicGoogle ? 'Sign in with Google to start your own fitness journal.' : 'A private beta for invited friends.'}</p>
<div id="gsi" data-aura-signin="google"></div><p id="msg" role="status" aria-live="polite"></p>
<small>We use your Google account ID and verified email for sign-in. Your workout data stays in this browser. Use a personal device and sign out when finished. AI sharing and encrypted report sync are optional. This beta does not provide medical advice.</small>
<noscript><p>Sign-in needs JavaScript.</p></noscript>
<script nonce="${cspNonce}" src="https://accounts.google.com/gsi/client" async></script>
<script nonce="${cspNonce}">${script}</script>`, cspNonce)
}

/** The sign-in page's CSP, from Google's GIS guidance: its script, and frames/requests under accounts.google.com/gsi/. */
const signInCsp = (cspNonce: string) => [
  "default-src 'none'",
  `script-src 'nonce-${cspNonce}' https://accounts.google.com/gsi/client`,
  `style-src 'nonce-${cspNonce}' https://accounts.google.com/gsi/style`,
  "connect-src 'self' https://accounts.google.com/gsi/ https://accounts.google.com/o/fedcm/",
  'frame-src https://accounts.google.com/gsi/ https://accounts.google.com/o/fedcm/',
  "img-src 'self' data:",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ')

const plain = (status: number, text: string) => new Response(text, { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', ...securityHeaders } })

export async function gate(request: Request, env: GatewayEnv, next: () => Promise<Response>, options: GateOptions = {}): Promise<Response> {
  const url = new URL(request.url)
  // The API authenticates every route itself and answers JSON.
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return next()
  if (PUBLIC_ICONS.has(url.pathname) && (request.method === 'GET' || request.method === 'HEAD')) {
    const res = await next()
    if (!res.ok || !(res.headers.get('content-type') ?? '').startsWith('image/png')) return plain(404, 'Not found')
    const out = new Response(res.body, res)
    for (const [k, v] of Object.entries(securityHeaders)) out.headers.set(k, v)
    out.headers.set('cache-control', 'public, max-age=86400')
    return out
  }

  const clock = options.clock ?? Date.now
  const auth = readAuth(env)
  const appOrigin = typeof env.APP_ORIGIN === 'string' ? env.APP_ORIGIN.replace(/\/+$/, '') : ''
  const cspNonce = randomToken(16)
  if (!auth || !/^https:\/\/[^/]+$/.test(appOrigin) || !env.DB) {
    return wantsHtml(request)
      ? page(503, shell('Aura-Up', '<h1>Aura-Up</h1><p>This site isn\u2019t set up yet.</p>', cspNonce), { 'content-security-policy': `default-src 'none'; style-src 'nonce-${cspNonce}'; frame-ancestors 'none'` })
      : plain(503, 'Not set up')
  }

  let who = null
  try {
    who = await sessionStore(env.DB, clock).identify(readCookie(request, SESSION_COOKIE), auth)
  } catch {
    who = null // a database error keeps the site locked
  }
  if (who) return privately(await next(), url.pathname)

  if (!wantsHtml(request)) return plain(401, 'Sign in required')
  if (url.origin !== appOrigin) {
    // Previews and other addresses can't sign in (Google only accepts the registered address), so they stay locked.
    return page(401, shell('Aura-Up', `<h1>Aura-Up</h1><p>This address is private.</p><p><a href="${appOrigin}/">Open Aura-Up</a></p>`, cspNonce),
      { 'content-security-policy': `default-src 'none'; style-src 'nonce-${cspNonce}'; frame-ancestors 'none'` })
  }
  const nonce = randomToken()
  return page(401, signInPage(auth.clientId, nonce, cspNonce, auth.publicGoogle), {
    'content-security-policy': signInCsp(cspNonce),
    // Google's popup sign-in needs the opener link kept.
    'cross-origin-opener-policy': 'same-origin-allow-popups',
  }, [cookie(NONCE_COOKIE, nonce, 600)])
}
