'use client'

import { FOREMAN_AGENT_ID } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useMemo } from 'react'

import { useHasChiefOfStaff } from '@/components/foreman/useHasChiefOfStaff'
import { useForemanName } from '@/hooks/useForemanName'
import { useBoardStore } from '@/stores/board.store'

export type CoworkerOption = { id: string; name: string }

// The Chief of Staff first, under the name the apps call it by, then the board's coworkers.
export function useCoworkerOptions(): CoworkerOption[] {
    const agents = useBoardStore(s => s.agents)
    const foremanName = useTranslations('workspaceView.foreman')('name', useForemanName())
    const chiefOfStaff = useHasChiefOfStaff()
    return useMemo(() => [...(chiefOfStaff ? [{ id: FOREMAN_AGENT_ID, name: foremanName }] : []), ...agents.map(agent => ({ id: agent.id, name: agent.name }))], [agents, foremanName, chiefOfStaff])
}
