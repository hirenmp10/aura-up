import { describe, expect, it } from 'vitest'
import { describeError, formatReport, isStaleBuild, screenOf, scrub } from '../src/services/errorReport'

describe('error reports carry no personal information', () => {
  it('removes emails, tokens, keys, ids, links and long numbers', () => {
    const raw = 'Failed for ana.lopez+fit@example.com with eyJhbGciOi.eyJzdWIiOi.c2lnbmF0dXJl key gsk_abcdef123456 row 3f2b1c4d-0a1b-4c2d-8e3f-123456789abc at https://x.supabase.co/rest/v1/sets?user=1 weight 82500'
    const out = scrub(raw)
    expect(out).not.toMatch(/ana|lopez|example\.com|eyJ|gsk_|3f2b1c4d|supabase|82500/)
    expect(out).toContain('[email]')
    expect(out).toContain('[token]')
    expect(out).toContain('[key]')
    expect(out).toContain('[id]')
    expect(out).toContain('[url]')
    expect(out).toContain('[n]')
  })

  it('caps the message length', () => {
    expect(scrub('x '.repeat(500)).length).toBeLessThanOrEqual(200)
  })

  it('keeps the screen but not ids, queries or hashes', () => {
    expect(screenOf('/plan/3f2b1c4d-0a1b-4c2d-8e3f-123456789abc/day?x=1#top')).toBe('/plan/:id/day')
    expect(screenOf('/workouts/42')).toBe('/workouts/:id')
    expect(screenOf('/coach')).toBe('/coach')
  })

  it('describes any thrown value with the same few fields', () => {
    const r = describeError(new TypeError('Cannot read properties of undefined (reading "sets") for me@example.com'), '/session/123', 'abc')
    expect(Object.keys(r).sort()).toEqual(['at', 'build', 'message', 'name', 'screen'])
    expect(r.name).toBe('TypeError')
    expect(r.screen).toBe('/session/:id')
    expect(r.message).not.toContain('example.com')
    expect(formatReport(r)).toContain('build abc')
    expect(describeError('plain text', '/').message).toBe('plain text')
    expect(describeError({ secret: 'x' }, '/').message).toBe('Unknown error')
  })

  it('recognises a page left open across a release', () => {
    expect(isStaleBuild(new TypeError('Failed to fetch dynamically imported module: /assets/Coach-1a2b.js'))).toBe(true)
    expect(isStaleBuild(new Error('Importing a module script failed.'))).toBe(true)
    expect(isStaleBuild(new Error('x is not a function'))).toBe(false)
  })
})
