'use client'

import { useEffect, useRef } from 'react'

import { listChangelogAction } from '@/app/api/_actions/changelog.actions'
import { useChangelogStore } from '@/stores/changelog.store'

// Loads the feed once per person: the corner card and the menu read it, nothing opens on its own.
// `ready` waits until nothing else holds the screen (the auth wall, an onboarding, a deep link).
export function useChangelogFeed(userId: string | undefined, ready: boolean) {
    const handledUser = useRef<string | null>(null)

    useEffect(() => {
        if (!userId || !ready || handledUser.current === userId) return
        handledUser.current = userId

        void listChangelogAction()
            .then(feed => {
                if (handledUser.current === userId) useChangelogStore.getState().setFeed(feed)
            })
            .catch(() => undefined)
    }, [userId, ready])
}
