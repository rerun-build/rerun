import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ADMIN, AGENCY_HOME, CLIENT, OWNER, memberRow, organizationWorld, type OrganizationWorld } from '@/ee/test/organization-world'

const mocks = vi.hoisted(() => ({ client: null as unknown, recordAudit: vi.fn(async () => {}) }))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => mocks.client }))
vi.mock('@/supabase/session/getServerSession', () => ({ getSessionIdentity: vi.fn() }))
vi.mock('@rerun/cloud/email', () => ({ EMAIL_DELIVERY: false, sendWorkspaceInviteEmail: vi.fn(), BANNER_WARM_BACKGROUND_MS: 0, emailBoardBanner: vi.fn() }))
vi.mock('next/server', () => ({ after: vi.fn() }))
vi.mock('@/app/api/_services/remote-computers.service', () => ({ revokeMemberComputers: vi.fn(async () => {}) }))
vi.mock('@/app/api/_services/audit.service', () => ({ recordAudit: mocks.recordAudit }))

const { changeMemberRole, removeMember } = await import('./members.service')

let world: OrganizationWorld
const BY = { kind: 'member', userId: OWNER } as const

beforeEach(() => {
    vi.clearAllMocks()
    world = organizationWorld()
    mocks.client = world.client
})

describe('the audit log of the members', () => {
    it('keeps a role change, from and to, signed by who made it', async () => {
        await expect(changeMemberRole(world.client, AGENCY_HOME, ADMIN, 'admin', BY)).resolves.toEqual({ ok: true })
        expect(mocks.recordAudit).toHaveBeenCalledExactlyOnceWith(AGENCY_HOME, BY, expect.objectContaining({ action: 'roleChanged', before: 'Member', after: 'Admin' }))
    })

    it('writes nothing for a role that does not change, nor for one refused', async () => {
        await changeMemberRole(world.client, AGENCY_HOME, OWNER, 'admin', BY)
        await changeMemberRole(world.client, AGENCY_HOME, 'nobody', 'admin', BY)
        expect(mocks.recordAudit).not.toHaveBeenCalled()
    })

    it('keeps a member removed', async () => {
        // A member who has another workspace to go to, so they can leave this one.
        world = organizationWorld({ workspace_members: [memberRow(OWNER, AGENCY_HOME), memberRow(ADMIN, AGENCY_HOME, { role: 'member' }), memberRow(ADMIN, CLIENT, { role: 'member' })] })
        mocks.client = world.client
        await expect(removeMember(world.client, AGENCY_HOME, ADMIN, { openOne: false, by: BY })).resolves.toEqual({ ok: true })
        expect(mocks.recordAudit).toHaveBeenCalledWith(AGENCY_HOME, BY, expect.objectContaining({ action: 'memberRemoved', target: expect.any(String) }))
    })
})
