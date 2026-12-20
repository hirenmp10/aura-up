// Friends-only allowlist for the hosted app (see migration 14).
// The deploy workflow passes the FRIEND_EMAILS secret through the environment.
// This script writes add-only SQL to a file and prints only the count, so no
// address ever reaches the (public) workflow log. It never removes anyone:
// remove a friend in the dashboard (Table Editor → signup_allowlist).
//
//   FRIEND_EMAILS="a@x.com, b@y.com" node scripts/hosted/allowlist.mjs <out.sql>
import { writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

// Deliberately strict: no quotes, spaces, or other characters that would need escaping in SQL.
const EMAIL = /^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/

/** Splits on commas, semicolons and whitespace; lowercases; drops duplicates. Throws without echoing the bad entry. */
export function parseFriendEmails(raw) {
  const entries = String(raw ?? '').split(/[\s,;]+/).filter(Boolean)
  const out = []
  entries.forEach((entry, i) => {
    const email = entry.toLowerCase()
    if (!EMAIL.test(email) || email.length > 254) throw new Error(`FRIEND_EMAILS entry ${i + 1} is not a valid email address`)
    if (!out.includes(email)) out.push(email)
  })
  return out
}

/** Add-only: existing rows are kept, nothing is deleted. */
export function allowlistSql(emails) {
  if (!emails.length) return ''
  for (const e of emails) if (!EMAIL.test(e)) throw new Error('allowlistSql: invalid email')
  return `insert into public.signup_allowlist (email) values ${emails.map((e) => `('${e}')`).join(', ')} on conflict (email) do nothing;\n`
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const out = process.argv[2]
  if (!out) {
    console.error('usage: node scripts/hosted/allowlist.mjs <out.sql>')
    process.exit(2)
  }
  try {
    const emails = parseFriendEmails(process.env.FRIEND_EMAILS)
    writeFileSync(out, allowlistSql(emails), { mode: 0o600 })
    console.log(emails.length ? `Allowlist: ${emails.length} address(es) to add (existing entries are kept).` : 'Allowlist: FRIEND_EMAILS is empty; nothing to add.')
  } catch (err) {
    console.error(err.message)
    process.exit(1)
  }
}
