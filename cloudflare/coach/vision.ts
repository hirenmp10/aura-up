/**
 * Photo recognition for the food features, through the Workers AI binding (no key exists to leak):
 *   task "meal"   — what foods are on the plate and roughly how many grams of each
 *   task "pantry" — which ingredients are in the picture
 * The model only names things and guesses portions. It never gives calories: the app works those out from its own
 * food table, shows them as an estimate and lets the person correct every item before anything is logged.
 *
 * Same protections as the Coach: signed in, AI consent, the owner's kill switch and the shared daily limits.
 * Nothing about the photo or the answer is stored or logged; the image only passes through to the model.
 */
import type { Ai } from './types.ts'

/** Llama 4 Scout takes images as data URLs in the messages (developers.cloudflare.com/workers-ai/models/llama-4-scout-17b-16e-instruct). */
export const VISION_MODEL = '@cf/meta/llama-4-scout-17b-16e-instruct'
export const VISION_TASKS = ['meal', 'pantry'] as const
export type VisionTask = (typeof VISION_TASKS)[number]

/** About 300 KB of JPEG; the app sends a 640-pixel copy well under this. */
export const MAX_IMAGE_CHARS = 400_000
export const MAX_ITEMS = 12
const MAX_OUTPUT_TOKENS = 900

export interface VisionItem { name: string; grams?: number; count?: number; x?: number; y?: number; confidence: 'low' | 'medium' | 'high' }
export interface VisionRequest { task: VisionTask; image: string }

const DATA_URL = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/

export function parseVisionRequest(v: unknown): VisionRequest | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  const { task, image } = v as Record<string, unknown>
  if (typeof task !== 'string' || !VISION_TASKS.includes(task as VisionTask)) return null
  if (typeof image !== 'string' || image.length > MAX_IMAGE_CHARS || !DATA_URL.test(image)) return null
  return { task: task as VisionTask, image }
}

const SCHEMA = (task: VisionTask) => ({
  type: 'object',
  properties: {
    items: {
      type: 'array', maxItems: MAX_ITEMS,
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          grams: { type: 'number' },
          ...(task === 'pantry' && {count:{type:'integer'}, x:{type:'number'}, y:{type:'number'}}),
          confidence: { type: 'string', enum: ['low', 'medium', 'high'] },
        },
        required: task === 'meal' ? ['name', 'grams', 'confidence'] : ['name','grams','count','x','y','confidence'],
      },
    },
  },
  required: ['items'],
})

export const VISION_PROMPTS: Record<VisionTask, string> = {
  meal: 'You identify foods in a photo of a meal for a calorie tracker. List each distinct food or dish you can see '
    + '(for example "rice", "dal", "chapati", "egg", "grilled chicken", "avocado", "quinoa", "broccoli") with your best guess of its '
    + 'weight in grams on the plate. Name the parts of a mixed plate or salad separately (for example "lettuce", "tomato", "carrot") '
    + 'rather than one dish name. Use short common names, English or common Indian names. Do not give calories or nutrients. If the photo shows no food, '
    + 'return an empty list. Answer only with JSON: {"items":[{"name":"...","grams":120,"confidence":"low|medium|high"}]}.',
  pantry: 'You list cooking ingredients visible in a photo of a kitchen, fridge or shopping. Name each ingredient once with a '
    + 'short common name (for example "eggs", "onion", "tomato", "rice", "paneer", "spinach"). Ignore brands, packaging text and '
    + 'non-food items. Estimate TOTAL edible grams for each ingredient. Count visible units (0 for loose food or uncertain). Give center x and y as fractions 0 to 1 from top left. Lower confidence if scale unclear. Return JSON items, empty if no food.',
}

const clean = (s: string) => s.toLowerCase().replace(/[^a-z\s'()-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40)

/** Checks the model's answer; anything malformed is dropped rather than trusted. */
export function parseVisionAnswer(v: unknown, task: VisionTask): VisionItem[] | null {
  let value = v
  if (typeof value === 'string') {
    const json = value.match(/\{[\s\S]*\}/)?.[0]
    try { value = json ? JSON.parse(json) : null } catch { return null }
  }
  const items = (value as { items?: unknown } | null)?.items
  if (!Array.isArray(items)) return null
  const out: VisionItem[] = []
  const seen = new Set<string>()
  for (const raw of items.slice(0, MAX_ITEMS)) {
    if (!raw || typeof raw !== 'object') continue
    const r = raw as Record<string, unknown>
    const name = typeof r.name === 'string' ? clean(r.name) : ''
    if (name.length < 2 || seen.has(name)) continue
    const confidence = r.confidence === 'high' || r.confidence === 'medium' ? r.confidence : 'low'
    if (task === 'meal') {
      const grams = Number(r.grams)
      if (!Number.isFinite(grams) || grams < 1 || grams > 2000) continue
      out.push({ name, grams: Math.round(grams), confidence })
    } else {
      const {count, x, y, grams} = r
      out.push({ name, confidence,
        ...(typeof grams === 'number' && grams >= 1 && grams <= 5000 && {grams: Math.round(grams)}),
        ...(typeof count === 'number' && Number.isInteger(count) && count >= 1 && count <= 100 && {count}),
        ...(typeof x === 'number' && x >= 0 && x <= 1 && typeof y === 'number' && y >= 0 && y <= 1 && {x,y}),
      })
    }
    seen.add(name)
  }
  return out
}

interface Output { response?: unknown; usage?: { total_tokens?: number; prompt_tokens?: number; completion_tokens?: number } }

/** One call to the vision model. Returns the checked items (null when the answer was unusable) and the tokens used. */
export async function recognise(ai: Ai, request: VisionRequest, signal?: AbortSignal): Promise<{ items: VisionItem[] | null; tokens: number }> {
  const inputs = {
    messages: [
      { role: 'system', content: VISION_PROMPTS[request.task] },
      { role: 'user', content: [{ type: 'text', text: request.task === 'meal' ? 'What is on this plate?' : 'Which ingredients are here?' }, { type: 'image_url', image_url: { url: request.image } }] },
    ],
    max_tokens: MAX_OUTPUT_TOKENS,
    temperature: 0.1,
    response_format: { type: 'json_schema', json_schema: SCHEMA(request.task) },
  }
  const out = (await ai.run(VISION_MODEL, inputs, signal ? { signal } : undefined)) as Output
  const u = out?.usage ?? {}
  const tokens = u.total_tokens ?? ((u.prompt_tokens ?? 0) + (u.completion_tokens ?? 0) || 1500)
  return { items: parseVisionAnswer(out?.response, request.task), tokens }
}
