import { activityOfDoing, holdActivities, type HeldActivity, type KnownDoing, type ThreadActivity } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useCallback, useMemo, useRef, useState } from 'react'

import { useVisibleInterval } from '@/hooks/useVisibleInterval'

const POLL_MS = 4_000

const NONE: readonly HeldActivity[] = []
const NOTHING_KNOWN: ReadonlyMap<string, ThreadActivity> = new Map()

/**
 * What is being done right now on each line of a list (a thread, a coworker), by its id. `read` is asked
 * again every few seconds while the page is seen, and is null while there is nothing to ask. Kept
 * from one render to the next by its caller: a new one starts the count again. A read still waiting for its
 * answer is not asked twice: it counts as a failed one, so that a stuck network leaves no stale activity.
 */
export function useActivityPoll(read: (() => Promise<readonly KnownDoing[]>) | null): ReadonlyMap<string, ThreadActivity> {
    const t = useTranslations('agent.threadBranch')
    const tActivity = useTranslations('chat.activity')
    const tTools = useTranslations('tools')
    const [activities, setActivities] = useState(NONE)
    if (!read && activities !== NONE) setActivities(NONE)

    const waiting = useRef<typeof read>(null)
    const poll = useCallback(async () => {
        if (!read) return
        if (waiting.current === read) return setActivities(held => holdActivities(held, null))
        waiting.current = read
        const answer = await read().catch(() => null)
        if (waiting.current === read) waiting.current = null
        setActivities(held => holdActivities(held, answer))
    }, [read])
    useVisibleInterval(poll, read ? POLL_MS : null)

    return useMemo(() => {
        if (activities.length === 0) return NOTHING_KNOWN
        const copy = { tools: tTools, thinking: t('thinking'), writing: t('writing'), runningTool: (tool: string) => tActivity('runningTool', { tool }) }
        return new Map(activities.map(({ id, doing }) => [id, activityOfDoing(doing, copy)]))
    }, [activities, t, tActivity, tTools])
}
