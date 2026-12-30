import { bestEffort, type WhatsNewEntry, type WhatsNewFeed } from '@rerun/contracts'
import { useMemo } from 'react'

import { fetchWhatsNew, markWhatsNewSeen } from '@/api/changelog'
import { useAuth } from '@/auth/AuthProvider'
import { putHub, useHub } from '@/data/hub-store'
import { currentLocale } from '@/i18n/translator'
import { useStableCallback } from '@/lib/use-stable-callback'

const NO_ENTRIES: WhatsNewEntry[] = []

const newestOf = (entries: readonly WhatsNewEntry[]) => entries.reduce((newest, entry) => (Date.parse(entry.publishedAt) > Date.parse(newest) ? entry.publishedAt : newest), entries[0].publishedAt)

// The announcements written for the phone, those it has not shown yet, and the way to mark the shown ones
// read: on the hub, which keeps the phone's cursor, and in the cache, so nothing offers them again.
export function useWhatsNew(): { entries: WhatsNewEntry[]; unread: WhatsNewEntry[]; markRead: (shown: readonly WhatsNewEntry[]) => void } {
    const { session, me } = useAuth()
    const accessToken = session?.access_token
    const workspaceId = me?.workspace.id
    const key = accessToken && workspaceId !== undefined ? `whats-new:${workspaceId}` : null
    const { value } = useHub(key, () => fetchWhatsNew({ accessToken: accessToken!, workspaceId: workspaceId! }, currentLocale()))
    const unread = useMemo(() => value?.entries.filter(entry => entry.unread) ?? NO_ENTRIES, [value])

    const markRead = useStableCallback((shown: readonly WhatsNewEntry[]) => {
        if (!key || !value || shown.length === 0) return
        const seenAt = newestOf(shown)
        const read: WhatsNewFeed = { entries: value.entries.map(entry => (Date.parse(entry.publishedAt) <= Date.parse(seenAt) ? { ...entry, unread: false } : entry)) }
        putHub(key, read)
        bestEffort(markWhatsNewSeen({ accessToken: accessToken!, workspaceId: workspaceId! }, seenAt), 'mobile.whats-new.seen')
    })

    return { entries: value?.entries ?? NO_ENTRIES, unread, markRead }
}
