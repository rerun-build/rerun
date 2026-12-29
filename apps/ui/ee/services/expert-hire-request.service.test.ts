import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ADMIN, NORDLYS, organizationTables, organizationWorld, OWNER, RIVAL, type OrganizationWorld } from '@/ee/test/organization-world'
import type { MemoryRow } from '@/ee/test/memory-database'
import { withServiceRole } from '@/test/service-role'

const mocks = vi.hoisted(() => ({ send: vi.fn() }))
vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/app/api/_services/email.service', () => ({ sendExpertHireRequestEmail: mocks.send, sendOrganizationBillingEmail: vi.fn() }))
vi.mock('@/ee/lib/billing/stripe', () => ({ stripe: {} }))

const { emailExpertHireRequest, HOURLY_EMAILS_PER_EXPERT } = await import('./expert-hire-request.service')

// `.test` is a reserved domain, which no email is ever sent to.
const INBOXES = { [OWNER]: 'owner@nordlys.io', [ADMIN]: 'admin@nordlys.io', [RIVAL]: 'owner@havre.io' }
const EXPERT = 'expert-1'
const SENT_AT = '2026-12-29T10:00:00.000Z'

const hireRequest = (id: string, overrides: MemoryRow = {}): MemoryRow => ({ id, expert_id: EXPERT, name: 'Grace Hopper', email: 'grace@acme.com', company_url: null, message: 'Can you help us?', created_at: SENT_AT, ...overrides })

function open({ expert = {}, requests = [hireRequest('request-1')], inboxes = INBOXES }: { expert?: MemoryRow; requests?: MemoryRow[]; inboxes?: Record<string, string> } = {}): OrganizationWorld {
    const world = organizationWorld({ ...organizationTables(), experts: [{ id: EXPERT, name: 'Studio Nova', organization_id: NORDLYS, ...expert }], expert_hire_requests: requests }, undefined, inboxes)
    withServiceRole(world)
    return world
}

beforeEach(() => {
    vi.clearAllMocks()
    mocks.send.mockResolvedValue({ ok: true, id: 'email_1' })
    open()
})

describe('a request sent from the profile of an expert', () => {
    it('reaches the owners of its organization, and nobody else', async () => {
        expect(await emailExpertHireRequest('request-1')).toBe('sent')
        expect(mocks.send).toHaveBeenCalledTimes(1)
        expect(mocks.send).toHaveBeenCalledWith(expect.objectContaining({ to: 'owner@nordlys.io', expertName: 'Studio Nova', visitorName: 'Grace Hopper', visitorEmail: 'grace@acme.com', message: 'Can you help us?', locale: 'en' }))
    })

    it('writes to an owner in their language', async () => {
        open().rows('users').find(row => row.id === OWNER)!.locale = 'fr'
        await emailExpertHireRequest('request-1')
        expect(mocks.send).toHaveBeenCalledWith(expect.objectContaining({ locale: 'fr' }))
    })

    it('keeps the name on one line, since it goes in the subject', async () => {
        open({ requests: [hireRequest('request-1', { name: `Grace\n${'x'.repeat(200)}` })] })
        await emailExpertHireRequest('request-1')
        const [{ visitorName }] = mocks.send.mock.calls[0]
        expect(visitorName).toHaveLength(80)
        expect(visitorName).not.toContain('\n')
    })

    it('stops writing past the hourly limit of the profile', async () => {
        const others = (count: number, overrides: MemoryRow = {}) => Array.from({ length: count }, (_, index) => hireRequest(`other-${index}`, { created_at: '2026-12-29T09:30:00.000Z', ...overrides }))

        open({ requests: [hireRequest('request-1'), ...others(HOURLY_EMAILS_PER_EXPERT)] })
        expect(await emailExpertHireRequest('request-1')).toBe('limited')
        expect(mocks.send).not.toHaveBeenCalled()

        open({ requests: [hireRequest('request-1'), ...others(HOURLY_EMAILS_PER_EXPERT - 1)] })
        expect(await emailExpertHireRequest('request-1')).toBe('sent')

        open({ requests: [hireRequest('request-1'), ...others(HOURLY_EMAILS_PER_EXPERT, { expert_id: 'expert-2' })] })
        expect(await emailExpertHireRequest('request-1')).toBe('sent')

        open({ requests: [hireRequest('request-1'), ...others(HOURLY_EMAILS_PER_EXPERT, { created_at: '2026-12-29T08:59:00.000Z' })] })
        expect(await emailExpertHireRequest('request-1')).toBe('sent')
    })

    it('says why nothing was sent', async () => {
        expect(await emailExpertHireRequest('request-9')).toBe('missing')

        open({ expert: { organization_id: null } })
        expect(await emailExpertHireRequest('request-1')).toBe('unlinked')
        expect(mocks.send).not.toHaveBeenCalled()

        open({ inboxes: { ...INBOXES, [OWNER]: 'owner@nordlys.test' } })
        expect(await emailExpertHireRequest('request-1')).toBe('unreachable')
        expect(mocks.send).not.toHaveBeenCalled()

        open()
        mocks.send.mockResolvedValue({ ok: false, error: 'refused' })
        expect(await emailExpertHireRequest('request-1')).toBe('failed')
    })
})
