import { type CoworkerDomainView } from '@rerun/contracts'
import { useFocusEffect } from 'expo-router'
import { useCallback, useState } from 'react'

import { fetchCoworkerDomain } from '@/api/coworker-domain'
import { useAuth } from '@/auth/AuthProvider'

// The domain the coworkers' addresses are on, read each time the screen comes back on top. Null until
// it is read, and for good where the caller may not read it (a member) or no workspace has a domain
// of its own (an organization's): the settings then show no Email row.
export function useCoworkerDomain(): CoworkerDomainView | null {
    const { session, me } = useAuth()
    const accessToken = session?.access_token
    const workspaceId = me?.workspace.id
    const [view, setView] = useState<CoworkerDomainView | null>(null)

    useFocusEffect(
        useCallback(() => {
            if (!accessToken || !workspaceId) return
            let alive = true
            fetchCoworkerDomain({ accessToken, workspaceId }).then(
                next => alive && setView(next),
                () => alive && setView(null)
            )
            return () => {
                alive = false
            }
        }, [accessToken, workspaceId])
    )
    return view
}
