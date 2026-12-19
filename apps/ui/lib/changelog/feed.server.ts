import 'server-only'
import { MOBILE_SIDE, RERUN_SIDE, WHITE_LABEL_SIDE } from '@rerun/contracts'
import type { SupabaseClient } from '@supabase/supabase-js'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import type { Database } from '@/app/api/database.types'
import { isManagedWorkspace } from '@/lib/workspace/managed'
import { selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'

import { localizedChangelogText } from './translations'

// The menu reopens the latest announcements, not the history: the rest is read on the public page.
const MAX_ENTRIES = 10

export type ChangelogEntryView = {
    id: string
    slug: string
    title: string
    bodyMd: string
    imageUrl: string | null
    imageDarkUrl: string | null
    imageAlt: string | null
    imageFill: boolean
    /** The 16:9 banner alone, for the corner card: the dialog visual above is a 5:6 portrait. */
    bannerUrl: string | null
    bannerDarkUrl: string | null
    publishedAt: string
    unread: boolean
}

export type ChangelogFeedSide = 'app' | 'console' | 'mobile'

export type ChangelogFeed = { entries: ChangelogEntryView[]; seenAt: string | null; side: ChangelogFeedSide }

const emptyFeed = (side: ChangelogFeedSide): ChangelogFeed => ({ entries: [], seenAt: null, side })

// Each feed has its own "already read" cursor: closing an entry of the app must not mark as read an
// older one of the console or the phone that the person has not seen yet, nor the other way round.
const FEED_SIDES = {
    app: { audiences: RERUN_SIDE, cursor: 'changelog_seen_at' },
    console: { audiences: WHITE_LABEL_SIDE, cursor: 'organization_changelog_seen_at' },
    mobile: { audiences: MOBILE_SIDE, cursor: 'mobile_changelog_seen_at' },
} as const

const CURSOR_COLUMNS = ['changelog_seen_at', 'organization_changelog_seen_at', 'mobile_changelog_seen_at'] as const

export const isChangelogFeedSide = (value: unknown): value is ChangelogFeedSide => typeof value === 'string' && Object.hasOwn(FEED_SIDES, value)

const cursorOf = (side: ChangelogFeedSide) => FEED_SIDES[side].cursor

// Only the announcements: an improvement or a fix is listed on the public page, never pushed in the app.
// Newest first: the popup only shows what is unread, the menu reopens the latest ones, and one read
// serves both. The client is a service role one, so RLS filters nothing: an account not yet signed up
// has nothing to read, and an unpublished entry must not leak. The text is the one of the person's
// interface language when the entry has it, English otherwise.
export async function readChangelogFeed(supabase: SupabaseClient<Database>, userId: string, side: ChangelogFeedSide, locale: string): Promise<ChangelogFeed> {
    const { audiences, cursor } = FEED_SIDES[side]
    const { data: me } = await selectMaybeSingle(supabase, 'users', ['signed_up_at', ...CURSOR_COLUMNS] as const, { id: userId })
    if (!me?.signed_up_at) return emptyFeed(side)
    const seenAt = me[cursor]

    const { data } = await selectMany(
        supabase,
        'changelog_entries',
        ['id', 'slug', 'title', 'body_md', 'image_url', 'image_dark_url', 'dialog_image_url', 'dialog_image_dark_url', 'image_alt', 'translations', 'published_at'] as const,
        { published_at: { lte: new Date().toISOString() }, audience: audiences, level: 'highlight' },
        { column: 'published_at', ascending: false },
        MAX_ENTRIES,
    )
    if (!data?.length) return { entries: [], seenAt, side }

    const seen = Date.parse(seenAt)
    const entries = data.flatMap<ChangelogEntryView>(entry => {
        if (!entry.published_at) return []
        const text = localizedChangelogText(entry, locale)
        return [
            {
                id: entry.id,
                slug: entry.slug,
                title: text.title,
                bodyMd: text.body_md,
                // The banner carries a tagline, and the popup already writes the title next to it. The two formats
                // do not mix: a popup visual without a dark version serves both themes, it does not fall back on the
                // dark banner.
                imageUrl: entry.dialog_image_url ?? entry.image_url,
                imageDarkUrl: entry.dialog_image_url ? entry.dialog_image_dark_url : entry.image_dark_url,
                imageAlt: text.image_alt,
                imageFill: entry.dialog_image_url !== null,
                bannerUrl: entry.image_url,
                bannerDarkUrl: entry.image_dark_url,
                publishedAt: entry.published_at,
                unread: Date.parse(entry.published_at) > seen,
            },
        ]
    })
    return { entries, seenAt, side }
}

// What Rerun ships, for Rerun's own customers, on the web or on the phone: a workspace an organization
// runs has none, and an account still in onboarding waits for it.
export async function readWorkspaceChangelog(ctx: Pick<WorkspaceContext, 'supabase' | 'userId' | 'workspace'>, side: 'app' | 'mobile', locale: string): Promise<ChangelogFeed> {
    if (isManagedWorkspace(ctx.workspace) || !ctx.workspace.onboarded_at) return emptyFeed(side)
    return readChangelogFeed(ctx.supabase, ctx.userId, side, locale)
}

// The cursor never moves back: two tabs, two phones, or a call that comes back late, must not reopen
// what has already been read. It is the person's, not a workspace's: the team of an organization reads
// its feed in the console, where there is no workspace open. The client is a service role one.
export async function markChangelogSeen(supabase: SupabaseClient<Database>, userId: string, seenAt: string, side: ChangelogFeedSide): Promise<void> {
    const cursor = cursorOf(side)
    const { data: me } = await selectMaybeSingle(supabase, 'users', CURSOR_COLUMNS, { id: userId })
    if (!me) return
    if (Date.parse(seenAt) <= Date.parse(me[cursor])) return

    const { error } = await supabase.from('users').update<Database['public']['Tables']['users']['Update']>({ [cursor]: seenAt }).eq('id', userId)
    if (error) throw new Error(error.message)
}
