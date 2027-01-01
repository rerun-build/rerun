import { beforeEach, describe, expect, it, vi } from 'vitest'

import { NORDLYS, organizationContext, organizationRow, organizationWorld, OWNER, STRANGER, type OrganizationWorld } from '@/ee/test/organization-world'
import { withServiceRole } from '@/test/service-role'

const mocks = vi.hoisted(() => ({ identity: null as { id: string; email: string; is_anonymous: boolean } | null, sendEmail: vi.fn(async () => ({ ok: true, id: 'email' })) }))
vi.mock('@/app/api/_services/email.service', () => ({ sendOrganizationBillingEmail: mocks.sendEmail }))
vi.mock('@/lib/email/recipient', () => ({ loadEmailRecipient: async () => ({ email: 'founder@studio.test' }) }))
vi.mock('@/lib/i18n/recipient-locale', () => ({ recipientLocale: async () => 'en' }))
vi.mock('@/lib/i18n/request-locale', () => ({ requestLocale: async () => 'fr' }))
vi.mock('next/server', () => ({ after: (task: () => unknown) => void task() }))
vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/supabase/session/getServerSession', () => ({ getSessionIdentity: async () => mocks.identity }))
vi.mock('@rerun/cloud/organizations', () => ({ ORGANIZATIONS_ENABLED: true }))

const { openOrganization, skipDomainStep } = await import('./organization-opening.service')

const ANSWERS = { name: ' Studio Nova ', kind: 'agency', source: 'youtube', sourceDetail: null } as const
let world: OrganizationWorld

function open(before?: Parameters<typeof organizationWorld>[1]) {
    world = organizationWorld({ organizations: [organizationRow()] }, before)
    for (const row of world.rows('users')) row.deleted_at ??= null
    withServiceRole(world)
}

const opened = () => world.rows('organizations').filter(row => row.id !== NORDLYS)

beforeEach(() => {
    vi.clearAllMocks()
    mocks.identity = { id: STRANGER, email: 'founder@studio.test', is_anonymous: false }
    open()
})

describe('opening an organization without a card', () => {
    it('opens it on no plan, with room for no client, for the account that asked', async () => {
        const { organizationId, created } = await openOrganization(ANSWERS)
        expect(created).toBe(true)
        expect(opened()).toEqual([expect.objectContaining({ id: organizationId, name: 'Studio Nova', slug: 'studio-nova', billing: 'stripe', max_workspaces: 0, org_kind: 'agency', org_source: 'youtube', org_source_detail: null })])
        expect(opened()[0]!.stripe_subscription_id ?? null).toBeNull()
        expect(world.rows('organization_members')).toContainEqual(expect.objectContaining({ organization_id: organizationId, user_id: STRANGER, role: 'owner' }))
    })

    it('says an account already on Rerun was not asked where it came from', async () => {
        await openOrganization({ ...ANSWERS, source: null })
        expect(opened()[0]).toMatchObject({ org_source: 'existing_account' })
    })

    it('records a trial that waits, for its reminders', async () => {
        const { organizationId } = await openOrganization(ANSWERS)
        expect(world.rows('organization_checkout_starts')).toEqual([expect.objectContaining({ user_id: STRANGER, organization_id: organizationId, name: 'Studio Nova', client: null })])
    })

    it('welcomes its owner once, in the language of the page', async () => {
        await openOrganization(ANSWERS)
        await openOrganization(ANSWERS)
        await vi.waitFor(() => expect(mocks.sendEmail).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ kind: 'welcome', to: 'founder@studio.test', organizationName: 'Studio Nova', trialDays: 5, locale: 'fr' })))
    })

    it('opens it once: a second click answers the one already there', async () => {
        const first = await openOrganization(ANSWERS)
        expect(await openOrganization({ ...ANSWERS, name: 'Another name' })).toEqual({ organizationId: first.organizationId, created: false })
        expect(opened()).toHaveLength(1)
    })

    it('keeps one of two opened at the same time', async () => {
        const [first, second] = await Promise.all([openOrganization(ANSWERS), openOrganization(ANSWERS)])
        expect(first.organizationId).toBe(second.organizationId)
        expect(opened()).toHaveLength(1)
    })

    it.each([
        ['Nordlys', /^nordlys-2$/],
        ['PayPal Agency', /^org-[a-f0-9]{6}$/],
        ['株式会社', /^org-[a-f0-9]{6}$/],
    ])('gives %s an address of its own', async (name, slug) => {
        await openOrganization({ ...ANSWERS, name })
        expect(opened()[0]!.slug).toMatch(slug)
    })

    it.each(['', 'A <b>'])('refuses the name %j', async name => {
        await expect(openOrganization({ ...ANSWERS, name })).rejects.toMatchObject({ code: 'organizationNameInvalid' })
        expect(opened()).toEqual([])
    })

    it('leaves no organization behind when its owner could not be written', async () => {
        open((table, calls) => (table === 'organization_members' && calls.some(call => call.method === 'upsert') ? { data: null, error: { message: 'down' } } : undefined))
        await expect(openOrganization(ANSWERS)).rejects.toThrow('down')
        expect(opened()).toEqual([])
    })

    it('needs a real account', async () => {
        mocks.identity = { id: STRANGER, email: '', is_anonymous: true }
        await expect(openOrganization(ANSWERS)).rejects.toMatchObject({ code: 'notAuthenticated' })
    })

    it('opens nothing while the organization the account owns cannot be read', async () => {
        mocks.identity = { id: OWNER, email: 'owner@nordlys.test', is_anonymous: false }
        open(table => (table === 'organization_members' ? { data: null, error: { message: 'down' } } : undefined))
        await expect(openOrganization(ANSWERS)).rejects.toThrow('down')
        expect(opened()).toEqual([])
    })
})

it('keeps the first time the domain step was skipped', async () => {
    await skipDomainStep(organizationContext(world))
    const first = world.rows('organizations')[0]!.domain_step_skipped_at
    expect(first).toEqual(expect.any(String))
    world.rows('organizations')[0]!.domain_step_skipped_at = '2026-12-30T00:00:00.000Z'
    await skipDomainStep(organizationContext(world))
    expect(world.rows('organizations')[0]!.domain_step_skipped_at).toBe('2026-12-30T00:00:00.000Z')
})
