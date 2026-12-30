'use client'

import { FOREMAN_AGENT_ID } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useEffect, useState } from 'react'

import { useForemanName } from '@/hooks/useForemanName'
import { useBoardStore } from '@/stores/board.store'
import { createClient } from '@/supabase/client'
import { selectMaybeSingleWithJoins } from '@/supabase/supabase-helpers'

const ORIGIN = { origin: { table: 'agents', foreignKey: 'agents!sessions_origin_agent_id_fkey', columns: ['kind'] } } as const

/** The coworker that opened a conversation, null for one a person did. The Chief of Staff sits on no board: its row alone tells it. */
export function useConversationOpener(sessionId: string | null): { agentId: string; name: string } | null {
    const t = useTranslations('agent.agentSheetChat')
    const tForeman = useTranslations('workspaceView.foreman')
    const foremanName = useForemanName()
    const [read, setRead] = useState<{ sessionId: string; openerId: string | null } | null>(null)

    useEffect(() => {
        if (!sessionId) return
        let current = true
        void selectMaybeSingleWithJoins(createClient(), 'sessions', ['origin_agent_id'] as const, ORIGIN, { id: sessionId }).then(({ data }) => {
            if (current) setRead({ sessionId, openerId: data?.origin?.kind === 'foreman' ? FOREMAN_AGENT_ID : (data?.origin_agent_id ?? null) })
        })
        return () => {
            current = false
        }
    }, [sessionId])

    const openerId = read?.sessionId === sessionId ? read?.openerId : null
    const boardName = useBoardStore(s => s.agents.find(agent => agent.id === openerId)?.name)
    if (!openerId) return null
    return { agentId: openerId, name: openerId === FOREMAN_AGENT_ID ? tForeman('name', foremanName) : (boardName ?? t('anotherCoworker')) }
}
