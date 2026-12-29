import 'server-only'

import { capChangelogWeeks, PUBLIC_SIDE, type Brand } from '@rerun/contracts'

import { organizationReader } from '@/lib/brand/help-center.server'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMany } from '@/supabase/supabase-helpers'

import { CHANGELOG_VIEW_COLUMNS, clientEntryView, type ClientUpdate } from './feed.server'

// The caps of rerun.build/changelog.
const MAX_ANNOUNCEMENTS = 200
const MAX_SMALL_CHANGES = 300
const COPY_TTL_MS = 5 * 60 * 1000

type PublishedEntries = Awaited<ReturnType<typeof readPublishedEntries>>
let copy: { entries: PublishedEntries; at: number } | null = null

async function readPublishedEntries() {
    const supabase = createServiceRoleClient()
    const published = { published_at: { lte: new Date().toISOString() }, audience: PUBLIC_SIDE, for_clients: true }
    const newestFirst = { column: 'published_at', ascending: false } as const
    const [announcements, smallChanges] = await Promise.all([
        selectMany(supabase, 'changelog_entries', CHANGELOG_VIEW_COLUMNS, { ...published, level: 'highlight' }, newestFirst, MAX_ANNOUNCEMENTS),
        selectMany(supabase, 'changelog_entries', CHANGELOG_VIEW_COLUMNS, { ...published, level: ['improvement', 'fix'] }, newestFirst, MAX_SMALL_CHANGES + 1),
    ])
    const error = announcements.error ?? smallChanges.error
    if (error) throw new Error(error.message)
    const small = capChangelogWeeks(smallChanges.data ?? [], MAX_SMALL_CHANGES, entry => entry.published_at ?? '')
    return [...(announcements.data ?? []), ...small].sort((a, b) => Date.parse(b.published_at ?? '') - Date.parse(a.published_at ?? ''))
}

// Anyone may open the page: the entries, the same for every organization, are read once every few minutes.
async function publishedEntries(): Promise<PublishedEntries> {
    if (copy && Date.now() - copy.at < COPY_TTL_MS) return copy.entries
    const entries = await readPublishedEntries()
    copy = { entries, at: Date.now() }
    return entries
}

// Every update meant for the clients of an organization, newest first, in its name.
export async function organizationChangelog(organizationId: string, brand: Brand, locale: string): Promise<ClientUpdate[]> {
    const [entries, reader] = await Promise.all([publishedEntries(), organizationReader(organizationId)])
    return entries.flatMap(entry => clientEntryView(entry, locale, { brand, reader }) ?? [])
}
