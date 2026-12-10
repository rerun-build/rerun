import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeSupabase, writeMethodOf, type FakeSupabase } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'

const mocks = vi.hoisted(() => ({ getServerSession: vi.fn() }))
const RECIPIENT = vi.hoisted(() => 'user-recipient')

vi.mock('@/supabase/session/getServerSession', () => ({ getServerSession: mocks.getServerSession, getSessionWorkspace: mocks.getServerSession }))
vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
// The signature itself is tested with the token module: here a token is either the good one or not.
vi.mock('@rerun/cloud/email', () => ({ verifyUnsubscribeToken: (token: string) => (token === `token-of-${RECIPIENT}` ? { userId: RECIPIENT, scope: null } : null) }))

const { updateNotificationPrefsAction, updateNotificationPrefsByTokenAction } = await import('./notifications.actions')

const SIGNED_IN = 'user-signed-in'
const WORKSPACE = 7
const signedIn = { user: { id: SIGNED_IN, workspace_id: WORKSPACE }, workspace: { id: WORKSPACE }, session: { email: 'ada@acme.io' }, membership: { role: 'member', box_scope: 'all', organization_staff: false } }

let db: FakeSupabase

beforeEach(() => {
    vi.clearAllMocks()
    db = fakeSupabase((table, calls) => {
        if (writeMethodOf(calls)) return undefined
        if (table === 'users') return { data: { email_notification_prefs: { sound: true, categories: { billing: true, product: true } } } }
        if (table === 'workspace_members' && !calls.some(call => call.method === 'maybeSingle'))
            return {
                data: [
                    { workspace_id: 7, notification_prefs: { version: 2, scope: 'nothing', email: true } },
                    { workspace_id: 9, notification_prefs: null },
                ],
            }
        return undefined
    })
    withServiceRole(db)
    mocks.getServerSession.mockResolvedValue(signedIn)
})

afterEach(() => vi.unstubAllEnvs())

describe('updateNotificationPrefsByTokenAction', () => {
    it('writes the merged preferences of the token user only, whoever is signed in', async () => {
        await expect(updateNotificationPrefsByTokenAction(`token-of-${RECIPIENT}`, { categories: { product: false } })).resolves.toEqual({ ok: true })

        const reads = db.chainsOn('users').filter(chain => !writeMethodOf(chain))
        expect(reads[0]).toContainEqual({ table: 'users', method: 'eq', args: ['id', RECIPIENT] })
        const [write] = db.writes('users')
        expect(write.filters.map(call => call.args)).toEqual([['id', RECIPIENT]])
        expect(write.payload).toMatchObject({ email_notification_prefs: { sound: true, categories: { billing: true, product: false } } })
        expect(mocks.getServerSession).not.toHaveBeenCalled()
    })

    it('turns the run email off on the account and in every workspace set apart', async () => {
        await expect(updateNotificationPrefsByTokenAction(`token-of-${RECIPIENT}`, { email: false })).resolves.toEqual({ ok: true })

        expect(db.writes('users')[0].payload).toMatchObject({ email_notification_prefs: { email: false } })
        const [member, ...others] = db.writes('workspace_members')
        expect(others).toEqual([])
        expect(member.filters.map(call => call.args)).toEqual([
            ['user_id', RECIPIENT],
            ['workspace_id', 7],
        ])
        expect(member.payload).toMatchObject({ notification_prefs: { scope: 'nothing', email: false } })
    })

    it('refuses a tampered token without writing', async () => {
        const token = `token-of-${RECIPIENT}`

        await expect(updateNotificationPrefsByTokenAction(`${token}x`, { sound: false })).resolves.toEqual({ ok: false, error: 'Invalid or expired link', code: 'linkInvalidOrExpired' })
        expect(db.writes('users')).toHaveLength(0)
    })

    it('refuses a patch that does not match the preferences schema', async () => {
        await expect(updateNotificationPrefsByTokenAction(`token-of-${RECIPIENT}`, { sound: 'loud' } as never)).resolves.toEqual({ ok: false, error: 'Invalid preferences', code: 'invalidPreferences' })
        expect(db.writes('users')).toHaveLength(0)
    })
})

describe('updateNotificationPrefsAction', () => {
    it('writes the preferences of the signed-in user in the open workspace', async () => {
        await expect(updateNotificationPrefsAction({ sound: false })).resolves.toEqual({ ok: true })

        const [write] = db.writes('workspace_members')
        expect(write.filters.map(call => call.args)).toEqual([
            ['user_id', SIGNED_IN],
            ['workspace_id', WORKSPACE],
        ])
        expect(write.payload).toMatchObject({ notification_prefs: { sound: false } })
        expect(db.writes('users')).toHaveLength(0)
    })

    it('keeps the account emails on the account', async () => {
        await expect(updateNotificationPrefsAction({ categories: { billing: false } })).resolves.toEqual({ ok: true })

        const [write] = db.writes('users')
        expect(write.filters.map(call => call.args)).toEqual([['id', SIGNED_IN]])
        expect(write.payload).toMatchObject({ email_notification_prefs: { categories: { billing: false, product: true } } })
        expect(db.writes('workspace_members')).toHaveLength(0)
    })

    it('refuses a visitor who is not signed in', async () => {
        mocks.getServerSession.mockResolvedValue({ user: null })

        await expect(updateNotificationPrefsAction({ sound: false })).resolves.toEqual({ ok: false, error: 'Not authenticated', code: 'notAuthenticated' })
        expect(db.writes('users')).toHaveLength(0)
        expect(db.writes('workspace_members')).toHaveLength(0)
    })

    it('refuses an invalid patch before reading the session', async () => {
        await expect(updateNotificationPrefsAction({ scope: 'loud' } as never)).resolves.toEqual({ ok: false, error: 'Invalid preferences', code: 'invalidPreferences' })
        expect(mocks.getServerSession).not.toHaveBeenCalled()
    })
})
