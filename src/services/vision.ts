import { connection } from './connection'
import type { Brief, Dish } from '../../cloudflare/coach/recipe'
/**
 * Client for /api/vision: sends a small, metadata-free copy of a photo to the signed-in friends' server, which asks
 * Workers AI what foods or ingredients it shows. Only on the hosted friends site (VITE_AI_GATEWAY=cloudflare) and
 * only with AI consent; elsewhere the photo stays on the device and the person picks foods by hand.
 */
import { api, CLOUDFLARE, useCloudAccount, type Me } from './cloudflareGateway'

export type VisionTask = 'meal' | 'pantry'
export interface SeenItem { name: string; grams?: number; count?: number; x?: number; y?: number; confidence: 'low' | 'medium' | 'high' }
export type VisionResult = { ok: true; items: SeenItem[] } | { ok: false; reason: string; code?: string }

export const VISION_AVAILABLE = CLOUDFLARE

const REASONS: Record<string, string> = {
  no_consent: 'Photo recognition needs your permission to share a photo with AI.',
  not_configured: 'Photo recognition isn’t switched on for this site.',
  paused: 'AI is paused by the site owner right now.',
  quota_exceeded: 'Today’s AI allowance is used up. Add foods by hand, or try again tomorrow.',
  rate_limited: 'Too many requests in a minute. Wait a moment and try again.',
  invalid_response: 'The photo couldn’t be read. Try a clearer, closer photo, or add foods by hand.',
  timeout: 'That took too long. Try again, or add foods by hand.',
  too_large: 'That photo is too large to send.',
  signed_out: 'You’re signed out. Reload the page to sign in again.',
  offline: 'You’re offline. Add foods by hand.',
}

export const reasonText = (code: string) => REASONS[code] ?? 'Photo recognition didn’t work this time. Add foods by hand.'

/** Redraws the photo at most 640 px wide as a JPEG data URL: drops location and camera data, and keeps it small. */
export async function photoForVision(file: Blob, max = 640): Promise<string> {
  const image = await createImageBitmap(file)
  const scale = Math.min(1, max / Math.max(image.width, image.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(image.width * scale))
  canvas.height = Math.max(1, Math.round(image.height * scale))
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
  image.close()
  return canvas.toDataURL('image/jpeg', 0.75)
}

export async function recognisePhoto(task: VisionTask, image: string, signal?: AbortSignal): Promise<VisionResult> {
  if (connection() !== 'online') return {ok:false,code:'offline',reason:'No connection. Use live labels or add foods by hand.'}
  if (!VISION_AVAILABLE) return { ok: false, reason: 'Photo recognition is only on the friends’ site. Add foods by hand.' }
  // Check consent before transmitting any pixels. The server checks it again.
  const account = await api<Me>('/api/me', { signal })
  if (!account.ok) return { ok: false, reason: reasonText(account.problem), code: account.problem }
  const { consent, ai } = account.body
  if (!consent?.latest?.granted || consent.latest.version !== consent.current)
    return { ok: false, reason: reasonText('no_consent'), code: 'no_consent' }
  if (!ai?.configured || ai.paused) return { ok: false, reason: reasonText(ai?.paused ? 'paused' : 'not_configured') }
  const r = await api<{ items?: SeenItem[] }>('/api/vision', { body: { task, image }, signal })
  if (r.ok) return Array.isArray(r.body.items) ? { ok: true, items: r.body.items } : { ok: false, reason: reasonText('invalid_response') }
  if (r.problem === 'signed_out') useCloudAccount.setState({ problem: 'signed_out' })
  const code = r.problem === 'error' ? (r.error ?? 'error') : r.problem
  return { ok: false, reason: reasonText(code), code }
}

/** Where the person turns AI on: the Coach's privacy settings. */
export const AI_SETTINGS_PATH = '/coach?settings=privacy'


export async function requestDish(brief: Brief, signal: AbortSignal): Promise<{dish?:Dish; error?:string}> {
  if (connection() !== 'online') return {error:'offline'}
  if (!VISION_AVAILABLE) return {error:'not_configured'}
  const me = await api<Me>('/api/me',{signal})
  if (!me.ok) return {error:me.problem}
  const { consent, ai } = me.body
  if (!consent?.latest?.granted || consent.current !== consent.latest.version) return {error:'no_consent'}
  if (!ai?.configured || ai.paused) return {error:ai?.paused ? 'paused' : 'not_configured'}
  if (connection() !== 'online') return {error:'offline'}
  const result = await api<{items:Dish[]}>('/api/vision',{body:brief, signal})
  if (!result.ok) return {error:result.problem==='error' ? result.error : result.problem}
  return {dish:result.body.items?.[0]}
}
