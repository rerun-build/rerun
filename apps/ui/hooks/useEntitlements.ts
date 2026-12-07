'use client'

// Client hook that ties the workspace's snapshotted limit (max_agents) to the board counters, and
// exposes a single entry point `gate()` to open the BillingDialog on what lifts the limit. Boxes are
// not counted: they store agents and cost nothing.
//
// On the agent side the limit applies to ACTIVE agents: a workspace can store as many as it wants, the
// ones over the limit stay off. "No free slot" therefore does not prevent creating, it only decides
// which state the agent arrives in.
//
// `max_agents` is a snapshot of the subscribed plan, not the limit of the moment: an ended subscription
// brings it to zero. `activeAgentLimitFor` is the same function as the server gate's.

import { activeAgentLimitFor } from '@rerun/cloud/billing'
import { AGENT_LIMIT_TRIGGER, useBillingStore } from '@/stores/billing.store'
import { useBoardStore } from '@/stores/board.store'
import { useSession } from '@/supabase/session/SessionProvider'
import { useMemo } from 'react'

export function useEntitlements() {
    const { workspace } = useSession()
    const activeAgentsCount = useBoardStore(s => s.agents.filter(a => !a.disabledAt).length)
    const openBilling = useBillingStore(s => s.openBilling)

    // Until the workspace is there, the limit is unknown rather than zero: showing "no slot" during
    // hydration would flash a wall that does not exist.
    const maxAgents = workspace ? activeAgentLimitFor(workspace.max_agents, workspace.subscription_status) : null

    return useMemo(() => {
        return {
            activeAgentsCount,
            maxAgents,
            // An agent created with no free slot is born off: that is what this value announces, not a
            // block on creation.
            noFreeAgentSlot: maxAgents !== null && activeAgentsCount >= maxAgents,
            // A template import places several agents at once: `noFreeAgentSlot` only looks at the next
            // one, it would let through a batch that exceeds the limit. The counter is read at call
            // time: the board may finish hydrating between the render and the click.
            agentsRoomFor: (count: number): { ok: boolean } => {
                const total = useBoardStore.getState().agents.filter(a => !a.disabledAt).length + count
                return { ok: maxAgents === null || total <= maxAgents }
            },
            // Only a trial still has a limit: billing opens on immediate payment, which lifts it.
            gate: () => openBilling(undefined, AGENT_LIMIT_TRIGGER),
        }
    }, [maxAgents, activeAgentsCount, openBilling])
}
