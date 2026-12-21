import { describe, expect, it } from 'vitest'
import { HOOK_URI, appOrigin, friendsOnlyProblem, planAuthConfig } from '../scripts/hosted/auth-config.mjs'

const APP = 'https://aura-up.pages.dev'
const SMTP = { SMTP_HOST: 'smtp.example.test', SMTP_PORT: '587', SMTP_USER: 'user', SMTP_PASS: 'synthetic-pass', SMTP_ADMIN_EMAIL: 'no-reply@example.test' }

describe('hosted auth settings plan', () => {
  it('points the site at the app, keeps existing redirect entries and switches on the friends-only hook', () => {
    const { patch, changes } = planAuthConfig({ site_url: 'http://localhost:3000', uri_allow_list: 'https://other.example.test/**' }, { APP_URL: `${APP}/` })
    expect(patch).toEqual({
      site_url: APP,
      uri_allow_list: `https://other.example.test/**,${APP},${APP}/**`,
      hook_before_user_created_enabled: true,
      hook_before_user_created_uri: HOOK_URI,
    })
    expect(changes).toHaveLength(4)
  })

  it('sends nothing when the project already matches', () => {
    const current = { site_url: APP, uri_allow_list: `${APP},${APP}/**`, hook_before_user_created_enabled: true, hook_before_user_created_uri: HOOK_URI, smtp_host: 'smtp.example.test' }
    expect(planAuthConfig(current, { APP_URL: APP }).patch).toEqual({})
  })

  it('sets custom SMTP only on a project without one, raises the email limit and never prints the password', () => {
    const fresh = planAuthConfig({ rate_limit_email_sent: 2 }, { APP_URL: APP, ...SMTP })
    expect(fresh.patch).toMatchObject({ smtp_host: 'smtp.example.test', smtp_pass: 'synthetic-pass', smtp_sender_name: 'Aura-Up', rate_limit_email_sent: 30 })
    expect(fresh.changes.join('\n')).not.toContain('synthetic-pass')
    expect(fresh.changes).toContain('smtp_pass: (secret set)')

    const existing = planAuthConfig({ smtp_host: 'smtp.dashboard.test' }, { APP_URL: APP, ...SMTP })
    expect(existing.patch).not.toHaveProperty('smtp_host')
    expect(existing.patch).not.toHaveProperty('smtp_pass')
    expect(existing.notes.join()).toMatch(/left unchanged/)
  })

  it('warns that friends get no confirmation email without custom SMTP', () => {
    expect(planAuthConfig({}, { APP_URL: APP }).notes.join()).toMatch(/will not get their confirmation email/)
  })

  it('never touches confirmation, sign-up or JWT settings', () => {
    const { patch } = planAuthConfig({ mailer_autoconfirm: true, disable_signup: false, jwt_exp: 3600 }, { APP_URL: APP, ...SMTP })
    for (const key of ['mailer_autoconfirm', 'disable_signup', 'jwt_exp', 'external_email_enabled']) expect(patch).not.toHaveProperty(key)
  })

  it('leaves the hook alone when FRIENDS_ONLY=false', () => {
    const plan = planAuthConfig({}, { APP_URL: APP, FRIENDS_ONLY: 'false' })
    expect(plan.patch).not.toHaveProperty('hook_before_user_created_enabled')
    expect(plan.notes.join()).toMatch(/Anyone with the link/)
  })

  it('accepts only an https origin', () => {
    expect(appOrigin('https://aura-up.pages.dev/')).toBe(APP)
    for (const bad of ['http://aura-up.pages.dev', 'https://aura-up.pages.dev/app', 'https://u:p@aura-up.pages.dev', 'https://aura-up.pages.dev/?x=1', '', 'aura-up.pages.dev']) {
      expect(() => appOrigin(bad)).toThrow(/APP_URL/)
    }
  })

  it('fails the deploy when the hook does not read back as on after applying', () => {
    const env = { APP_URL: 'https://aura-up.pages.dev' }
    expect(friendsOnlyProblem({ hook_before_user_created_enabled: true, hook_before_user_created_uri: HOOK_URI }, env)).toBe('')
    expect(friendsOnlyProblem({ hook_before_user_created_enabled: false, hook_before_user_created_uri: HOOK_URI }, env)).toMatch(/not switched on/)
    expect(friendsOnlyProblem({}, env)).toMatch(/not switched on/)
    expect(friendsOnlyProblem({ hook_before_user_created_enabled: true, hook_before_user_created_uri: 'pg-functions://postgres/public/other' }, env)).toMatch(/points at/)
    expect(friendsOnlyProblem(null, env)).toMatch(/not switched on/)
    expect(friendsOnlyProblem({}, { ...env, FRIENDS_ONLY: 'false' })).toBe('')
  })
})
