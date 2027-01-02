import type { ThreadActivity } from '@rerun/contracts'
import { useFocusEffect } from 'expo-router'
import { useCallback, useMemo, useState } from 'react'

import { fetchTeamActivities } from '@/api/board'
import { useAuth } from '@/auth/AuthProvider'
import { coworkerStateOf, type HomeCoworker } from '@/components/home/board'
import { useActivityPoll } from '@/data/useActivityPoll'

/**
 * What each coworker of a list is doing right now, by its id, in one read for all of them. `listed`: the
 * ones with a row on screen. Asked only while the screen is in front of the person and one of them works.
 * A coworker left out (an older hub or engine, no network) keeps the title of its conversation.
 */
export function useCoworkerActivities(listed: readonly HomeCoworker[]): ReadonlyMap<string, ThreadActivity> {
    const { session, me } = useAuth()
    const accessToken = session?.access_token
    const workspaceId = me?.workspace.id
    const [focused, setFocused] = useState(true)
    useFocusEffect(
        useCallback(() => {
            setFocused(true)
            return () => setFocused(false)
        }, [])
    )
    const working = focused && listed.some(coworker => coworkerStateOf(coworker) === 'working')
    const read = useMemo(() => {
        if (!working || !accessToken || !workspaceId) return null
        return async () => (await fetchTeamActivities({ accessToken, workspaceId })).activities.map(({ agentId, doing }) => ({ id: agentId, doing }))
    }, [working, accessToken, workspaceId])
    return useActivityPoll(read)
}
