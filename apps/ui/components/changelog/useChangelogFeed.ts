'use client'

import { bestEffort } from '@rerun/contracts'
import { useEffect, useRef } from 'react'

import { listChangelogAction } from '@/app/api/_actions/changelog.actions'
import type { ChangelogFeed } from '@/lib/changelog/feed.server'
import { useChangelogStore } from '@/stores/changelog.store'

// Loads the feed once per person: the corner card and the menu read it, nothing opens on its own.
// `ready` waits until nothing else holds the screen (the auth wall, an onboarding, a deep link). `load`
// says whose feed it is: the app's by default, the organization console's there.
export function useChangelogFeed(userId: string | undefined, ready: boolean, load: () => Promise<ChangelogFeed> = listChangelogAction) {
    const handledUser = useRef<string | null>(null)

    useEffect(() => {
        if (!userId || !ready || handledUser.current === userId) return
        handledUser.current = userId

        bestEffort(
            load().then(feed => {
                if (handledUser.current === userId) useChangelogStore.getState().setFeed(feed)
            }),
            'changelog: read the feed',
        )
    }, [userId, ready, load])

    useEffect(
        () => () => {
            handledUser.current = null
            useChangelogStore.getState().clear()
        },
        [load],
    )
}
