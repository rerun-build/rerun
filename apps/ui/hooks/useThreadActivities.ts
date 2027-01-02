import type { ThreadActivity, ThreadRow } from '@rerun/contracts'
import { useCallback } from 'react'

import { useActivityPoll } from '@/hooks/useActivityPoll'
import { readBootPartFor } from '@/lib/boot/read-boot-part'

/**
 * What the coworker is doing right now in each running thread of General, by thread id. Asked only while
 * General is on screen and one of its threads runs. A thread left out (an older engine, a machine that
 * does not answer) shows as at work, without saying at what.
 */
export function useThreadActivities(agentId: string, threads: readonly ThreadRow[] | undefined, onScreen: boolean): ReadonlyMap<string, ThreadActivity> {
    const read = useCallback(async () => (await readBootPartFor('agentActivity', agentId)).activities.map(({ threadId, doing }) => ({ id: threadId, doing })), [agentId])
    return useActivityPoll(onScreen && threads?.some(thread => thread.status === 'working') ? read : null)
}
