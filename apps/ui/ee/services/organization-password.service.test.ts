import type { User } from '@supabase/supabase-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { CLIENT_ADMIN, EMAILS, HAVRE, NORDLYS, organizationRow, organizationTables, STRANGER } from '@/ee/test/organization-world'
import { memoryDatabase, type MemoryDatabase, type MemoryTables } from '@/ee/test/memory-database'
import { withServiceRole } from '@/test/service-role'

const mocks = vi.hoisted(() => ({
    beyond: false,
    claimed: true,
    updateUserById: vi.fn(),
    signOut: vi.fn(),
}))
vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/ee/services/organization-reach.service', () => ({ reachesBeyondOrganization: async () => mocks.beyond }))
vi.mock('@/app/api/_services/email-sign-up.service', () => ({ claimPasswordAttempt: async () => mocks.claimed }))

const { passwordOfAccount, setOrganizationPassword, signInWithOrganizationPassword } = await import('./organization-password.service')

let db: MemoryDatabase

function world(overrides: MemoryTables = {}) {
    db = memoryDatabase(organizationTables({ organizations: [organizationRow({ password_sign_in: true }), organizationRow({ id: HAVRE, slug: 'havre' })], ...overrides }))
    Object.assign(db.client, { auth: { admin: { updateUserById: mocks.updateUserById, signOut: mocks.signOut } } })
    withServiceRole(db)
}

const account = (id: string, appMetadata: Record<string, unknown> = {}) => ({ id, email: EMAILS[id], is_anonymous: false, app_metadata: { provider: 'email', ...appMetadata } }) as unknown as User
const passwordOf = (organizationId: string) => ({ password_sign_in: true, password_organization_id: organizationId, password_set_at: '2026-12-29T12:00:00.000Z' })
const erased = () => db.calls.filter(call => call.table === 'rpc:erase_organization_passwords')

beforeEach(() => {
    vi.clearAllMocks()
    mocks.beyond = false
    mocks.claimed = true
    mocks.updateUserById.mockResolvedValue({ data: {}, error: null })
    mocks.signOut.mockResolvedValue({ error: null })
    world()
})

describe('who may hold a password of an organization', () => {
    it('is a client of an organization that allows passwords, with when it was set', async () => {
        expect(await passwordOfAccount(account(CLIENT_ADMIN), NORDLYS)).toEqual({ setAt: null })
        expect(await passwordOfAccount(account(CLIENT_ADMIN, passwordOf(NORDLYS)), NORDLYS)).toEqual({ setAt: '2026-12-29T12:00:00.000Z' })
    })

    it('is nobody where the organization does not allow them', async () => {
        world({ organizations: [organizationRow()] })
        expect(await passwordOfAccount(account(CLIENT_ADMIN), NORDLYS)).toBeNull()
    })

    it('is nobody outside the organization', async () => {
        expect(await passwordOfAccount(account(STRANGER), NORDLYS)).toBeNull()
    })

    it('is nobody who also works somewhere else', async () => {
        mocks.beyond = true
        expect(await passwordOfAccount(account(CLIENT_ADMIN), NORDLYS)).toBeNull()
    })
})

describe('setting a password', () => {
    it('writes it with the organization it belongs to, its flags first', async () => {
        const write = vi.fn(async () => {
            expect(mocks.updateUserById).toHaveBeenCalledTimes(1)
            return null
        })
        expect(await setOrganizationPassword(account(CLIENT_ADMIN), NORDLYS, 'northwind2027', write)).toBe('saved')
        expect(write).toHaveBeenCalledWith('northwind2027')
        expect(mocks.updateUserById).toHaveBeenCalledExactlyOnceWith(CLIENT_ADMIN, { app_metadata: { password_sign_in: true, password_organization_id: NORDLYS, password_set_at: expect.any(String) } })
    })

    it('says what Supabase refused, and puts back the flags it found', async () => {
        expect(await setOrganizationPassword(account(CLIENT_ADMIN), NORDLYS, 'northwind2027', async () => 'same')).toBe('same')
        expect(mocks.updateUserById).toHaveBeenLastCalledWith(CLIENT_ADMIN, { app_metadata: { password_sign_in: false, password_organization_id: null, password_set_at: null } })

        expect(await setOrganizationPassword(account(CLIENT_ADMIN, passwordOf(NORDLYS)), NORDLYS, 'northwind2027', async () => 'weak')).toBe('weak')
        expect(mocks.updateUserById).toHaveBeenLastCalledWith(CLIENT_ADMIN, { app_metadata: passwordOf(NORDLYS) })
    })

    it('puts back the flags when the write fails, and lets the failure through', async () => {
        await expect(setOrganizationPassword(account(CLIENT_ADMIN), NORDLYS, 'northwind2027', async () => Promise.reject(new Error('auth server down')))).rejects.toThrow('auth server down')
        expect(mocks.updateUserById).toHaveBeenLastCalledWith(CLIENT_ADMIN, { app_metadata: { password_sign_in: false, password_organization_id: null, password_set_at: null } })
    })

    it('refuses one too short, and where none may be held', async () => {
        const write = vi.fn(async () => null)
        expect(await setOrganizationPassword(account(CLIENT_ADMIN), NORDLYS, 'short', write)).toBe('invalid')
        expect(await setOrganizationPassword(account(STRANGER), NORDLYS, 'northwind2027', write)).toBe('unavailable')
        expect(write).not.toHaveBeenCalled()
        expect(mocks.updateUserById).not.toHaveBeenCalled()
    })
})

describe('signing in with a password', () => {
    const ask = { organizationId: NORDLYS, email: EMAILS[CLIENT_ADMIN], ip: '203.0.113.7' }
    const granted = (user: User) => async () => ({ user, accessToken: 'token' })

    it('opens the session of a password the organization gave', async () => {
        expect(await signInWithOrganizationPassword(ask, granted(account(CLIENT_ADMIN, passwordOf(NORDLYS))))).toBe('signed_in')
        expect(mocks.signOut).not.toHaveBeenCalled()
    })

    it('is refused once too many were tried, before asking Supabase', async () => {
        mocks.claimed = false
        const grant = vi.fn()
        expect(await signInWithOrganizationPassword(ask, grant)).toBe('too_many')
        expect(grant).not.toHaveBeenCalled()
    })

    it('is wrong when Supabase refuses it, too many when Supabase is out of breath', async () => {
        expect(await signInWithOrganizationPassword(ask, async () => null)).toBe('wrong')
        expect(await signInWithOrganizationPassword(ask, async () => 'throttled')).toBe('too_many')
    })

    it('closes the session and erases the password of a client who now works elsewhere', async () => {
        mocks.beyond = true
        expect(await signInWithOrganizationPassword(ask, granted(account(CLIENT_ADMIN, passwordOf(NORDLYS))))).toBe('wrong')
        expect(mocks.signOut).toHaveBeenCalledWith('token', 'local')
        expect(erased()).toHaveLength(1)
    })

    it('closes the session of a password another organization or an admin gave, and leaves it', async () => {
        expect(await signInWithOrganizationPassword(ask, granted(account(CLIENT_ADMIN, passwordOf(HAVRE))))).toBe('wrong')
        expect(await signInWithOrganizationPassword(ask, granted(account(CLIENT_ADMIN, { password_sign_in: true })))).toBe('wrong')
        expect(mocks.signOut).toHaveBeenCalledTimes(2)
        expect(erased()).toHaveLength(0)
    })
})
