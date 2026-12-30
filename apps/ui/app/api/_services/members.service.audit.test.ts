import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ADMIN, AGENCY_HOME, CLIENT, OWNER, memberRow, organizationWorld, type OrganizationWorld } from '@/ee/test/organization-world'
import { withServiceRole } from '@/test/service-role'

const mocks = vi.hoisted(() => ({ recordAudit: vi.fn(async () => {}) }))
vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/supabase/session/getServerSession', () => ({ getSessionIdentity: vi.fn() }))
vi.mock('@rerun/cloud/email', () => ({ EMAIL_DELIVERY: false, sendWorkspaceInviteEmail: vi.fn(), BANNER_WARM_BACKGROUND_MS: 0, emailBoardBanner: vi.fn() }))
vi.mock('next/server', () => ({ after: vi.fn() }))
vi.mock('@/app/api/_services/remote-computers.service', () => ({ revokeMemberComputers: vi.fn(async () => {}) }))
vi.mock('@/app/api/_services/health-data.service', () => ({ forgetMemberHealthData: vi.fn(async () => {}) }))
vi.mock('@/app/api/_services/audit.service', () => ({ recordAudit: mocks.recordAudit }))

const { removeMember } = await import('./members.service')

let world: OrganizationWorld
const BY = { kind: 'member', userId: OWNER } as const

beforeEach(() => {
    vi.clearAllMocks()
    world = organizationWorld()
    withServiceRole(world)
})

describe('the audit log of the members', () => {
    it('keeps a member removed', async () => {
        // A member who has another workspace to go to, so they can leave this one.
        world = organizationWorld({ workspace_members: [memberRow(OWNER, AGENCY_HOME), memberRow(ADMIN, AGENCY_HOME, { role: 'member' }), memberRow(ADMIN, CLIENT, { role: 'member' })] })
        withServiceRole(world)
        await expect(removeMember(world.client, AGENCY_HOME, ADMIN, { openOne: false, by: BY })).resolves.toEqual({ ok: true })
        expect(mocks.recordAudit).toHaveBeenCalledWith(AGENCY_HOME, BY, expect.objectContaining({ action: 'memberRemoved', target: expect.any(String) }))
    })
})
