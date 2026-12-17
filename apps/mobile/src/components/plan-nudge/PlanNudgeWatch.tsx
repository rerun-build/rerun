import { bestEffort, planNudgeDue, RERUN_CONNECTION_ID } from '@rerun/contracts'
import * as SecureStore from 'expo-secure-store'
import { router, usePathname } from 'expo-router'
import { useEffect, useMemo, useState } from 'react'
import { AppState } from 'react-native'

import { fetchAiConnections } from '@/api/aiConnections'
import type { Caller } from '@/api/client'
import { fetchPlanNudge, recordPlanNudgeShown } from '@/api/plan-nudge'
import { useAuth, useCan } from '@/auth/AuthProvider'
import { cachedAiConnections } from '@/data/local-cache'
import { track } from '@/lib/analytics'

const MINUTE_MS = 60_000

const activeMinutesKey = (workspaceId: number) => `rerun.active-minutes.${workspaceId}`

function storedMinutes(workspaceId: number): number {
    try {
        const value = Number(SecureStore.getItem(activeMinutesKey(workspaceId)))
        return Number.isFinite(value) && value > 0 ? value : 0
    } catch {
        return 0
    }
}

// Over the Home or a chat only: never on top of a sheet the person opened.
function quietScreen(pathname: string): boolean {
    return pathname === '/' || pathname.startsWith('/chat/')
}

// The web's PlanNudge: after a while of use, the sheet that offers whoever may connect AI providers, in
// a workspace that runs on nothing of its own, to connect its AI plan. The count of shows is the workspace's, shared with the web.
export function PlanNudgeWatch() {
    const { session, me } = useAuth()
    const allowed = useCan('ai.providers')
    const accessToken = session?.access_token
    const workspaceId = me?.workspace.id
    if (!allowed || !accessToken || !workspaceId) return null
    return <PlanNudgeClock key={workspaceId} accessToken={accessToken} workspaceId={workspaceId} />
}

function PlanNudgeClock({ accessToken, workspaceId }: Caller) {
    const caller = useMemo(() => ({ accessToken, workspaceId }), [accessToken, workspaceId])
    const pathname = usePathname()
    const [minutes, setMinutes] = useState(() => ({ active: storedMinutes(caller.workspaceId), session: 0, at: 0 }))
    const [shownAt, setShownAt] = useState<string[] | null>(null)
    const [settled, setSettled] = useState(false)

    useEffect(() => {
        const timer = setInterval(() => {
            if (AppState.currentState !== 'active') return
            const at = Date.now()
            setMinutes(current => {
                const active = current.active + 1
                bestEffort(SecureStore.setItemAsync(activeMinutesKey(caller.workspaceId), String(active)), 'mobile.plan-nudge.minutes')
                return { active, session: current.session + 1, at }
            })
        }, MINUTE_MS)
        return () => clearInterval(timer)
    }, [caller.workspaceId])

    useEffect(() => {
        bestEffort(
            fetchPlanNudge(caller).then(state => setShownAt(state.shownAt)),
            'mobile.plan-nudge.read'
        )
    }, [caller])

    const due = !settled && shownAt !== null && planNudgeDue({ shownAt, activeMinutes: minutes.active, sessionMinutes: minutes.session, now: minutes.at })

    useEffect(() => {
        if (!due || !quietScreen(pathname) || shownAt === null) return
        let cancelled = false
        // Through the cache the sheet opens on, so its plans are there from its first frame. A connection
        // turned away still counts as plugged in: it wants signing in again, not a second one.
        bestEffort(
            cachedAiConnections(caller.workspaceId)
                .load(() => fetchAiConnections(caller))
                .then(async view => {
                    if (cancelled) return
                    setSettled(true)
                    const answered = view.connections.some(connection => connection.id === RERUN_CONNECTION_ID)
                    const ownConnected = view.connections.some(connection => connection.id !== RERUN_CONNECTION_ID && connection.credentialOnFile)
                    const plans = view.addable.filter(entry => entry.kind === 'plan').map(entry => entry.provider)
                    if (!answered || ownConnected || plans.length === 0) return
                    // The hub refuses the show when the web or another phone just had one.
                    const kept = await recordPlanNudgeShown(caller)
                    setShownAt(kept.shownAt)
                    if (!kept.recorded) return
                    const show = kept.shownAt.length
                    track('plan_nudge_shown', { show, plans })
                    router.push({ pathname: '/plan-nudge', params: { show: String(show) } })
                }),
            'mobile.plan-nudge.connections'
        )
        return () => {
            cancelled = true
        }
    }, [due, pathname, minutes.session, caller, shownAt])

    return null
}
