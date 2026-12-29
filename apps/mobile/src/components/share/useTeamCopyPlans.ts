import { mapWithConcurrency, type AgentSharePlan } from '@rerun/contracts'
import { useCallback, useEffect, useRef, useState } from 'react'

import { ApiError, type Caller } from '@/api/client'
import { planCoworkerCopy } from '@/api/coworker-copy'

const PLANS_AT_ONCE = 4

type TeamCopyPlans = {
    plans: ReadonlyMap<string, AgentSharePlan>
    // Every coworker asked for has its plan.
    ready: boolean
    failed: boolean
    retry: () => void
}

// What a copy of each picked coworker would carry, read off its machine the first time it is picked and
// kept while the sheet is open.
export function useTeamCopyPlans(caller: Caller | null, agentIds: string[], onRefused: () => void): TeamCopyPlans {
    const [plans, setPlans] = useState<ReadonlyMap<string, AgentSharePlan>>(() => new Map())
    const [failed, setFailed] = useState(false)
    const asked = useRef(new Set<string>())
    const turnedAway = useRef(false)
    // Null once the sheet is closed: a refusal that comes back late would close the screen under it.
    const refused = useRef<(() => void) | null>(onRefused)
    useEffect(() => {
        refused.current = onRefused
        return () => {
            refused.current = null
        }
    }, [onRefused])
    const missingKey = agentIds.filter(id => !plans.has(id)).join(',')

    const read = useCallback(() => {
        const wanted = missingKey.split(',').filter(id => id && !asked.current.has(id))
        if (!caller || wanted.length === 0) return
        for (const id of wanted) asked.current.add(id)
        setFailed(false)
        void mapWithConcurrency(wanted, PLANS_AT_ONCE, async id => {
            if (turnedAway.current) return
            try {
                const plan = await planCoworkerCopy(caller, id)
                setPlans(current => new Map(current).set(id, plan))
            } catch (error) {
                asked.current.delete(id)
                if (!(error instanceof ApiError && error.status === 403)) return setFailed(true)
                if (turnedAway.current) return
                turnedAway.current = true
                refused.current?.()
            }
        })
    }, [caller, missingKey])

    useEffect(read, [read])

    return { plans, ready: missingKey === '', failed: failed && missingKey !== '', retry: read }
}
