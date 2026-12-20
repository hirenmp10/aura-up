/**
 * The structured-output schema sent to Anthropic must stay inside the documented limits
 * (platform.claude.com structured outputs: "JSON Schema limitations", "Schema complexity limits").
 * Only a live request can prove the compiled grammar is small enough; this pins what can be checked offline.
 */
import { describe, expect, it } from 'vitest'
import { OUTPUT_SCHEMA } from '../supabase/functions/_shared/anthropic'

type Node = Record<string, unknown>
const nodes: Node[] = []
const walk = (n: unknown) => {
  if (!n || typeof n !== 'object') return
  if (Array.isArray(n)) return n.forEach(walk)
  nodes.push(n as Node)
  // A properties map holds parameter names, not keywords: walk only its schemas.
  for (const [k, v] of Object.entries(n)) k === 'properties' ? Object.values(v as Node).forEach(walk) : walk(v)
}
walk(OUTPUT_SCHEMA)

describe('structured-output schema', () => {
  it('uses no unsupported keywords', () => {
    const banned = ['oneOf', 'allOf', 'not', 'if', 'then', 'else', '$ref', 'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf', 'minLength', 'maxLength', 'pattern', 'format', 'minItems', 'maxItems', 'uniqueItems', 'minProperties', 'maxProperties', 'patternProperties']
    for (const n of nodes) for (const k of banned) expect(Object.hasOwn(n, k), k).toBe(false)
  })
  it('every object is closed and has no optional properties', () => {
    const objects = nodes.filter((n) => n.type === 'object')
    expect(objects.length).toBeGreaterThan(20)
    for (const o of objects) {
      expect(o.additionalProperties).toBe(false)
      expect([...(o.required as string[])].sort()).toEqual(Object.keys(o.properties as Node).sort())
    }
  })
  it('keeps union-typed parameters under the documented 16, and never puts anyOf beside type', () => {
    const unions = nodes.filter((n) => Array.isArray(n.anyOf) || Array.isArray(n.type))
    expect(unions.length).toBeLessThanOrEqual(16)
    for (const n of nodes) if (n.anyOf) expect(n.type).toBeUndefined()
  })
  it('enums hold only strings or integers', () => {
    for (const n of nodes) if (n.enum) for (const v of n.enum as unknown[]) expect(['string', 'number']).toContain(typeof v)
  })
})
