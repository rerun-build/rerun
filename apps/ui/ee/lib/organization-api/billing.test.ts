import { beforeEach, describe, expect, it, vi } from 'vitest'

import { organizationContext, organizationWorld } from '@/ee/test/organization-world'
import { AppError } from '@/lib/i18n/action-error'
import { apiFailureOf } from './errors'
import type { OrganizationApiCall } from './handlers'

const mocks = vi.hoisted(() => ({ load: vi.fn(), quote: vi.fn(), set: vi.fn(), save: vi.fn() }))
vi.mock('@/ee/services/organization-billing.service', () => ({ loadOrganizationBilling: mocks.load }))
vi.mock('@/ee/services/organization-seats.service', () => ({ quoteSeats: mocks.quote, setPaidSeats: mocks.set }))
vi.mock('@/ee/services/organization-auto-top-up.service', () => ({ saveAutoTopUp: mocks.save, assertRoomForWorkspace: vi.fn(), settlePlacesLater: vi.fn() }))
vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/app/api/_services/audit.service', () => ({ recordAudit: vi.fn(), withAuditCall: (_call: unknown, run: () => Promise<unknown>) => run() }))

const { runOrganizationOperation } = await import('./dispatch')

const world = organizationWorld()
const ORGANIZATION = organizationContext(world).organization.id
const AUTO_TOP_UP = { enabled: false, pausedAt: null, threshold: 2, batch: 5, max: 30 }
const BILLING = { mode: 'stripe', status: 'active', seats: 10, activeWorkspaces: 8, currency: 'eur', workspaceCents: 1900, monthlyCents: 19_000, periodEnd: '2027-01-01T00:00:00.000Z', trialEndsAt: null, scheduledSeats: { seats: 8, date: '2027-01-01T00:00:00.000Z' }, autoTopUp: AUTO_TOP_UP }
const VIEW = { status: 'active', paidWorkspaces: 10, activeWorkspaces: 8, scheduled: { workspaces: 8, startsAt: '2027-01-01T00:00:00.000Z' }, currency: 'eur', monthlyCents: 19_000, maxWorkspaces: 100, autoTopUp: AUTO_TOP_UP }

const callAs = (role: 'owner' | 'admin' = 'owner', access: 'read' | 'write' = 'write') => ({ ctx: organizationContext(world, { role }), key: { id: 'key', access } }) as OrganizationApiCall
const run = (name: Parameters<typeof runOrganizationOperation>[1], parts: { query?: Record<string, unknown>; body?: unknown } = {}, call = callAs()) => runOrganizationOperation(call, name, { params: {}, query: {}, body: undefined, ...parts })

beforeEach(() => {
    vi.clearAllMocks()
    mocks.load.mockResolvedValue(BILLING)
})

describe('the billing of an organization over its API', () => {
    it('reads what it pays for, the lower count to come and the auto top-up', async () => {
        await expect(run('getBilling')).resolves.toMatchObject(VIEW)
    })

    it('says an organization billed by hand is, without a price', async () => {
        mocks.load.mockResolvedValue({ mode: 'manual' })
        await expect(run('getBilling')).resolves.toMatchObject({ status: 'manual', paidWorkspaces: 3, activeWorkspaces: 1, currency: null, monthlyCents: null, autoTopUp: null })
        await expect(run('setAutoTopUp', { body: { enabled: true } })).rejects.toMatchObject({ code: 'organizationBillingManual' })
    })

    it.each([
        ['notStarted', 'not_started'],
        ['paymentDue', 'past_due']
    ])('names the %s state in the words of the API', async (status, named) => {
        mocks.load.mockResolvedValue({ ...BILLING, status })
        await expect(run('getBilling')).resolves.toMatchObject({ status: named })
    })

    it('prices another count read from a query string, changing nothing', async () => {
        mocks.quote.mockResolvedValue({ seats: 12, currency: 'eur', direction: 'up', endsTrial: false, dueNowCents: 1_200, nextMonthlyCents: 22_560, periodEnd: '2027-01-01T00:00:00.000Z' })
        await expect(run('quotePaidWorkspaces', { query: { workspaces: '12' } })).resolves.toEqual({ workspaces: 12, change: 'up', currency: 'eur', dueNowCents: 1_200, monthlyCents: 22_560, startsAt: null })
        expect(mocks.quote).toHaveBeenCalledExactlyOnceWith(expect.anything(), ORGANIZATION, 12, { trial: 'refuse' })
        expect(mocks.set).not.toHaveBeenCalled()
    })

    it('sets the total with nobody there to confirm with the bank', async () => {
        mocks.set.mockResolvedValue({ paymentClientSecret: null, chargedCents: 1_200 })
        await expect(run('setPaidWorkspaces', { body: { workspaces: 12 } })).resolves.toMatchObject({ chargedCents: 1_200, billing: VIEW })
        expect(mocks.set).toHaveBeenCalledExactlyOnceWith(expect.anything(), ORGANIZATION, 12, 'offSession')
    })

    it('keeps the fields of the auto top-up left out', async () => {
        mocks.save.mockResolvedValue(0)
        await expect(run('setAutoTopUp', { body: { enabled: true, max: 40 } })).resolves.toMatchObject({ chargedCents: 0 })
        expect(mocks.save).toHaveBeenCalledExactlyOnceWith(expect.anything(), ORGANIZATION, { enabled: true, threshold: 2, batch: 5, max: 40 })
    })

    it('shows the ceiling of a prorated organization, which has no auto top-up to set', async () => {
        mocks.load.mockResolvedValue({ ...BILLING, prorated: true, seats: 300, billedSeats: 12, monthlyCents: 22_560, scheduledSeats: null, autoTopUp: null })
        await expect(run('getBilling')).resolves.toMatchObject({ paidWorkspaces: 300, activeWorkspaces: 8, monthlyCents: 22_560, scheduled: null, autoTopUp: null })
        await expect(run('setAutoTopUp', { body: { enabled: true } })).rejects.toMatchObject({ code: 'organizationBillingManual' })
        expect(mocks.save).not.toHaveBeenCalled()
    })

    it('is for the keys of an owner, and changes nothing with a read key', async () => {
        for (const name of ['getBilling', 'quotePaidWorkspaces', 'setPaidWorkspaces', 'setAutoTopUp'] as const) await expect(run(name, {}, callAs('admin'))).rejects.toMatchObject({ status: 403, code: 'forbidden' })
        await expect(run('setPaidWorkspaces', { body: { workspaces: 12 } }, callAs('owner', 'read'))).rejects.toMatchObject({ code: 'read_only_key' })
        expect(mocks.set).not.toHaveBeenCalled()
    })

    it.each([
        ['organizationTrialRunning', 422, 'refused'],
        ['chargeRefused', 422, 'refused'],
        ['organizationSeatsConfirm', 422, 'refused'],
        ['organizationSeatsBusy', 409, 'conflict'],
    ] as const)('tells %s apart by its reason', (reason, status, code) => {
        expect(apiFailureOf(new AppError(reason), 'x')).toMatchObject({ status, body: { error: { code, reason } } })
    })
})
