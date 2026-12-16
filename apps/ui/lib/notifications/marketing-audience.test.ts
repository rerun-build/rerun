import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeSupabase } from '@/test/supabase-fake'

vi.mock('@rerun/cloud/senders', () => ({ TEAM_EMAIL_DOMAINS: ['rerun.build', 'team.example'] }))

const { isInactive, isTeamAddress, lastActiveAt, marketingRefusal } = await import('./marketing-audience')

const NOW = new Date('2026-12-14T12:00:00Z')
const DAY = 24 * 60 * 60_000
const ago = (ms: number) => new Date(NOW.getTime() - ms)

describe('isTeamAddress', () => {
    it.each([
        ['ada@rerun.build', true],
        ['Grace@Rerun.Build', true],
        ['someone@eu.team.example', true],
        ['someone@notrerun.build', false],
        ['customer@gmail.com', false],
    ])('%s is a team address: %s', (email, expected) => {
        expect(isTeamAddress(email)).toBe(expected)
    })
})

describe('lastActiveAt and isInactive', () => {
    it('reads the latest sign of life, web or phone, and the signup as a last resort', () => {
        expect(lastActiveAt({ lastSeenAt: ago(40 * DAY), lastWebDay: null, lastAppDay: ago(2 * DAY), signedUpAt: ago(90 * DAY) })).toEqual(ago(2 * DAY))
        expect(lastActiveAt({ lastSeenAt: null, lastWebDay: ago(DAY), lastAppDay: null, signedUpAt: ago(90 * DAY) })).toEqual(ago(DAY))
        expect(lastActiveAt({ lastSeenAt: null, lastWebDay: null, lastAppDay: null, signedUpAt: ago(3 * DAY) })).toEqual(ago(3 * DAY))
        expect(lastActiveAt({ lastSeenAt: null, lastWebDay: null, lastAppDay: null, signedUpAt: null })).toBeNull()
    })

    it('calls inactive someone unseen for more than 30 days, or never seen', () => {
        expect(isInactive(ago(29 * DAY), NOW)).toBe(false)
        expect(isInactive(ago(31 * DAY), NOW)).toBe(true)
        expect(isInactive(null, NOW)).toBe(true)
    })
})

describe('marketingRefusal', () => {
    let tables: Record<string, unknown>
    let email: string
    const client = () => {
        const db = fakeSupabase(table => ({ data: tables[table] ?? null }))
        db.client.auth = { admin: { getUserById: async () => ({ data: { user: { email } }, error: null }) } } as never
        return db.client
    }

    beforeEach(() => {
        email = 'customer@gmail.com'
        tables = { user_presence: { last_seen_at: ago(2 * DAY).toISOString() }, user_active_days: [], app_build_days: [], users: { signed_up_at: ago(60 * DAY).toISOString() } }
    })

    it('lets an active customer through', async () => {
        expect(await marketingRefusal(client(), 'user-1', NOW)).toBeNull()
    })

    it('refuses the team, and the inactive', async () => {
        email = 'ada@rerun.build'
        expect(await marketingRefusal(client(), 'user-1', NOW)).toBe('team_account')

        email = 'customer@gmail.com'
        tables.user_presence = { last_seen_at: ago(45 * DAY).toISOString() }
        expect(await marketingRefusal(client(), 'user-1', NOW)).toBe('inactive')

        tables.app_build_days = [{ day: ago(DAY).toISOString().slice(0, 10) }]
        expect(await marketingRefusal(client(), 'user-1', NOW)).toBeNull()
    })

    it('lets through a customer of the web app whose tab is closed: its presence is gone, its days stay', async () => {
        tables.user_presence = null
        expect(await marketingRefusal(client(), 'user-1', NOW)).toBe('inactive')

        tables.user_active_days = [{ day: ago(DAY).toISOString().slice(0, 10) }]
        expect(await marketingRefusal(client(), 'user-1', NOW)).toBeNull()
    })
})
