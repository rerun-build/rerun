'use client'

import { useCan } from '@/hooks/useCan'
import { track } from '@rerun/analytics/client'
import { RERUN_CLOUD } from '@rerun/cloud/edition'
import { planNudgeDue, RERUN_CONNECTION_ID } from '@rerun/contracts'
import { useEffect, useEffectEvent, useRef, useState } from 'react'

import { recordPlanNudgeShownAction } from '@/app/api/_actions/foreman-subscription-offer.actions'
import { useClaudePlanOffered, useNeedsPlanToConnect } from '@/components/connections/NoPlanNotice'
import { isOfferedPlan, type OfferedPlan } from '@/components/foreman/widgets/SubscriptionOfferCard'
import { useActiveMinutes } from '@/hooks/useActiveMinutes'
import { refreshWorkspaceConnections, useWorkspaceConnections } from '@/hooks/useWorkspaceConnections'
import { planProviders } from '@/lib/engine/ai-sources'
import type { ForemanAnswers } from '@/lib/foreman/phase'
import { useSession } from '@/supabase/session/SessionProvider'
import { useWorkspaceSettingsStore } from '@/stores/workspace-settings.store'

import { PlanNudgeDialog } from './PlanNudgeDialog'

// The pop-in that offers to connect an AI plan, without waiting for the Chief of Staff to bring it up:
// only a role that manages the AI providers connects one, and only once the onboarding is over.
export function PlanNudge() {
    const { workspace } = useSession()
    const canConnect = useCan('ai.providers')
    const needsPlan = useNeedsPlanToConnect()
    if (!RERUN_CLOUD || !canConnect || needsPlan || !workspace?.onboarded_at) return null
    return <PlanNudgeClock key={workspace.id} workspaceId={workspace.id} />
}

function PlanNudgeClock({ workspaceId }: { workspaceId: number }) {
    const { workspaceAnswers, refreshWorkspaceAnswers } = useSession()
    const { activeMinutes, sessionMinutes, at } = useActiveMinutes(workspaceId)
    const [shown, setShown] = useState<{ open: boolean; plans: OfferedPlan[]; show: number } | null>(null)
    // Once a visit, even when an effect runs twice (React's strict mode) before `shown` is set.
    const opened = useRef(false)
    const settings = useWorkspaceSettingsStore.getState

    const shownAt = (workspaceAnswers as ForemanAnswers | null)?.foreman?.subscriptionOffer?.nudgeShownAt ?? []
    const due = !!workspaceAnswers && !shown && planNudgeDue({ shownAt, activeMinutes, sessionMinutes, now: at })

    // The hub keeps the show first and refuses it when another tab or device just had one: only a kept
    // show opens, and the notes are read again either way so this tab stops counting on stale ones.
    const open = async (plans: OfferedPlan[]) => {
        if (opened.current) return
        opened.current = true
        const kept = await recordPlanNudgeShownAction().catch(err => {
            console.error('Failed to keep the plan pop-in as shown', err)
            return null
        })
        refreshWorkspaceAnswers?.()
        if (!kept?.recorded) return
        const show = kept.shownAt.length
        setShown({ open: true, plans, show })
        track('plan_nudge_shown', { show, plans })
    }
    const leave = (then: () => void) => {
        setShown(current => current && { ...current, open: false })
        then()
    }

    return (
        <>
            {due && <PlanNudgeWhenFree minute={sessionMinutes} onReady={plans => void open(plans)} />}
            <PlanNudgeDialog
                open={!!shown?.open}
                plans={shown?.plans ?? []}
                onConnect={plan =>
                    leave(() => {
                        track('connection_cta_clicked', { source: `plan_nudge_${plan}` })
                        settings().addAiProvider(plan)
                    })
                }
                onApiKey={() =>
                    leave(() => {
                        track('connection_cta_clicked', { source: 'plan_nudge_key' })
                        settings().openAiProviders('keys')
                    })
                }
                onLater={() => leave(() => track('plan_nudge_later', { show: shown?.show ?? 1 }))}
            />
        </>
    )
}

// Asks for the connections only once the pop-in is due, and reads them again before opening: a plan
// plugged in from another tab or device since this one loaded never reaches it otherwise. An empty
// list without the Rerun connection is a machine that did not answer, not a workspace with nothing
// plugged in. Another dialog on screen puts it off to the next minute.
function PlanNudgeWhenFree({ minute, onReady }: { minute: number; onReady: (plans: OfferedPlan[]) => void }) {
    const { connections, opencodeOffered, grokOffered, antigravityOffered, kimiOffered, microsoftOffered, loading } = useWorkspaceConnections()
    const claudePlanOffered = useClaudePlanOffered()
    const [fresh, setFresh] = useState(false)

    const plans = planProviders(opencodeOffered, { claude: claudePlanOffered, grok: grokOffered, antigravity: antigravityOffered, kimi: kimiOffered, microsoft: microsoftOffered }).filter(isOfferedPlan)
    const answered = connections.some(connection => connection.id === RERUN_CONNECTION_ID)
    const ownConnected = connections.some(connection => connection.connected && connection.id !== RERUN_CONNECTION_ID)
    const ready = !loading && answered && !ownConnected && plans.length > 0

    const offer = useEffectEvent(() => onReady(plans))
    useEffect(() => {
        if (!ready || document.querySelector('[role="dialog"], [role="alertdialog"]')) return
        if (fresh) offer()
        else void refreshWorkspaceConnections().then(() => setFresh(true), () => setFresh(true))
    }, [ready, minute, fresh])

    return null
}
