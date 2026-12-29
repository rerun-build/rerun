'use client'

import { updateAgentKeysAction } from '@/app/api/_actions/agent.actions'
import type { AgentVariables } from '@/components/agent/AgentVariables'
import { useErrorText } from '@/hooks/useErrorText'
import { readBootPartFor } from '@/lib/boot/read-boot-part'
import type { AgentVariableItem } from '@/lib/services/agent-variables'
import { useCallback, useEffect, useState, type ComponentProps } from 'react'

const readVariables = (agentId: string) => readBootPartFor('agentVariables', agentId).catch(() => null)

export type VariablesRead = { variables: AgentVariableItem[] | null | undefined; refresh: () => Promise<void> }

// `undefined` while the engine answers, `null` when it cannot. The answer is kept with the coworker it is
// about, so another coworker's list never shows under this one while its own loads. No id reads nothing.
export function useVariablesRead(agentId: string | null): VariablesRead {
    const [loaded, setLoaded] = useState<{ agentId: string; variables: AgentVariableItem[] | null } | null>(null)

    const refresh = useCallback(async () => {
        if (agentId === null) return
        setLoaded({ agentId, variables: await readVariables(agentId) })
    }, [agentId])

    useEffect(() => {
        if (agentId === null) return
        let cancelled = false
        void readVariables(agentId).then(variables => {
            if (!cancelled) setLoaded({ agentId, variables })
        })
        return () => {
            cancelled = true
        }
    }, [agentId])

    return { variables: loaded?.agentId === agentId ? loaded.variables : undefined, refresh }
}

export function useCoworkerVariables({ agentId, read: { variables, refresh }, disabledReason }: { agentId: string; read: VariablesRead; disabledReason?: string }): ComponentProps<typeof AgentVariables> | undefined {
    const errorText = useErrorText()

    const apply = async (body: { set?: Record<string, string>; remove?: string[] }) => {
        const result = await updateAgentKeysAction(agentId, body)
        if (!result.success) return errorText(result)
        await refresh()
        return null
    }

    if (!variables) return undefined
    return { variables, disabledReason, onReplace: (name, value) => apply({ set: { [name]: value } }), onRemove: name => apply({ remove: [name] }) }
}
