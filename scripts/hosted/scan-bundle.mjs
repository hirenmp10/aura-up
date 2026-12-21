// Fails if a built app holds anything shaped like a secret: a full-length provider or Supabase secret key,
// or a JWT whose role is service_role. Library code that merely names a prefix (supabase-js checks for
// "sb_secret_") is not a secret and passes. Prints the file and the kind of match, never the value.
//
// Usage: node scripts/hosted/scan-bundle.mjs dist
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const PATTERNS = [
  ['Supabase secret key', /sb_secret_[A-Za-z0-9_-]{16,}/],
  ['Anthropic key', /sk-ant-[A-Za-z0-9_-]{20,}/],
  ['OpenAI-style key', /\bsk-(?:proj-)?[A-Za-z0-9_-]{32,}/],
  ['Groq key', /gsk_[A-Za-z0-9]{20,}/],
  ['Google API key', /AIza[0-9A-Za-z_-]{35}/],
  ['Brevo key', /xkeysib-[a-f0-9]{32,}|xsmtpsib-[a-f0-9]{32,}/],
]
const JWT = /eyJ[A-Za-z0-9_-]{8,}\.(eyJ[A-Za-z0-9_-]{8,})\.[A-Za-z0-9_-]+/g

/** Kinds of secret found in one text (empty when clean). */
export function findSecrets(text) {
  const found = PATTERNS.filter(([, r]) => r.test(text)).map(([kind]) => kind)
  for (const m of text.matchAll(JWT)) {
    try {
      const role = JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8')).role
      if (role && role !== 'anon') found.push(`JWT with role ${role}`)
    } catch { /* not a JWT payload */ }
  }
  return [...new Set(found)]
}

function* files(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) yield* files(p)
    else yield p
  }
}

export function scan(dir) {
  const hits = []
  for (const f of files(dir)) {
    if (!/\.(js|mjs|html|css|json|webmanifest|txt|map)$/.test(f)) continue
    for (const kind of findSecrets(readFileSync(f, 'utf8'))) hits.push(`${f}: ${kind}`)
  }
  return hits
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2] ?? 'dist'
  const hits = scan(dir)
  if (hits.length) {
    console.log(`::error::The build contains something shaped like a secret (values not shown):\n${hits.join('\n')}`)
    process.exit(1)
  }
  console.log(`ok  no secret-shaped values in ${dir}/`)
}
