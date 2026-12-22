import type { Report } from './report'
const encoder = new TextEncoder()
export const vaultName = (owner: string) => 'aura:reports:' + owner
export function migrateVault(raw: string | null): string[] {
  if (raw === null) return []
  const data = JSON.parse(raw)
  if (data.version !== 1 || !Array.isArray(data.records) || !data.records.every((s: unknown) => typeof s === 'string'))
    throw Error('Unknown vault format')
  return data.records
}
async function keyFor(passphrase: string, salt: Uint8Array<ArrayBuffer>) {
  if (passphrase.trim().length < 12) throw Error('Longer passphrase needed')
  const input = await crypto.subtle.importKey('raw', encoder.encode(passphrase), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', iterations: 600000, salt },
    input,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}
export async function seal(owner: string, passphrase: string, report: Report) {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await keyFor(passphrase, salt)
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: encoder.encode(vaultName(owner)) },
    key,
    encoder.encode(JSON.stringify(report)),
  )
  return btoa(Array.from([...salt, ...iv, ...new Uint8Array(encrypted)], (n) => String.fromCharCode(n)).join(''))
}
export async function unseal(owner: string, passphrase: string, record: string): Promise<Report> {
  const bytes = Uint8Array.from(atob(record), (c) => c.charCodeAt(0))
  const key = await keyFor(passphrase, bytes.slice(0, 16))
  const data = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: bytes.slice(16, 28), additionalData: encoder.encode(vaultName(owner)) },
    key,
    bytes.slice(28),
  )
  return JSON.parse(new TextDecoder().decode(data))
}
export function forgetReports(owner: string) {
  localStorage.removeItem(vaultName(owner) + ':sync')
  localStorage.removeItem(vaultName(owner))
}
