'use server'

import { getLocale } from 'next-intl/server'

import { requireWorkspaceContext } from '@/app/api/_auth/ownership'
import { isChangelogFeedSide, markChangelogSeen, readWorkspaceChangelog, type ChangelogFeed, type ChangelogFeedSide } from '@/lib/changelog/feed.server'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { getSessionIdentity } from '@/supabase/session/getServerSession'

// The app's feed: what Rerun ships for the web.
export async function listChangelogAction(): Promise<ChangelogFeed> {
    return readWorkspaceChangelog(await requireWorkspaceContext(), 'app', await getLocale())
}

export async function markChangelogSeenAction(seenAt: string, side: ChangelogFeedSide): Promise<void> {
    if (!isChangelogFeedSide(side)) return
    const identity = await getSessionIdentity()
    if (!identity || identity.is_anonymous) return
    await markChangelogSeen(createServiceRoleClient(), identity.id, seenAt, side)
}
