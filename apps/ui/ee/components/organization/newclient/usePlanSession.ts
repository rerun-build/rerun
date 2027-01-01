'use client'

import type { Currency } from '@rerun/contracts'
import { reportAdConversion } from '@rerun/contracts/browser'
import { track } from '@rerun/analytics/client'
import { useEffect, useRef, useState } from 'react'

import { startPlanCheckoutAction } from '@/ee/actions/organization-start.actions'
import type { Refusal } from '@/hooks/useErrorText'

import { attempt } from '../attempt'

// `key`: the client, the trial and the currency it is for. The count of workspaces moves on the open session instead.
type WantedPlan = { key: string; trial: boolean; currency: Currency; workspaces: number; form: () => FormData }
export type PlanSession = { key: string; sessionId: string; clientSecret: string; workspaces: number }

type Opened = { session: PlanSession } | { key: string; refusal: Refusal }

// The checkout of the plan, opened with its dialog and kept while the client stays the same: closing the dialog and
// coming back finds the card as it was typed.
export function usePlanSession(wanted: WantedPlan | null) {
    const [opened, setOpened] = useState<Opened | null>(null)
    const latest = useRef(wanted)
    useEffect(() => {
        latest.current = wanted
    })
    const key = wanted?.key ?? null
    const known = opened && ('session' in opened ? opened.session.key : opened.key) === key ? opened : null
    const missing = key !== null && !known

    useEffect(() => {
        const plan = latest.current
        if (!missing || !plan) return
        let left = false
        const form = plan.form()
        form.append('workspaces', String(plan.workspaces))
        form.append('trial', String(plan.trial))
        form.append('currency', plan.currency)
        void attempt(() => startPlanCheckoutAction(form)).then(result => {
            if (left) return
            if (!result.ok) {
                track('white_label_client_failed', { stage: 'before_card', error_code: result.code ?? 'generic' })
                return setOpened({ key: plan.key, refusal: result })
            }
            reportAdConversion(result.adConversion)
            setOpened({ session: { key: plan.key, sessionId: result.sessionId, clientSecret: result.clientSecret, workspaces: plan.workspaces } })
        })
        return () => {
            left = true
        }
    }, [missing, key])

    return { session: known && 'session' in known ? known.session : null, refusal: known && 'refusal' in known ? known.refusal : null, retry: () => setOpened(null) }
}
