import { RERUN_BRAND, type Brand } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeSupabase } from '@/test/supabase-fake'

import { markChangelogSeen, readChangelogFeed, readWorkspaceChangelog } from './feed.server'
import { changelogSourceHash } from './translations'

const NORDLYS: Brand = { ...RERUN_BRAND, organizationId: 'org-nordlys', name: 'Nordlys', appUrl: 'https://app.nordlys.example' }
const mocks = vi.hoisted(() => ({ brand: null as unknown, chiefOfStaff: true }))
vi.mock('@/lib/brand/workspace', () => ({ workspaceBrand: async () => mocks.brand }))
vi.mock('@/lib/foreman/availability.server', () => ({ workspaceHasChiefOfStaff: async () => mocks.chiefOfStaff }))

const SEEN = '2026-12-01T00:00:00.000Z'
const LATER = '2026-12-10T00:00:00.000Z'

const entry = (slug: string, published_at: string, translations: object = {}) => ({ id: slug, slug, title: slug, body_md: 'Body.', image_url: null, image_dark_url: null, dialog_image_url: null, dialog_image_dark_url: null, image_alt: null, level: 'highlight', translations, published_at })

type Account = { signed_up_at: string | null; changelog_seen_at: string; organization_changelog_seen_at: string; mobile_changelog_seen_at: string }

function db(user: Account | null, entries: object[] = [entry('newer', '2026-12-05T00:00:00.000Z'), entry('older', '2026-11-20T00:00:00.000Z')]) {
    return fakeSupabase(table => {
        if (table === 'users') return { data: user }
        if (table === 'changelog_entries') return { data: entries }
        return undefined
    })
}

const account = (cursors: Partial<Account> = {}): Account => ({ signed_up_at: SEEN, changelog_seen_at: SEEN, organization_changelog_seen_at: SEEN, mobile_changelog_seen_at: SEEN, ...cursors })

const audienceFilter = (fake: ReturnType<typeof fakeSupabase>) => fake.chainsOn('changelog_entries')[0]?.find(call => call.method === 'in' && call.args[0] === 'audience')?.args[1]

describe('readChangelogFeed', () => {
    it('reads only the entries of the side it is asked for', async () => {
        const app = db(account())
        await readChangelogFeed(app.client, 'user', 'app', 'en')
        expect(audienceFilter(app)).toEqual(['rerun', 'both'])

        const console = db(account())
        await readChangelogFeed(console.client, 'user', 'console', 'en')
        expect(audienceFilter(console)).toEqual(['white_label', 'both'])

        const mobile = db(account())
        await readChangelogFeed(mobile.client, 'user', 'mobile', 'en')
        expect(audienceFilter(mobile)).toEqual(['mobile'])
    })

    it('reads only the announcements, on both sides: an improvement or a fix never shows in the app nor the console', async () => {
        for (const side of ['app', 'console', 'mobile'] as const) {
            const fake = db(account())
            await readChangelogFeed(fake.client, 'user', side, 'en')
            expect(fake.chainsOn('changelog_entries')[0]).toContainEqual(expect.objectContaining({ method: 'eq', args: ['level', 'highlight'] }))
        }
    })

    it('marks unread what was published after the cursor', async () => {
        const feed = await readChangelogFeed(db(account()).client, 'user', 'console', 'en')
        expect(feed.seenAt).toBe(SEEN)
        expect(feed.side).toBe('console')
        expect(feed.entries.map(({ slug, unread }) => [slug, unread])).toEqual([
            ['newer', true],
            ['older', false],
        ])
    })

    it('keeps one cursor per side: what was read in the app leaves the console unread, and the other way round', async () => {
        const readInTheApp = account({ changelog_seen_at: LATER })
        const console = await readChangelogFeed(db(readInTheApp).client, 'user', 'console', 'en')
        expect(console.seenAt).toBe(SEEN)
        expect(console.entries.find(entry => entry.slug === 'newer')?.unread).toBe(true)

        const readInTheConsole = account({ organization_changelog_seen_at: LATER })
        const app = await readChangelogFeed(db(readInTheConsole).client, 'user', 'app', 'en')
        expect(app.seenAt).toBe(SEEN)
        expect(app.entries.find(entry => entry.slug === 'newer')?.unread).toBe(true)

        const mobile = await readChangelogFeed(db(readInTheApp).client, 'user', 'mobile', 'en')
        expect(mobile.seenAt).toBe(SEEN)
        expect(mobile.entries.find(entry => entry.slug === 'newer')?.unread).toBe(true)
    })

    it('gives nothing to an account not yet signed up, without reading the entries', async () => {
        const fake = db(account({ signed_up_at: null }))
        expect(await readChangelogFeed(fake.client, 'user', 'console', 'en')).toEqual({ entries: [], seenAt: null, side: 'console' })
        expect(fake.chainsOn('changelog_entries')).toEqual([])
    })

    it('speaks the interface language when the entry has it, and English otherwise', async () => {
        const source = changelogSourceHash({ title: 'translated', body_md: 'Body.', image_alt: null })
        const translated = entry('translated', '2026-12-05T00:00:00.000Z', { es: { title: 'Traducido', body_md: 'Cuerpo.', image_alt: null, source } })
        const untranslated = entry('untranslated', '2026-11-20T00:00:00.000Z')

        const spanish = await readChangelogFeed(db(account(), [translated, untranslated]).client, 'user', 'app', 'es')
        expect(spanish.entries.map(({ title, bodyMd }) => [title, bodyMd])).toEqual([
            ['Traducido', 'Cuerpo.'],
            ['untranslated', 'Body.'],
        ])

        const french = await readChangelogFeed(db(account(), [translated]).client, 'user', 'app', 'fr')
        expect(french.entries[0]?.title).toBe('translated')
    })

    it('reads the translations with the entries', async () => {
        const fake = db(account())
        await readChangelogFeed(fake.client, 'user', 'app', 'es')
        expect(fake.chainsOn('changelog_entries')[0]?.find(call => call.method === 'select')?.args[0]).toContain('translations')
    })
})

describe('readWorkspaceChangelog', () => {
    const workspace = (overrides: object = {}) => ({ id: 7, organization_id: null, onboarded_at: SEEN, ...overrides }) as never

    it('reads the feed of an own workspace', async () => {
        const fake = db(account())
        const feed = await readWorkspaceChangelog({ supabase: fake.client, userId: 'user', workspace: workspace() }, 'mobile', 'en')
        expect(feed.side).toBe('mobile')
        expect(feed.entries).toHaveLength(2)
    })

    beforeEach(() => Object.assign(mocks, { brand: NORDLYS, chiefOfStaff: true }))

    const managed = workspace({ organization_id: 'org-nordlys' })
    const withVisuals = (slug: string, title: string, body_md: string) => ({
        ...entry(slug, '2026-12-05T00:00:00.000Z'),
        title,
        body_md,
        image_url: 'https://cdn.example/banner.webp',
        image_dark_url: 'https://cdn.example/banner-dark.webp',
        dialog_image_url: 'https://cdn.example/portrait.webp',
        dialog_image_dark_url: 'https://cdn.example/portrait-dark.webp',
    })

    it('reads nothing for a workspace still in onboarding, whoever runs it', async () => {
        for (const overrides of [{ onboarded_at: null }, { onboarded_at: null, organization_id: 'org-nordlys' }]) {
            const fake = db(account())
            expect(await readWorkspaceChangelog({ supabase: fake.client, userId: 'user', workspace: workspace(overrides) }, 'mobile', 'en')).toEqual({ entries: [], seenAt: null, side: 'mobile' })
            expect(fake.chainsOn('changelog_entries')).toEqual([])
        }
    })

    it('reads only the entries meant for clients in a workspace an organization runs, in its name', async () => {
        const fake = db(account(), [withVisuals('drive', 'Rerun reads your Drive', 'Rerun opens it.\n\n[Read the guide](https://docs.rerun.build/vault)')])
        const feed = await readWorkspaceChangelog({ supabase: fake.client, userId: 'user', workspace: managed }, 'app', 'en')
        expect(fake.chainsOn('changelog_entries')[0]).toContainEqual(expect.objectContaining({ method: 'eq', args: ['for_clients', true] }))
        expect(feed.entries).toEqual([
            expect.objectContaining({
                title: 'Nordlys reads your Drive',
                bodyMd: 'Nordlys opens it.\n\n[Read the guide](https://app.nordlys.example/help/vault)',
                imageUrl: 'https://cdn.example/portrait.webp',
                imageDarkUrl: 'https://cdn.example/portrait-dark.webp',
                imageFill: true,
                bannerUrl: null,
                bannerDarkUrl: null,
                unread: true,
            }),
        ])
    })

    it('asks nothing about clients in a workspace of its own', async () => {
        const fake = db(account())
        await readWorkspaceChangelog({ supabase: fake.client, userId: 'user', workspace: workspace() }, 'app', 'en')
        expect(fake.chainsOn('changelog_entries')[0].some(call => call.args[0] === 'for_clients')).toBe(false)
    })

    it('leaves out what speaks of a Chief of Staff the workspace has not', async () => {
        mocks.chiefOfStaff = false
        const entries = [withVisuals('chief', 'Your Chief of Staff can call', 'It rings.'), withVisuals('brain', 'Diagrams in the Brain', 'Draw them.')]
        const feed = await readWorkspaceChangelog({ supabase: db(account(), entries).client, userId: 'user', workspace: managed }, 'app', 'en')
        expect(feed.entries.map(({ slug }) => slug)).toEqual(['brain'])
    })

    it('stays silent rather than speak in the name of Rerun when the brand is unknown', async () => {
        mocks.brand = RERUN_BRAND
        const fake = db(account())
        expect((await readWorkspaceChangelog({ supabase: fake.client, userId: 'user', workspace: managed }, 'app', 'en')).entries).toEqual([])
        expect(fake.chainsOn('changelog_entries')).toEqual([])
    })
})

describe('markChangelogSeen', () => {
    it('moves the cursor of its side only', async () => {
        const fake = db(account())
        await markChangelogSeen(fake.client, 'user', LATER, 'mobile')
        expect(fake.writes('users').map(write => write.payload)).toEqual([{ mobile_changelog_seen_at: LATER }])
    })

    it('never moves it back', async () => {
        const fake = db(account({ mobile_changelog_seen_at: LATER }))
        await markChangelogSeen(fake.client, 'user', SEEN, 'mobile')
        expect(fake.writes('users')).toEqual([])
    })

    it('throws when the write fails, so the caller sees it', async () => {
        const fake = fakeSupabase((_table, calls) => (calls.some(call => call.method === 'update') ? { error: { message: 'boom' } } : { data: account() }))
        await expect(markChangelogSeen(fake.client, 'user', LATER, 'mobile')).rejects.toThrow('boom')
    })
})
