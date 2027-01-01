import { activityOfDoing, holdActivities, type HeldActivity, type ThreadActivity } from '@rerun/contracts'
import { useEffect, useMemo, useState } from 'react'
import { useTranslations } from 'use-intl'

import { fetchThreadActivities } from '@/api/chat'
import type { Caller } from '@/api/client'
import { useAppActive } from '@/lib/use-app-active'

import type { ThreadItem } from './general-threads'

const POLL_MS = 4_000

const NONE: readonly HeldActivity[] = []
const NOTHING_KNOWN: ReadonlyMap<string, ThreadActivity> = new Map()

/**
 * What the coworker is doing right now in each running thread of General, by thread id, as the web reads
 * it: asked again every few seconds, only while General is in front of the person and one of its threads
 * runs. A thread left out (an older hub or engine, no network) shows as at work, without saying at what.
 */
export function useThreadActivities(caller: Caller | null, agentId: string, threads: readonly ThreadItem[] | undefined, onScreen: boolean): ReadonlyMap<string, ThreadActivity> {
    const tPhase = useTranslations('mobileChat.runPhase')
    const tMessages = useTranslations('mobileChat.messages')
    const tTools = useTranslations('tools')
    const appActive = useAppActive()
    const [activities, setActivities] = useState(NONE)
    const accessToken = caller?.accessToken
    const workspaceId = caller?.workspaceId
    const polls = onScreen && appActive && !!threads?.some(thread => thread.status === 'working')
    if (!polls && activities !== NONE) setActivities(NONE)

    useEffect(() => {
        if (!polls || !accessToken || !workspaceId) return
        let stopped = false
        const read = async () => {
            const answer = await fetchThreadActivities({ accessToken, workspaceId }, agentId).catch(() => null)
            if (stopped) return
            setActivities(held => holdActivities(held, answer))
        }
        void read()
        const timer = setInterval(() => void read(), POLL_MS)
        return () => {
            stopped = true
            clearInterval(timer)
        }
    }, [polls, accessToken, workspaceId, agentId])

    return useMemo(() => {
        if (activities.length === 0) return NOTHING_KNOWN
        const copy = { tools: tTools, thinking: tPhase('thinking'), writing: tPhase('writing'), runningTool: (tool: string) => tMessages('runningTool', { tool }) }
        return new Map(activities.map(({ threadId, doing }) => [threadId, activityOfDoing(doing, copy)]))
    }, [activities, tPhase, tMessages, tTools])
}
