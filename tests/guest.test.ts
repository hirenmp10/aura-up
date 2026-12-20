import { beforeEach, describe, expect, it } from 'vitest'
import { friendlyError, validateConfirm, validateEmail, validateNewPassword } from '../src/auth/validation'
import { DEFAULT_PROFILE } from '../src/data/profileDefaults'
import { videoViews } from '../src/lib/media'
import { openOwner } from '../src/services/owner'
import { STORAGE_KEY } from '../src/services/storage'
import { readConfig } from '../src/services/supabase'
import { initial, useStore } from '../src/store/useStore'

const jwt = (role: string) => `x.${btoa(JSON.stringify({ role }))}.y`

beforeEach(() => {
  localStorage.clear()
  openOwner(null)
})

describe('guest mode', () => {
  it('works with no Supabase configuration and persists locally', () => {
    useStore.getState().completeOnboarding({ ...DEFAULT_PROFILE, name: 'Guest' }, false)
    useStore.getState().addWater('2026-01-02', 250)
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY)!)
    expect(saved.state.profile.name).toBe('Guest')
    expect(saved.state.water).toHaveLength(1)
  })

  it('upgrades Phase 1 data without losing records', () => {
    const { trainingDays: _a, sessionMinutes: _b, location: _c, availableEquipment: _d, limitations: _e, intensity: _f, ...oldProfile } = DEFAULT_PROFILE
    const water = [{ id: 'old', date: '2026-01-01', ml: 500 }]
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, state: { ...initial, profile: { ...oldProfile, name: 'Old', daysPerWeek: 3 }, water } }))
    openOwner(null)
    const s = useStore.getState()
    expect(s.water).toEqual(water)
    expect(s.profile!.name).toBe('Old')
    expect(s.profile!.trainingDays).toHaveLength(3)
    expect(s.profile!.intensity).toBe('moderate')
  })
})

describe('configuration safety', () => {
  it('accepts only public keys', () => {
    const url = 'https://abc.supabase.co'
    expect(readConfig(url, jwt('anon'))).not.toBeNull()
    expect(readConfig(url, 'sb_publishable_abc')).not.toBeNull()
    expect(readConfig(url, jwt('service_role'))).toBeNull()
    expect(readConfig(url, 'sb_secret_abc')).toBeNull()
  })
  it('treats missing or placeholder values as unconfigured', () => {
    expect(readConfig(undefined, undefined)).toBeNull()
    expect(readConfig('https://YOUR_PROJECT_REF.supabase.co', jwt('anon'))).toBeNull()
  })
})

describe('auth forms and media', () => {
  it('validates input', () => {
    expect(validateEmail('nope')).not.toBe('')
    expect(validateEmail('a@b.co')).toBe('')
    expect(validateNewPassword('short1')).not.toBe('')
    expect(validateNewPassword('longenough')).not.toBe('')
    expect(validateNewPassword('longenough1')).toBe('')
    expect(validateConfirm('abc', 'abd')).not.toBe('')
  })
  it('gives friendly errors', () => {
    expect(friendlyError({ message: 'Invalid login credentials' })).toMatch(/incorrect/)
    expect(friendlyError(new TypeError('Failed to fetch'))).toMatch(/connection/)
    expect(friendlyError({ status: 403, code: 'unknown', message: 'Aura-Up is invite-only. Ask the person who shared it with you to add your email.' })).toMatch(/invite-only/)
  })
  it('never offers a player without a real, non-rejected URL', () => {
    expect(videoViews(undefined)).toEqual([])
    expect(videoViews({ thumbnailUrl: 'https://x/t.jpg' })).toEqual([])
    expect(videoViews({ videoUrl: 'https://x/v.mp4', verification: 'rejected' })).toEqual([])
  })
})
