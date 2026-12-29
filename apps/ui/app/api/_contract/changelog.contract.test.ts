import { mobileApi, RERUN_BRAND, type WhatsNewFeed } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { changelogSourceHash } from '@/lib/changelog/translations'
import { callRoute, CONTRACT_WORKSPACE, contractContext, expectContract } from '@/test/mobile-contract'
import { fakeSupabase, tableResolver, type FakeSupabase } from '@/test/supabase-fake'

// The What's new sheet of the mobile app: the announcements written for the phone, and its own cursor.
const state = vi.hoisted(() => ({ db: null as FakeSupabase | null, ctx: null as WorkspaceContext | null }))

vi.mock('@/app/api/_auth/ownership', async importOriginal => (await import('@/test/mobile-contract')).ownershipMock(state, importOriginal))

vi.mock('@/lib/brand/workspace', async importOriginal => ({
    ...(await importOriginal<object>()),
    workspaceBrand: async () => ({ ...RERUN_BRAND, organizationId: 'org-nordlys', name: 'Nordlys', appUrl: 'https://app.nordlys.example' }),
}))
vi.mock('@/lib/foreman/availability.server', async importOriginal => ({ ...(await importOriginal<object>()), workspaceHasChiefOfStaff: async () => true }))

const SEEN = '2026-12-10T00:00:00.000Z'

const entry = (slug: string, overrides: object = {}) => ({
    id: slug,
    slug,
    title: slug,
    body_md: 'Swipe from the **left edge** to reach every Box.\n\n[Read the guide](https://docs.rerun.build/iphone-app)',
    image_url: `https://cdn.rerun.test/${slug}-banner.webp`,
    image_dark_url: null,
    dialog_image_url: `https://cdn.rerun.test/${slug}-portrait.webp`,
    dialog_image_dark_url: `https://cdn.rerun.test/${slug}-portrait-dark.webp`,
    image_alt: 'The rail',
    translations: {},
    audience: 'mobile',
    level: 'highlight',
    for_clients: false,
    published_at: '2026-12-15T00:00:00.000Z',
    ...overrides,
})

function world(entries: object[]) {
    return fakeSupabase(
        tableResolver({
            users: [{ id: 'user-ada', signed_up_at: '2026-11-02T09:00:00.000Z', changelog_seen_at: SEEN, organization_changelog_seen_at: SEEN, mobile_changelog_seen_at: SEEN }],
            changelog_entries: entries,
        }),
    )
}

describe('the What’s new sheet of the mobile app', { timeout: 30_000 }, () => {
    beforeEach(() => {
        state.db = world([
            entry('rail'),
            entry('older', { published_at: '2026-12-01T00:00:00.000Z', dialog_image_url: null, dialog_image_dark_url: null }),
            entry('for-the-web', { audience: 'rerun' }),
            entry('a-fix', { level: 'fix' }),
        ])
        state.ctx = contractContext(state.db)
    })

    it('reads the announcements written for the phone, as one line of text, unread past its own cursor', async () => {
        const { GET } = await import('@/app/api/v1/changelog/route')
        const feed = (await expectContract(mobileApi.getWhatsNew, await callRoute(GET, mobileApi.getWhatsNew))) as WhatsNewFeed
        expect(feed.entries.map(({ id, unread }) => [id, unread])).toEqual([
            ['rail', true],
            ['older', false],
        ])
        expect(feed.entries[0]).toMatchObject({
            body: 'Swipe from the left edge to reach every Box. Read the guide',
            portraitUrl: 'https://cdn.rerun.test/rail-portrait.webp',
            portraitDarkUrl: 'https://cdn.rerun.test/rail-portrait-dark.webp',
            bannerUrl: 'https://cdn.rerun.test/rail-banner.webp',
        })
        expect(feed.entries[1]).toMatchObject({ portraitUrl: null, portraitDarkUrl: null, bannerUrl: 'https://cdn.rerun.test/older-banner.webp' })
    })

    it('speaks the language the app names', async () => {
        const source = changelogSourceHash({ title: 'rail', body_md: 'Body.', image_alt: null })
        state.db = world([entry('rail', { body_md: 'Body.', image_alt: null, translations: { fr: { title: 'Un rail', body_md: 'Corps.', image_alt: null, source } } })])
        state.ctx = contractContext(state.db)
        const { GET } = await import('@/app/api/v1/changelog/route')
        const feed = (await expectContract(mobileApi.getWhatsNew, await callRoute(GET, mobileApi.getWhatsNew, { query: { locale: 'fr' } }))) as WhatsNewFeed
        expect(feed.entries[0]).toMatchObject({ title: 'Un rail', body: 'Corps.' })
    })

    it('reads nothing for a workspace still in onboarding', async () => {
        const { GET } = await import('@/app/api/v1/changelog/route')
        state.ctx = contractContext(state.db!, { workspace: { ...CONTRACT_WORKSPACE, onboarded_at: null } })
        expect(await expectContract(mobileApi.getWhatsNew, await callRoute(GET, mobileApi.getWhatsNew))).toEqual({ entries: [] })
    })

    it('reads only what is meant for clients in a workspace an organization runs, in its name', async () => {
        state.db = world([entry('rail'), entry('calls', { title: 'Call Rerun', body_md: 'The iPhone app rings. Rerun answers.', for_clients: true })])
        state.ctx = contractContext(state.db, { workspace: { ...CONTRACT_WORKSPACE, organization_id: 'org-nordlys' } })
        const { GET } = await import('@/app/api/v1/changelog/route')
        const feed = (await expectContract(mobileApi.getWhatsNew, await callRoute(GET, mobileApi.getWhatsNew))) as WhatsNewFeed
        expect(feed.entries).toHaveLength(1)
        expect(feed.entries[0]).toMatchObject({
            id: 'calls',
            title: 'Call Nordlys',
            body: 'The iPhone app rings. Nordlys answers.',
            portraitUrl: 'https://cdn.rerun.test/calls-portrait.webp',
            bannerUrl: null,
        })
    })

    it('moves the phone’s cursor only, and never back', async () => {
        const { POST } = await import('@/app/api/v1/changelog/seen/route')
        await expectContract(mobileApi.markWhatsNewSeen, await callRoute(POST, mobileApi.markWhatsNewSeen, { body: { seenAt: '2026-12-15T00:00:00.000Z' } }))
        expect(state.db!.writes('users').map(write => write.payload)).toEqual([{ mobile_changelog_seen_at: '2026-12-15T00:00:00.000Z' }])

        await expectContract(mobileApi.markWhatsNewSeen, await callRoute(POST, mobileApi.markWhatsNewSeen, { body: { seenAt: '2026-12-01T00:00:00.000Z' } }))
        expect(state.db!.writes('users')).toHaveLength(1)
    })

    it('refuses a cursor that is not a date', async () => {
        const { POST } = await import('@/app/api/v1/changelog/seen/route')
        await expectContract(mobileApi.markWhatsNewSeen, await callRoute(POST, mobileApi.markWhatsNewSeen, { body: { seenAt: 'yesterday' } }), 400)
        expect(state.db!.writes('users')).toEqual([])
    })
})
