import { activityOfDoing, holdActivities, type HeldActivity, type KnownDoing, type ThreadActivity } from '@rerun/contracts'
import { useEffect, useMemo, useState } from 'react'
import { useTranslations } from 'use-intl'

import { useAppActive } from '@/lib/use-app-active'

const POLL_MS = 4_000

const NONE: readonly HeldActivity[] = []
const NOTHING_KNOWN: ReadonlyMap<string, ThreadActivity> = new Map()

/**
 * What is being done right now on each line of a list (a thread, a coworker), by its id, as the web reads
 * it. `read` is asked again every few seconds while the app is in front of the person, and is null while
 * there is nothing to ask. Kept from one render to the next by its caller: a new one starts the count again.
 * A read still waiting for its answer is not asked twice: it counts as a failed one, so that a stuck network
 * leaves no stale activity.
 */
export function useActivityPoll(read: (() => Promise<readonly KnownDoing[]>) | null): ReadonlyMap<string, ThreadActivity> {
    const tPhase = useTranslations('mobileChat.runPhase')
    const tMessages = useTranslations('mobileChat.messages')
    const tTools = useTranslations('tools')
    const ask = useAppActive() ? read : null
    const [activities, setActivities] = useState(NONE)
    if (!ask && activities !== NONE) setActivities(NONE)

    useEffect(() => {
        if (!ask) return
        let stopped = false
        let waiting = false
        const poll = async () => {
            if (waiting) return setActivities(held => holdActivities(held, null))
            waiting = true
            const answer = await ask().catch(() => null)
            waiting = false
            if (stopped) return
            setActivities(held => holdActivities(held, answer))
        }
        void poll()
        const timer = setInterval(() => void poll(), POLL_MS)
        return () => {
            stopped = true
            clearInterval(timer)
        }
    }, [ask])

    return useMemo(() => {
        if (activities.length === 0) return NOTHING_KNOWN
        const copy = { tools: tTools, thinking: tPhase('thinking'), writing: tPhase('writing'), runningTool: (tool: string) => tMessages('runningTool', { tool }) }
        return new Map(activities.map(({ id, doing }) => [id, activityOfDoing(doing, copy)]))
    }, [activities, tPhase, tMessages, tTools])
}
