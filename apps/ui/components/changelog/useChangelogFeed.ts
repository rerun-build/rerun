'use client'

import { bestEffort } from '@rerun/contracts'
import { useLocale } from 'next-intl'
import { useEffect, useRef } from 'react'

import type { ChangelogFeed } from '@/lib/changelog/feed.server'
import { useChangelogStore } from '@/stores/changelog.store'
import { readBootPart } from '@/lib/boot/read-boot-part'

const readAppFeed = () => readBootPart('changelog')

// Loads the feed once per person: the corner card and the menu read it, nothing opens on its own.
// `ready` waits until nothing else holds the screen (the auth wall, an onboarding, a deep link). `load`
// says whose feed it is: the app's by default, the organization console's there. A new interface
// language reads it again: switching languages refreshes the page without emptying the store.
export function useChangelogFeed(userId: string | undefined, ready: boolean, load: () => Promise<ChangelogFeed> = readAppFeed) {
    const locale = useLocale()
    const handledFeed = useRef<string | null>(null)

    useEffect(() => {
        const feedKey = userId ? `${userId}:${locale}` : null
        if (!feedKey || !ready || handledFeed.current === feedKey) return
        handledFeed.current = feedKey

        bestEffort(
            load().then(feed => {
                if (handledFeed.current === feedKey) useChangelogStore.getState().setFeed(feed)
            }),
            'changelog: read the feed',
        )
    }, [userId, locale, ready, load])

    useEffect(
        () => () => {
            handledFeed.current = null
            useChangelogStore.getState().clear()
        },
        [load],
    )
}
