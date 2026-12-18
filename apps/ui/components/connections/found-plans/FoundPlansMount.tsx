'use client'

import { track } from '@rerun/analytics/client'
import { RERUN_CLOUD } from '@rerun/cloud/edition'
import { bestEffort, RERUN_CONNECTION_ID } from '@rerun/contracts'
import { useClientValue } from '@rerun/ui/primitives'
import { useEffect, useRef, useState } from 'react'

import { useClaudePlanOffered, useNeedsPlanToConnect } from '@/components/connections/NoPlanNotice'
import { isOfferedPlan, type OfferedPlan } from '@/components/foreman/widgets/SubscriptionOfferCard'
import { refreshWorkspaceConnections, useWorkspaceConnections } from '@/hooks/useWorkspaceConnections'
import { desktopShell, isDesktopShell } from '@/lib/desktop-shell/client'
import { useCan } from '@/hooks/useCan'
import { useSession } from '@/supabase/session/SessionProvider'
import { useWorkspaceSettingsStore } from '@/stores/workspace-settings.store'

import { FoundPlansPairDialog } from './FoundPlansPairDialog'

// The desktop app offers, once, to connect an AI plan it found signed in on this computer: to a role
// that connects AI providers, once the onboarding is over, with no plan plugged in yet. "Connect"
// opens that provider's own sign-in; the detection never reads a token. Mounted beside PlanNudge
// (RER-1053), which it precedes (it opens right after onboarding, the nudge waits for 25 min of use)
// and makes moot once a plan is in.
export function FoundPlans() {
    const isDesktop = useClientValue(isDesktopShell, false)
    const { workspace } = useSession()
    const canConnect = useCan('ai.providers')
    const needsPlan = useNeedsPlanToConnect()
    if (!RERUN_CLOUD || !isDesktop || !canConnect || needsPlan || !workspace?.onboarded_at) return null
    return <FoundPlansLoader key={workspace.id} workspaceId={workspace.id} />
}

const seenKey = (workspaceId: number) => `rerun.foundPlans.seen.${workspaceId}`

const RETRY_MS = 60_000

function FoundPlansLoader({ workspaceId }: { workspaceId: number }) {
    const { connections, loading } = useWorkspaceConnections()
    const claudeOffered = useClaudePlanOffered()
    const [found, setFound] = useState<OfferedPlan[] | null>(null)
    const [shown, setShown] = useState<{ open: boolean; plans: OfferedPlan[] } | null>(null)
    const [retry, setRetry] = useState(0)
    const opened = useRef(false)
    const refreshed = useRef(false)
    const settings = useWorkspaceSettingsStore.getState

    // The CLIs signed in on this computer, read once. Only plans with an official sign-in reach here.
    useEffect(() => {
        if (localStorage.getItem(seenKey(workspaceId))) return
        const shell = desktopShell('aiPlans')
        if (!shell?.aiPlans) return
        let live = true
        bestEffort(
            shell.aiPlans.get().then(plans => {
                if (live) setFound(plans.filter(plan => plan.installed && plan.signedIn && isOfferedPlan(plan.provider)).map(plan => plan.provider))
            }),
            'found-plans:read',
        )
        return () => {
            live = false
        }
    }, [workspaceId])

    // Opens once the connections have loaded and say nothing of this computer's plans is plugged in
    // yet. An empty list without the Rerun connection is a machine that did not answer, not an empty
    // workspace: it is asked again once, then waited for, since a workspace without a machine answers
    // that same empty list every time. Another dialog on screen puts it off to the next minute.
    useEffect(() => {
        if (!found || found.length === 0 || loading || opened.current) return
        const answered = connections.some(connection => connection.id === RERUN_CONNECTION_ID)
        if (!answered) {
            if (!refreshed.current) {
                refreshed.current = true
                void refreshWorkspaceConnections()
            }
            return
        }
        const connected = new Set(connections.filter(connection => connection.connected && connection.id !== RERUN_CONNECTION_ID).map(connection => connection.provider))
        const plans = found.filter(plan => (claudeOffered || plan !== 'claude') && !connected.has(plan))
        if (plans.length === 0) {
            localStorage.setItem(seenKey(workspaceId), '1')
            opened.current = true
            return
        }
        if (document.querySelector('[role="dialog"], [role="alertdialog"]')) {
            const timer = setTimeout(() => setRetry(count => count + 1), RETRY_MS)
            return () => clearTimeout(timer)
        }
        opened.current = true
        localStorage.setItem(seenKey(workspaceId), '1')
        // Once, and only after reading the page: whether another dialog is already on screen.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setShown({ open: true, plans })
        track('found_plans_shown', { plans })
    }, [found, loading, connections, workspaceId, claudeOffered, retry])

    const leave = (then?: () => void) => {
        setShown(current => current && { ...current, open: false })
        then?.()
    }

    if (!shown) return null
    return (
        <FoundPlansPairDialog
            open={shown.open}
            plans={shown.plans}
            onConnect={plan =>
                leave(() => {
                    track('connection_cta_clicked', { source: `found_plans_${plan}` })
                    settings().addAiProvider(plan)
                })
            }
            onLater={() => leave(() => track('found_plans_later', { plans: shown.plans }))}
        />
    )
}
