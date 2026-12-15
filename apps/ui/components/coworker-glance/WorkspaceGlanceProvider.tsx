'use client'

import { FOREMAN_AGENT_ID } from '@rerun/contracts'
import { useMemo, type ReactNode } from 'react'

import { CoworkerGlanceProvider, type GlanceSource } from '@/components/coworker-glance/CoworkerGlance'
import { useInboxItems, type InboxItem } from '@/hooks/useInboxItems'
import { markInboxItemRead, openInboxItem } from '@/lib/notifications/open-inbox-item'
import { useBoardStore } from '@/stores/board.store'
import { useForemanStore } from '@/stores/foreman.store'

const NOTHING: readonly InboxItem[] = []

function openChat(agentId: string) {
    if (agentId === FOREMAN_AGENT_ID) return useForemanStore.getState().openInCenter()
    useBoardStore.getState().focusAgentOnBoard(agentId, 'chat')
}

/** The glances of a workspace read its inbox once, each coworker its own share of it. */
export function WorkspaceGlanceProvider({ children }: { children: ReactNode }) {
    const { items } = useInboxItems()
    const value = useMemo<GlanceSource>(() => {
        const byAgent = new Map<string, InboxItem[]>()
        for (const item of items) {
            const own = byAgent.get(item.agentId)
            if (own) own.push(item)
            else byAgent.set(item.agentId, [item])
        }
        return { itemsOf: agentId => byAgent.get(agentId) ?? NOTHING, onOpenItem: openInboxItem, onMarkRead: markInboxItemRead, onOpenChat: openChat }
    }, [items])
    return <CoworkerGlanceProvider value={value}>{children}</CoworkerGlanceProvider>
}
