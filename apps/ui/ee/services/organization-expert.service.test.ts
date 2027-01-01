import { bannerUrl } from '@rerun/ui/banners'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ADMIN, HAVRE, NORDLYS, organizationContext, organizationRow, organizationWorld, OWNER } from '@/ee/test/organization-world'
import type { MemoryRow } from '@/ee/test/memory-database'

const m = vi.hoisted(() => ({ revalidateLanding: vi.fn(async () => {}), identity: vi.fn(), client: null as unknown }))
vi.mock('@/lib/landing-revalidate', () => ({ revalidateLanding: m.revalidateLanding }))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => m.client }))
vi.mock('@/supabase/session/getServerSession', () => ({ getSessionIdentity: m.identity, getSessionWorkspace: vi.fn() }))
vi.mock('@/lib/brand/server', () => ({ getBrand: async () => ({ organizationId: null }) }))
vi.mock('@rerun/cloud/organizations', () => ({ ORGANIZATIONS_ENABLED: true }))

const { loadOrganizationExpert, saveOrganizationExpert, setManualExpertListing, submitOrganizationExpert, takeOrganizationExpertOff } = await import('./organization-expert.service')
const { loadOrganizationExpertAction, saveOrganizationExpertAction, submitOrganizationExpertAction, takeOrganizationExpertOffAction } = await import('@/ee/actions/organization-expert.actions')

const STORAGE = 'https://cdn.test/coworker-images'
const COVER = `${STORAGE}/${NORDLYS}/expert-cover/a1.webp`
const PICTURE = `${STORAGE}/${NORDLYS}/expert-work/b2.webp`
const PROJECT = { id: 'p1', imageUrl: PICTURE, title: 'Lead desk', line: 'Answers in two minutes.' }

function expertRow(overrides: MemoryRow = {}): MemoryRow {
    return {
        id: 'expert-1',
        organization_id: NORDLYS,
        slug: 'nordlys',
        status: 'draft',
        submitted_at: null,
        name: 'Nordlys',
        headline: 'AI coworkers for local shops',
        type: 'studio',
        location: null,
        bio: 'What we build.',
        budget: null,
        availability: 'available',
        avatar_url: null,
        banner_url: bannerUrl('violet-glossy-bloom.webp'),
        video_url: null,
        projects: [PROJECT],
        skills: ['Agent Design'],
        languages: ['English'],
        links: [],
        x_url: null,
        linkedin_url: null,
        github_url: null,
        website_url: null,
        ...overrides,
    }
}

function setup({ experts = [], organization = {} }: { experts?: MemoryRow[]; organization?: MemoryRow } = {}) {
    const world = organizationWorld({ organizations: [organizationRow(organization), organizationRow({ id: HAVRE, name: 'Havre', slug: 'havre' })], experts })
    Object.assign(world.client, { storage: { from: () => ({ getPublicUrl: (file: string) => ({ data: { publicUrl: `${STORAGE}/${file}` } }) }) } })
    m.client = world.client
    return { world, ctx: organizationContext(world), row: () => world.rows('experts').find(row => row.organization_id === NORDLYS) }
}

beforeEach(() => {
    vi.clearAllMocks()
    m.identity.mockResolvedValue({ id: OWNER, email: 'owner@nordlys.test', is_anonymous: false })
})

describe('who may touch the profile', () => {
    it.each([
        ['read', () => loadOrganizationExpertAction()],
        ['save', () => saveOrganizationExpertAction({ headline: 'Hello' })],
        ['submit', () => submitOrganizationExpertAction()],
        ['take off', () => takeOrganizationExpertOffAction()],
    ])('lets no member of the team %s it', async (_, act) => {
        const { row } = setup({ experts: [expertRow({ status: 'published' })] })
        m.identity.mockResolvedValue({ id: ADMIN, email: 'admin@nordlys.test', is_anonymous: false })
        expect(await act()).toMatchObject({ ok: false, code: 'organizationOwnerOnly' })
        expect(row()).toEqual(expertRow({ status: 'published' }))
    })

    it('reads but writes nothing while the organization is suspended', async () => {
        setup({ experts: [expertRow()], organization: { status: 'suspended' } })
        expect(await loadOrganizationExpertAction()).toMatchObject({ ok: true })
        expect(await submitOrganizationExpertAction()).toMatchObject({ ok: false, code: 'organizationSuspended' })
        expect(await saveOrganizationExpertAction({ headline: 'Hello' })).toMatchObject({ ok: false, code: 'organizationSuspended' })
    })

    it('never reaches the profile of another organization', async () => {
        const { ctx, world } = setup({ experts: [expertRow({ id: 'expert-2', organization_id: HAVRE, slug: 'havre', name: 'Havre' })] })
        await saveOrganizationExpert(ctx, { headline: 'Ours' })
        expect(world.rows('experts').find(row => row.organization_id === HAVRE)?.headline).toBe('AI coworkers for local shops')
        expect(world.rows('experts')).toHaveLength(2)
    })
})

describe('a first visit', () => {
    it('shows what the organization says of itself, and writes nothing', async () => {
        const { ctx, row } = setup({ organization: { org_kind: 'consultant' } })
        expect(await loadOrganizationExpert(ctx)).toMatchObject({ slug: null, status: 'draft', name: 'Nordlys', type: 'freelancer', logoUrl: 'https://cdn.test/nordlys.webp', coverUrl: bannerUrl('blue-glass-bloom.webp'), plan: 'onRequest' })
        expect(row()).toBeUndefined()
    })

    it('opens the profile at the first save, under an address of its own', async () => {
        const { ctx, row } = setup({ experts: [expertRow({ id: 'other', organization_id: null })] })
        await saveOrganizationExpert(ctx, { headline: '  AI coworkers  ' })
        expect(row()).toMatchObject({ slug: 'nordlys-2', status: 'draft', name: 'Nordlys', headline: 'AI coworkers', type: 'studio' })
        expect(m.revalidateLanding).not.toHaveBeenCalled()
    })

    it('keeps one profile when two windows save at once', async () => {
        const { ctx, world, row } = setup()
        await Promise.all([saveOrganizationExpert(ctx, { headline: 'AI coworkers' }), saveOrganizationExpert(ctx, { bio: 'What we build.' })])
        expect(world.rows('experts')).toHaveLength(1)
        expect(row()).toMatchObject({ headline: 'AI coworkers', bio: 'What we build.' })
    })
})

describe('saving', () => {
    it('writes the section alone and keeps the address when the name changes', async () => {
        const { ctx, row } = setup({ experts: [expertRow()] })
        await saveOrganizationExpert(ctx, { name: 'Nordlys Studio' })
        expect(row()).toMatchObject({ slug: 'nordlys', name: 'Nordlys Studio', headline: 'AI coworkers for local shops', bio: 'What we build.' })
    })

    it('keeps a live profile live when a detail is emptied, and refreshes the site', async () => {
        const { ctx, row } = setup({ experts: [expertRow({ status: 'published' })] })
        await saveOrganizationExpert(ctx, { headline: '' })
        expect(row()).toMatchObject({ status: 'published', headline: null })
        expect(m.revalidateLanding).toHaveBeenCalledExactlyOnceWith(['/community/experts', '/community/experts/nordlys'])
    })

    it('fills the older link columns from the list', async () => {
        const { ctx, row } = setup({ experts: [expertRow({ x_url: 'https://x.com/old' })] })
        await saveOrganizationExpert(ctx, { links: ['acme.test', 'https://github.com/acme', 'https://cal.com/acme', 'acme.test'] })
        expect(row()).toMatchObject({ links: ['https://acme.test/', 'https://github.com/acme', 'https://cal.com/acme'], website_url: 'https://acme.test/', github_url: 'https://github.com/acme', x_url: null, linkedin_url: null })
    })

    it.each(['javascript:alert(1)', 'data:text/html,hi', 'https://github.com@acme.test', 'not a link'])('refuses the link %s', async link => {
        const { ctx, row } = setup({ experts: [expertRow()] })
        await expect(saveOrganizationExpert(ctx, { links: [link] })).rejects.toMatchObject({ code: 'expertLinkInvalid' })
        expect(row()).toEqual(expertRow())
    })

    it('stores a video in one form, and refuses any other site', async () => {
        const { ctx, row } = setup({ experts: [expertRow()] })
        await saveOrganizationExpert(ctx, { videoUrl: 'https://youtu.be/4xhNC4LXwNw?si=x' })
        expect(row()?.video_url).toBe('https://www.youtube.com/watch?v=4xhNC4LXwNw')
        await expect(saveOrganizationExpert(ctx, { videoUrl: 'https://vimeo.com/123' })).rejects.toMatchObject({ code: 'expertVideoInvalid' })
        await saveOrganizationExpert(ctx, { videoUrl: '' })
        expect(row()?.video_url).toBeNull()
    })

    it('takes pictures hosted for this organization, and no other', async () => {
        const { ctx, row } = setup({ experts: [expertRow()] })
        await saveOrganizationExpert(ctx, { coverUrl: COVER, projects: [PROJECT] })
        expect(row()).toMatchObject({ banner_url: COVER, projects: [PROJECT] })

        const strangers = ['https://evil.test/a.webp', `${STORAGE}/${HAVRE}/expert-cover/a.webp`, `${STORAGE}/${NORDLYS}/expert-cover/../../${HAVRE}/a.webp`]
        for (const url of strangers) {
            await expect(saveOrganizationExpert(ctx, { coverUrl: url }), url).rejects.toMatchObject({ code: 'invalidRequest' })
            await expect(saveOrganizationExpert(ctx, { projects: [{ ...PROJECT, imageUrl: url }] }), url).rejects.toMatchObject({ code: 'invalidRequest' })
        }
    })

    it.each([
        ['a long headline', { headline: 'a'.repeat(91) }],
        ['an empty name', { name: ' ' }],
        ['markup in the name', { name: '<b>Nordlys</b>' }],
        ['too many links', { links: Array.from({ length: 9 }, (_, index) => `https://a${index}.test`) }],
        ['too many projects', { projects: Array.from({ length: 13 }, (_, index) => ({ ...PROJECT, id: `p${index}` })) }],
        ['a budget of its own', { budget: '$1' }],
        ['a column it does not own', { status: 'published' }],
    ])('refuses %s', async (_, patch) => {
        const { row } = setup({ experts: [expertRow()] })
        expect(await saveOrganizationExpertAction(patch as never)).toMatchObject({ ok: false, code: 'invalidRequest' })
        expect(row()).toEqual(expertRow())
    })

    it('keeps the values of the lists, and the older ones the profile already had', async () => {
        const { ctx, row } = setup({ experts: [expertRow({ skills: ['Retired skill'] })] })
        await saveOrganizationExpert(ctx, { skills: ['Retired skill', 'Voice Agents', 'Voice Agents', 'Invented'] })
        expect(row()?.skills).toEqual(['Retired skill', 'Voice Agents'])
    })

    it('goes back to the logo of the organization', async () => {
        const { ctx } = setup({ experts: [expertRow({ avatar_url: 'https://cdn.test/own.webp' })] })
        expect(await loadOrganizationExpert(ctx)).toMatchObject({ logoUrl: 'https://cdn.test/own.webp', ownLogo: true })
        await saveOrganizationExpert(ctx, { useOrganizationLogo: true })
        expect(await loadOrganizationExpert(ctx)).toMatchObject({ logoUrl: 'https://cdn.test/nordlys.webp', ownLogo: false })
    })
})

describe('submitting', () => {
    it('publishes a complete profile, whatever the plan', async () => {
        const { ctx, row } = setup({ experts: [expertRow()], organization: { billing: 'stripe' } })
        await submitOrganizationExpert(ctx)
        expect(row()).toMatchObject({ status: 'published', submitted_at: expect.any(String) })
        expect(m.revalidateLanding).toHaveBeenCalledExactlyOnceWith(['/community/experts', '/community/experts/nordlys'])
        expect(await loadOrganizationExpert(ctx)).toMatchObject({ status: 'published', plan: 'none' })
    })

    it.each([{ headline: null }, { bio: null }, { projects: [] }, { skills: [] }, { languages: [] }])('refuses a profile that lacks %j', async missing => {
        const { ctx, row } = setup({ experts: [expertRow(missing)] })
        await expect(submitOrganizationExpert(ctx)).rejects.toMatchObject({ code: 'expertProfileIncomplete' })
        expect(row()?.status).toBe('draft')
    })

    it('refuses an organization that has written nothing yet, or has no logo', async () => {
        await expect(submitOrganizationExpert(setup().ctx)).rejects.toMatchObject({ code: 'expertProfileIncomplete' })
        await expect(submitOrganizationExpert(setup({ experts: [expertRow()], organization: { icon_url: null } }).ctx)).rejects.toMatchObject({ code: 'expertProfileIncomplete' })
    })

    it('takes a profile off and remembers it was submitted', async () => {
        const submitted_at = '2026-12-30T00:00:00.000Z'
        const { ctx, row } = setup({ experts: [expertRow({ status: 'published', submitted_at })] })
        await takeOrganizationExpertOff(ctx)
        expect(row()).toMatchObject({ status: 'draft', submitted_at })
        expect(m.revalidateLanding).toHaveBeenCalledOnce()
    })
})

describe('a declined profile', () => {
    it('is neither saved nor submitted', async () => {
        const { ctx, row } = setup({ experts: [expertRow({ status: 'declined' })] })
        await expect(saveOrganizationExpert(ctx, { headline: 'Back' })).rejects.toMatchObject({ code: 'expertProfileDeclined' })
        await expect(submitOrganizationExpert(ctx)).rejects.toMatchObject({ code: 'expertProfileDeclined' })
        await takeOrganizationExpertOff(ctx)
        expect(row()).toEqual(expertRow({ status: 'declined' }))
    })
})

describe('an organization billed by hand', () => {
    const listing = (world: ReturnType<typeof setup>['world']) => world.rows('organizations').find(row => row.id === NORDLYS)?.expert_listing_manual

    it('is let on the page, then taken back, and the site follows', async () => {
        const { ctx, world } = setup({ experts: [expertRow({ status: 'published' })] })
        await setManualExpertListing(ctx, true)
        expect(listing(world)).toBe(true)
        expect(m.revalidateLanding).toHaveBeenLastCalledWith(['/community/experts', '/community/experts/nordlys'])
        await setManualExpertListing(ctx, false)
        expect(listing(world)).toBe(false)
        expect(m.revalidateLanding).toHaveBeenCalledTimes(2)
    })

    it('leaves the site alone while nothing is published', async () => {
        const { ctx, world } = setup({ experts: [expertRow()] })
        await setManualExpertListing(ctx, true)
        expect(listing(world)).toBe(true)
        expect(m.revalidateLanding).not.toHaveBeenCalled()
    })

    it('changes nothing for an organization that pays by itself', async () => {
        const { ctx, world } = setup({ organization: { billing: 'stripe' } })
        await setManualExpertListing(ctx, true)
        expect(listing(world)).toBe(false)
    })
})
