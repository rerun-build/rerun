'use client'

import { AGENT_SHARE_MAX_COWORKERS, callsLeftBehind, teamSharePlan, withPicked, type AgentShareInclude, type AgentSharePlan } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import * as React from 'react'

import { useErrorText } from '@/hooks/useErrorText'

import { useShareCreation, type ShareCreateResult, type ShareFlow, type ShareRefusal } from '../useShareAgentFlow'

type TeamCoworker = { id: string; name: string; description: string }

export type TeamBox = { id: string; name: string; members: TeamCoworker[] }

export type ShareTeamActions = {
    // One plan per coworker, in the order asked.
    plans: (agentIds: string[]) => Promise<{ ok: true; plans: AgentSharePlan[] } | ShareRefusal>
    create: (input: { agentIds: string[]; include: AgentShareInclude }) => Promise<ShareCreateResult>
}

export type ShareTeamFlow = {
    picked: TeamCoworker[]
    isPicked: (id: string) => boolean
    // One link carries no more coworkers than those picked.
    full: boolean
    toggle: (id: string) => void
    pickAll: (ids: string[], on: boolean) => void
    leftBehind: { from: TeamCoworker; to: TeamCoworker }[]
    // The same three switches as for one coworker, answering for everyone picked.
    share: ShareFlow
}

// The plan of each coworker, read off its machine the first time it is picked and kept while the dialog
// is open. A failed read is asked again on the next change of the selection.
function useCoworkerPlans(ids: string[], read: ShareTeamActions['plans']): { plans: ReadonlyMap<string, AgentSharePlan>; missing: boolean; error: string | null } {
    const failedRequest = useTranslations('agent.useShareAgentFlow')('failedRequest')
    const errorText = useErrorText()
    const [plans, setPlans] = React.useState<ReadonlyMap<string, AgentSharePlan>>(() => new Map())
    const [error, setError] = React.useState<string | null>(null)
    const asked = React.useRef(new Set<string>())
    const missingKey = ids.filter(id => !plans.has(id)).join(',')

    React.useEffect(() => {
        const wanted = missingKey.split(',').filter(id => id && !asked.current.has(id))
        if (wanted.length === 0) return
        const refused = (reason: string) => {
            for (const id of wanted) asked.current.delete(id)
            setError(reason)
        }
        for (const id of wanted) asked.current.add(id)
        setError(null)
        read(wanted).then(
            result => {
                if (result.ok) setPlans(current => new Map([...current, ...wanted.map((id, index) => [id, result.plans[index]] as const)]))
                else refused(errorText(result))
            },
            () => refused(failedRequest),
        )
    }, [missingKey, read, errorText, failedRequest])

    return { plans, missing: missingKey !== '', error: missingKey ? error : null }
}

// `actions` must keep its identity from one render to the next: a new one reads the plans again.
export function useShareTeamFlow({ boxes, initialIds, actions }: { boxes: TeamBox[]; initialIds: string[]; actions: ShareTeamActions }): ShareTeamFlow {
    const [ids, setIds] = React.useState<ReadonlySet<string>>(() => new Set(initialIds.slice(0, AGENT_SHARE_MAX_COWORKERS)))

    const members = React.useMemo(() => boxes.flatMap(box => box.members), [boxes])
    const picked = React.useMemo(() => members.filter(member => ids.has(member.id)), [members, ids])
    const { plans, missing, error } = useCoworkerPlans(
        picked.map(member => member.id),
        actions.plans,
    )
    const createLink = React.useCallback((include: AgentShareInclude) => actions.create({ agentIds: picked.map(member => member.id), include }), [actions, picked])
    const creation = useShareCreation(createLink, picked.length)

    const plan = React.useMemo(() => (missing ? null : teamSharePlan(picked.flatMap(member => plans.get(member.id) ?? []))), [missing, picked, plans])
    const leftBehind = React.useMemo(() => callsLeftBehind(picked, plans, members), [picked, plans, members])

    const pickAll = (changed: string[], on: boolean) => setIds(current => withPicked(current, changed, on))

    return {
        picked,
        isPicked: id => ids.has(id),
        full: picked.length >= AGENT_SHARE_MAX_COWORKERS,
        toggle: id => pickAll([id], !ids.has(id)),
        pickAll,
        leftBehind,
        share: { ...creation, plan, loading: missing && !error, error: creation.error ?? error },
    }
}
