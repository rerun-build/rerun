'use client'

import { FOREMAN_AGENT_ID, FOREMAN_DISPLAY_NAME } from '@rerun/contracts'
import { useRef } from 'react'
import { toast } from 'sonner'

import { startKickoffAction } from '@/app/api/_actions/chat.actions'
import type { AskCoworker } from '@/components/agent/McpOAuthAuthorize'
import { useHasChiefOfStaff } from '@/components/foreman/useHasChiefOfStaff'
import { useErrorText } from '@/hooks/useErrorText'
import { useBoardStore } from '@/stores/board.store'
import { useForemanStore } from '@/stores/foreman.store'
import { useWorkspaceSettingsStore } from '@/stores/workspace-settings.store'

// Who picks an app up in its own browser when the app's server refuses Rerun's sign-in: the coworker
// given, or else the Chief of Staff where there is one. Nobody to ask: undefined, and only Retry shows.
export function useAskCoworkerInBrowser(app: string, coworker: { id: string; name?: string } | null): AskCoworker | undefined {
    const errorText = useErrorText()
    const chiefOfStaff = useHasChiefOfStaff()
    const pendingRef = useRef(false)
    const helper = coworker?.id === FOREMAN_AGENT_ID ? null : coworker

    const send = async (prompt: string) => {
        if (!helper) {
            useWorkspaceSettingsStore.getState().setPanel(null)
            useForemanStore.getState().askForeman(prompt)
            return
        }
        // The engine takes a while to answer and nothing moves meanwhile: a second click would start a second conversation.
        if (pendingRef.current) return
        pendingRef.current = true
        try {
            const res = await startKickoffAction(helper.id, { kickoff: prompt })
            if (!res.ok) {
                toast.error(errorText(res))
                return
            }
            useWorkspaceSettingsStore.getState().setPanel(null)
            const board = useBoardStore.getState()
            board.openAgentChat(helper.id)
            board.setPendingOpenSession({ agentId: helper.id, sessionId: res.sessionId, runId: res.runId })
        } finally {
            pendingRef.current = false
        }
    }

    if (!helper && !chiefOfStaff) return undefined
    return { app, name: helper ? helper.name : FOREMAN_DISPLAY_NAME, send: prompt => void send(prompt) }
}
