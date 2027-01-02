import type { ThreadActivity } from '@rerun/contracts'
import { useMemo } from 'react'

import { fetchThreadActivities } from '@/api/chat'
import type { Caller } from '@/api/client'
import { useActivityPoll } from '@/data/useActivityPoll'

import type { ThreadItem } from './general-threads'

/**
 * What the coworker is doing right now in each running thread of General, by thread id. Asked only while
 * General is in front of the person and one of its threads runs. A thread left out (an older hub or
 * engine, no network) shows as at work, without saying at what.
 */
export function useThreadActivities(caller: Caller | null, agentId: string, threads: readonly ThreadItem[] | undefined, onScreen: boolean): ReadonlyMap<string, ThreadActivity> {
    const accessToken = caller?.accessToken
    const workspaceId = caller?.workspaceId
    const running = onScreen && !!threads?.some(thread => thread.status === 'working')
    const read = useMemo(() => {
        if (!running || !accessToken || !workspaceId) return null
        return async () => (await fetchThreadActivities({ accessToken, workspaceId }, agentId)).activities.map(({ threadId, doing }) => ({ id: threadId, doing }))
    }, [running, accessToken, workspaceId, agentId])
    return useActivityPoll(read)
}
