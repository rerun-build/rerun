'use client'

import { useWorkspaceFeatures } from '@/components/workspace/workspace-features'
import { clearSearchParams } from '@/lib/clear-search-params'
import { agentLinkOf } from '@/lib/deep-links/agent-link'
import { scriptRoutineSlugOf } from '@/lib/notifications/inbound'
import { openConversationFromNotification } from '@/lib/notifications/open-conversation'
import { openRunAlert } from '@/lib/notifications/open-run-alert'
import { runAlertOf } from '@/lib/notifications/run-alerts'
import { SYSTEM_MESSAGE_EVENT, systemMessageOf } from '@/lib/notifications/system-message'
import { lostVaultEntryOf } from '@/lib/vault/alert'
import { useBoardStore } from '@/stores/board.store'
import { useSystemMessagesStore } from '@/stores/system-messages.store'
import { useWorkspaceSettingsStore } from '@/stores/workspace-settings.store'
import { MESSAGE_LINK_PARAM, SESSION_LINK_PARAM } from '@rerun/contracts'
import { createClient } from '@/supabase/client'
import { useSession } from '@/supabase/session/SessionProvider'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'
import { useSearchParams } from 'next/navigation'
import { useEffect, useRef } from 'react'

// The board has to be hydrated first: otherwise the selection names an id the store does not know yet
// and nothing opens.
export function useAgentLinks(hydrated: boolean) {
    const searchParams = useSearchParams()
    const features = useWorkspaceFeatures()
    const userId = useSession().user?.id

    // A lifecycle email points at the coworker it is about.
    const agentLinkOpened = useRef(false)
    useEffect(() => {
        const link = agentLinkOf(searchParams)
        if (!link || agentLinkOpened.current || !hydrated) return
        agentLinkOpened.current = true
        if (link.kind === 'message') {
            useBoardStore.getState().openAgentChat(link.agentId)
            useBoardStore.getState().setPendingOpenSession({ agentId: link.agentId, sessionId: link.sessionId, runId: null, messageId: link.messageId })
            clearSearchParams('agent', SESSION_LINK_PARAM, MESSAGE_LINK_PARAM)
            return
        }
        useBoardStore.getState().openAgentTab(link.agentId, link.tab)
        clearSearchParams('agent', 'tab')
    }, [searchParams, hydrated])

    // A notification email opens the conversation it is about, the same way its toast does. A row
    // the user can no longer read (another workspace, deleted since) leaves the board as it is.
    const notificationLinkOpened = useRef(false)
    useEffect(() => {
        const notificationId = searchParams.get('notification')
        if (!notificationId || notificationLinkOpened.current || !hydrated || !userId) return
        notificationLinkOpened.current = true
        const vault = features.vault
        clearSearchParams('notification')
        void selectMaybeSingle(createClient(), 'notifications', ['id', 'event', 'agent_id', 'engine_agent_id', 'engine_session_id', 'engine_run_id', 'message', 'metadata', 'recipients', 'created_at'] as const, { id: notificationId }).then(({ data }) => {
            if (!data) return
            if (data.event === SYSTEM_MESSAGE_EVENT) return useSystemMessagesStore.getState().open(systemMessageOf(data, userId))
            const lostEntry = lostVaultEntryOf(data)
            if (lostEntry) return vault ? useWorkspaceSettingsStore.getState().openVault(lostEntry.itemId) : undefined
            const runAlert = runAlertOf(data)
            if (runAlert) return openRunAlert(runAlert)
            void openConversationFromNotification({ agentId: data.agent_id, engineAgentId: data.engine_agent_id, engineSessionId: data.engine_session_id, engineRunId: data.engine_run_id, scriptSlug: scriptRoutineSlugOf(data.metadata) })
        })
    }, [searchParams, hydrated, features.vault, userId])
}
