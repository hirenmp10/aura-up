// Provider credentials and the provider SDK belong to the Edge Function only; the browser bundle must never see them.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f)
  return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx|js|mjs)$/.test(f) ? [p] : []
})

it('browser code never references provider keys or the provider SDK', () => {
  const offenders = files('src').filter((f) => /AI_API_KEY|ANTHROPIC_API_KEY|@anthropic-ai\/sdk|VITE_[A-Z_]*(SECRET|SERVICE_ROLE|API_KEY)/.test(readFileSync(f, 'utf8')))
  expect(offenders).toEqual([])
})

it('the functions settings example holds no key', () => {
  const example = readFileSync('supabase/functions/.env.example', 'utf8').replace(/\r\n/g, '\n')
  expect(example).toMatch(/^AI_API_KEY=$/m)
  expect(example).not.toMatch(/sk-ant|sb_secret_/)
})
