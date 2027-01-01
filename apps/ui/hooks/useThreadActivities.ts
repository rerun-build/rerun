import { activityOfDoing, holdActivities, type HeldActivity, type ThreadActivity, type ThreadRow } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useCallback, useMemo, useState } from 'react'

import { useVisibleInterval } from '@/hooks/useVisibleInterval'
import { readBootPartFor } from '@/lib/boot/read-boot-part'

const POLL_MS = 4_000

const NONE: readonly HeldActivity[] = []
const NOTHING_KNOWN: ReadonlyMap<string, ThreadActivity> = new Map()

/**
 * What the coworker is doing right now in each running thread of General, by thread id. Asked again
 * every few seconds, only while General is on screen and one of its threads runs. A thread left out (an
 * older engine, a machine that does not answer) shows as at work, without saying at what.
 */
export function useThreadActivities(agentId: string, threads: readonly ThreadRow[] | undefined, onScreen: boolean): ReadonlyMap<string, ThreadActivity> {
    const t = useTranslations('agent.threadBranch')
    const tActivity = useTranslations('chat.activity')
    const tTools = useTranslations('tools')
    const [activities, setActivities] = useState(NONE)
    const polls = onScreen && !!threads?.some(thread => thread.status === 'working')
    if (!polls && activities !== NONE) setActivities(NONE)

    const read = useCallback(async () => {
        const answer = await readBootPartFor('agentActivity', agentId).catch(() => null)
        setActivities(held => holdActivities(held, answer))
    }, [agentId])
    useVisibleInterval(read, polls ? POLL_MS : null)

    return useMemo(() => {
        if (activities.length === 0) return NOTHING_KNOWN
        const copy = { tools: tTools, thinking: t('thinking'), writing: t('writing'), runningTool: (tool: string) => tActivity('runningTool', { tool }) }
        return new Map(activities.map(({ threadId, doing }) => [threadId, activityOfDoing(doing, copy)]))
    }, [activities, t, tActivity, tTools])
}
