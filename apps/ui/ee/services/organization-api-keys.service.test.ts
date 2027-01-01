import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ADMIN, HAVRE, NORDLYS, organizationContext, organizationWorld, OWNER, RIVAL, type OrganizationWorld } from '@/ee/test/organization-world'
import { hashApiKey, MAX_ACTIVE_KEYS } from '@/lib/mcp/api-keys'
import { forgetStamps } from '@/lib/server/stamp-memory'
import { withServiceRole } from '@/test/service-role'

const mocks = vi.hoisted(() => ({ enabled: true }))
vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/supabase/session/getServerSession', () => ({ getSessionIdentity: vi.fn() }))
vi.mock('@rerun/cloud/organizations', () => ({
    get ORGANIZATIONS_ENABLED() {
        return mocks.enabled
    },
}))
vi.mock('@rerun/cloud/illustrations', () => ({ ILLUSTRATION_ENTRIES: [] }))
vi.mock('@rerun/cloud/email', () => ({ EMAIL_DELIVERY: true, sendWorkspaceInviteEmail: vi.fn(), BANNER_WARM_BACKGROUND_MS: 0, emailBoardBanner: vi.fn() }))
vi.mock('next/server', () => ({ after: (task: () => unknown) => void task() }))

const { authenticateOrganizationApiKey, createOrganizationApiKey, listOrganizationApiKeys, revokeOrganizationApiKey, revokeOrganizationApiKeysOf } = await import('./organization-api-keys.service')

let world: OrganizationWorld
const owner = () => organizationContext(world)
const admin = () => organizationContext(world, { role: 'admin', userId: ADMIN })
const keys = () => world.rows('organization_api_keys')
const DAY = 86_400_000

function keyRow(key: string, overrides: Record<string, unknown> = {}) {
    return { id: `id-${key}`, organization_id: NORDLYS, name: key, key_prefix: key.slice(0, 12), key_hash: hashApiKey(key), access: 'write', origin: null, client_name: null, created_by: OWNER, created_at: '2026-12-01T00:00:00.000Z', expires_at: null, revoked_at: null, last_used_at: null, ...overrides }
}

beforeEach(() => {
    vi.clearAllMocks()
    forgetStamps()
    mocks.enabled = true
    world = organizationWorld()
    withServiceRole(world)
})

describe('createOrganizationApiKey', () => {
    it('answers the whole key once and keeps only its hash', async () => {
        const { key, id } = await createOrganizationApiKey(owner(), { name: ' Zapier ', access: 'read', expiresInDays: null })
        expect(key).toMatch(/^rko_/)
        expect(keys()).toEqual([expect.objectContaining({ id, organization_id: NORDLYS, name: 'Zapier', access: 'read', created_by: OWNER, key_hash: hashApiKey(key), expires_at: null })])
        expect(JSON.stringify(keys())).not.toContain(key)
        expect(key.startsWith(keys()[0].key_prefix as string)).toBe(true)
    })

    it('ends on the day it is given', async () => {
        await createOrganizationApiKey(owner(), { name: 'CI', access: 'write', expiresInDays: 30 })
        expect(Date.parse(keys()[0].expires_at as string) - Date.now()).toBeGreaterThan(29 * DAY)
    })

    it('is an owner’s to create', async () => {
        await expect(createOrganizationApiKey(admin(), { name: 'Mine', access: 'write', expiresInDays: null })).rejects.toMatchObject({ code: 'organizationOwnerOnly' })
        expect(keys()).toEqual([])
    })

    it.each([
        [{ name: '   ', access: 'write', expiresInDays: null }, 'keyNameRequired'],
        [{ name: 'x', access: 'write', expiresInDays: 0 }, 'invalidRequest'],
        [{ name: 'x', access: 'write', expiresInDays: 366 }, 'invalidRequest'],
        [{ name: 'x', access: 'write', expiresInDays: 1.5 }, 'invalidRequest'],
    ] as const)('refuses %o', async (input, code) => {
        await expect(createOrganizationApiKey(owner(), input)).rejects.toMatchObject({ code })
        expect(keys()).toEqual([])
    })

    it('stops at the most keys an organization may have active, revoked ones aside', async () => {
        world.tables.organization_api_keys = [
            ...Array.from({ length: MAX_ACTIVE_KEYS }, (_, index) => keyRow(`rko_active${index}`)),
            keyRow('rko_revoked', { revoked_at: '2026-12-01T00:00:00.000Z' }),
            keyRow('rko_other', { organization_id: HAVRE, created_by: RIVAL }),
        ]
        await expect(createOrganizationApiKey(owner(), { name: 'One more', access: 'write', expiresInDays: null })).rejects.toMatchObject({ code: 'tooManyOrganizationKeys' })
        world.tables.organization_api_keys.splice(0, 1)
        await expect(createOrganizationApiKey(owner(), { name: 'One more', access: 'write', expiresInDays: null })).resolves.toMatchObject({ key: expect.stringMatching(/^rko_/) })
    })
})

describe('where a key comes from', () => {
    it('is written with it, with the AI app that signed in', async () => {
        await createOrganizationApiKey(owner(), { name: 'CI', access: 'read', expiresInDays: null })
        await createOrganizationApiKey(owner(), { name: 'Claude', access: 'write', expiresInDays: null }, { origin: 'mcp', clientName: 'Claude' })
        expect(keys().map(({ origin, client_name }) => ({ origin, client_name }))).toEqual([
            { origin: 'console', client_name: null },
            { origin: 'mcp', client_name: 'Claude' },
        ])
    })

    it('is listed, and says nothing for a key made before it was known', async () => {
        world.tables.organization_api_keys = [keyRow('rko_app', { origin: 'mcp', client_name: 'Claude', created_at: '2026-12-02T00:00:00.000Z' }), keyRow('rko_old')]
        expect((await listOrganizationApiKeys(owner())).map(({ origin, clientName }) => ({ origin, clientName }))).toEqual([
            { origin: 'mcp', clientName: 'Claude' },
            { origin: null, clientName: null },
        ])
    })
})

describe('listing and revoking', () => {
    it('lists the keys still in use of the organization, newest first, with who made them', async () => {
        world.tables.organization_api_keys = [
            keyRow('rko_old', { created_at: '2026-11-01T00:00:00.000Z' }),
            keyRow('rko_new', { created_at: '2026-11-20T00:00:00.000Z', access: 'read' }),
            keyRow('rko_expired', { expires_at: '2020-01-01T00:00:00.000Z' }),
            keyRow('rko_revoked', { revoked_at: '2026-11-02T00:00:00.000Z' }),
            keyRow('rko_other', { organization_id: HAVRE, created_by: RIVAL }),
        ]
        const listed = await listOrganizationApiKeys(owner())
        expect(listed.map(key => key.name)).toEqual(['rko_new', 'rko_old'])
        expect(listed[0]).toMatchObject({ access: 'read', createdBy: { userId: OWNER, email: 'owner@nordlys.test' } })
    })

    it('revokes a key of its own organization only, and once', async () => {
        world.tables.organization_api_keys = [keyRow('rko_mine'), keyRow('rko_other', { organization_id: HAVRE, created_by: RIVAL })]
        await expect(revokeOrganizationApiKey(admin(), 'id-rko_mine')).rejects.toMatchObject({ code: 'organizationOwnerOnly' })
        await expect(revokeOrganizationApiKey(owner(), 'id-rko_other')).rejects.toMatchObject({ code: 'keyNotFound' })
        await revokeOrganizationApiKey(owner(), 'id-rko_mine')
        expect(keys()[0].revoked_at).toEqual(expect.any(String))
        await expect(revokeOrganizationApiKey(owner(), 'id-rko_mine')).rejects.toMatchObject({ code: 'keyNotFound' })
        expect(keys()[1].revoked_at).toBeNull()
    })

    it('revokes every key a person made in that organization', async () => {
        world.tables.organization_api_keys = [keyRow('rko_a'), keyRow('rko_b', { created_by: ADMIN }), keyRow('rko_c')]
        await revokeOrganizationApiKeysOf(world.client, NORDLYS, OWNER)
        expect(keys().map(key => key.revoked_at !== null)).toEqual([true, false, true])
    })
})

describe('authenticateOrganizationApiKey', () => {
    it('opens the organization with its author’s role as it stands now', async () => {
        world.tables.organization_api_keys = [keyRow('rko_owner'), keyRow('rko_admin', { created_by: ADMIN, access: 'read' })]
        await expect(authenticateOrganizationApiKey('rko_owner')).resolves.toMatchObject({ key: { id: 'id-rko_owner', access: 'write' }, ctx: { role: 'owner', userId: OWNER, organization: { id: NORDLYS } } })
        world.rows('organization_members').find(row => row.user_id === OWNER)!.role = 'admin'
        await expect(authenticateOrganizationApiKey('rko_owner')).resolves.toMatchObject({ ctx: { role: 'admin' } })
        await expect(authenticateOrganizationApiKey('rko_admin')).resolves.toMatchObject({ key: { access: 'read' }, ctx: { role: 'admin', userId: ADMIN } })
    })

    it('stamps when a key was last used, not on every call', async () => {
        world.tables.organization_api_keys = [keyRow('rko_owner')]
        await authenticateOrganizationApiKey('rko_owner')
        await authenticateOrganizationApiKey('rko_owner')
        await vi.waitFor(() => expect(keys()[0].last_used_at).toEqual(expect.any(String)))
        expect(world.writes('organization_api_keys')).toHaveLength(1)
    })

    it.each([
        ['a workspace key', 'rk_owner', {}],
        ['an unknown key', 'rko_unknown', {}],
        ['a revoked key', 'rko_owner', { revoked_at: '2026-12-01T00:00:00.000Z' }],
        ['an expired key', 'rko_owner', { expires_at: '2020-01-01T00:00:00.000Z' }],
        ['a key with no author left', 'rko_owner', { created_by: null }],
        ['a key whose author left the team', 'rko_owner', { created_by: '00000000-0000-4000-8000-0000000a0009' }],
        ['a key of an access it does not know', 'rko_owner', { access: 'admin' }],
    ])('opens nothing with %s', async (_, token, overrides) => {
        world.tables.organization_api_keys = [keyRow('rko_owner', overrides), keyRow('rk_owner', { key_hash: hashApiKey('rk_owner') })]
        await expect(authenticateOrganizationApiKey(token)).resolves.toBeNull()
    })

    it('opens nothing where organizations are off', async () => {
        world.tables.organization_api_keys = [keyRow('rko_owner')]
        mocks.enabled = false
        await expect(authenticateOrganizationApiKey('rko_owner')).resolves.toBeNull()
    })
})
