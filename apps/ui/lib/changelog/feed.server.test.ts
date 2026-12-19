import { describe, expect, it } from 'vitest'

import { fakeSupabase } from '@/test/supabase-fake'

import { markChangelogSeen, readChangelogFeed, readWorkspaceChangelog } from './feed.server'
import { changelogSourceHash } from './translations'

const SEEN = '2026-12-01T00:00:00.000Z'
const LATER = '2026-12-10T00:00:00.000Z'

const entry = (slug: string, published_at: string, translations: object = {}) => ({ id: slug, slug, title: slug, body_md: 'Body.', image_url: null, image_dark_url: null, dialog_image_url: null, dialog_image_dark_url: null, image_alt: null, translations, published_at })

type Account = { signed_up_at: string | null; changelog_seen_at: string; organization_changelog_seen_at: string; mobile_changelog_seen_at: string }

function db(user: Account | null, entries = [entry('newer', '2026-12-05T00:00:00.000Z'), entry('older', '2026-11-20T00:00:00.000Z')]) {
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

    it('reads nothing for a workspace an organization runs, nor one still in onboarding', async () => {
        for (const overrides of [{ organization_id: 'org-nordlys' }, { onboarded_at: null }]) {
            const fake = db(account())
            expect(await readWorkspaceChangelog({ supabase: fake.client, userId: 'user', workspace: workspace(overrides) }, 'mobile', 'en')).toEqual({ entries: [], seenAt: null, side: 'mobile' })
            expect(fake.chainsOn('changelog_entries')).toEqual([])
        }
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
