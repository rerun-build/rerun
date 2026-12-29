import { RERUN_BRAND, type Brand } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeSupabase, tableResolver } from '@/test/supabase-fake'

const mocks = vi.hoisted(() => ({ db: null as unknown }))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => mocks.db }))

const NORDLYS: Brand = { ...RERUN_BRAND, organizationId: 'org', name: 'Nordlys', appUrl: 'https://app.nordlys.example' }
const row = (slug: string, overrides: object = {}) => ({
    id: slug, slug, title: `Rerun ${slug}`, body_md: 'Body.', image_url: 'https://cdn.example/banner.webp', image_dark_url: null, dialog_image_url: 'https://cdn.example/portrait.webp', dialog_image_dark_url: null,
    image_alt: null, translations: {}, audience: 'rerun', level: 'highlight', for_clients: true, published_at: '2026-12-05T00:00:00.000Z', ...overrides,
})

const world = (entries: object[]) => fakeSupabase(tableResolver({ changelog_entries: entries, organizations: [{ id: 'org', workspace_defaults: {} }] }))

async function read() {
    const { organizationChangelog } = await import('./client-page.server')
    return organizationChangelog('org', NORDLYS, 'en')
}

describe('organizationChangelog', () => {
    beforeEach(() => vi.resetModules())

    it('lists the three levels, newest first, in the name of the organization and without the banner', async () => {
        mocks.db = world([row('drive'), row('faster', { level: 'improvement', published_at: '2026-12-07T00:00:00.000Z' }), row('fixed', { level: 'fix', body_md: '', published_at: '2026-12-06T00:00:00.000Z' })]).client
        const updates = await read()
        expect(updates.map(({ title, level }) => [title, level])).toEqual([
            ['Nordlys faster', 'improvement'],
            ['Nordlys fixed', 'fix'],
            ['Nordlys drive', 'highlight'],
        ])
        expect(updates[2]).toMatchObject({ imageUrl: 'https://cdn.example/portrait.webp', bannerUrl: null })
    })

    it('leaves out what is not for clients, a draft, and what is for the console', async () => {
        mocks.db = world([row('kept'), row('unmarked', { for_clients: false }), row('later', { published_at: '2999-01-01T00:00:00.000Z' }), row('console', { audience: 'white_label' })]).client
        expect((await read()).map(({ slug }) => slug)).toEqual(['kept'])
    })

    it('keeps the name of Rerun out of the anchors too', async () => {
        mocks.db = world([row('rerun-speaks-russian', { id: 'a1b2', title: 'Rerun now speaks Russian' })]).client
        expect((await read()).map(({ slug }) => slug)).toEqual(['a1b2'])
    })

    it('reads the entries once for the visits that follow', async () => {
        const db = world([row('drive')])
        mocks.db = db.client
        await read()
        await read()
        expect(db.chainsOn('changelog_entries')).toHaveLength(2)
    })

    it('says so when the entries cannot be read, and tries again', async () => {
        mocks.db = fakeSupabase(table => (table === 'organizations' ? { data: { workspace_defaults: {} } } : { error: { message: 'boom' } })).client
        await expect(read()).rejects.toThrow('boom')
        mocks.db = world([row('drive')]).client
        expect(await read()).toHaveLength(1)
    })
})
