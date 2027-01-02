'use client'

import { useTranslations } from 'next-intl'
import { useCallback, useState, type ReactNode } from 'react'
import { toast } from 'sonner'

import { deleteConversationAction } from '@/app/api/_actions/session.actions'
import { DeleteConversationDialog } from '@/components/dialogs/DeleteConversationDialog'
import { useConversationsDeletable } from '@/hooks/useConversationsDeletable'
import { UNANSWERED, useErrorText } from '@/hooks/useErrorText'
import { announceConversationGone } from '@/lib/chat/conversation-gone'
import { useUnseenRunsStore } from '@/stores/unseen-runs.store'
import { useWorkspaceConversationsStore } from '@/stores/workspace-conversations.store'

type ConversationDeletion = {
    ask: (sessionId: string) => void
    // Delete shows disabled, with why (a machine that predates deleting a conversation).
    lockedReason?: string
    dialog: ReactNode
}

/**
 * Deletes a conversation from the list or from its tab, once confirmed. It leaves the list at once and its tab once
 * the hub took it; a refusal brings it back and says why. Nothing brings a deleted one back.
 */
export function useDeleteConversation(): ConversationDeletion {
    const t = useTranslations('agent.agentChatsList.toast')
    const errorText = useErrorText()
    const deletable = useConversationsDeletable()
    const [asked, setAsked] = useState<string | null>(null)
    const ask = useCallback((sessionId: string) => setAsked(sessionId), [])

    const remove = async (sessionId: string): Promise<void> => {
        const list = useWorkspaceConversationsStore.getState()
        list.setLeaving(sessionId, true)
        const deleted = await deleteConversationAction(sessionId).catch(() => UNANSWERED)
        if (deleted.ok) {
            list.forget(sessionId)
            announceConversationGone(sessionId)
            useUnseenRunsStore.getState().refreshSoon()
            toast(t('deleted'))
        } else {
            toast.error(errorText(deleted))
        }
        list.setLeaving(sessionId, false)
    }

    const confirm = () => {
        setAsked(null)
        if (asked) void remove(asked)
    }

    return {
        ask,
        lockedReason: deletable ? undefined : errorText({ code: 'conversationDeleteEngineOutdated' }),
        dialog: <DeleteConversationDialog open={asked !== null} onCancel={() => setAsked(null)} onConfirm={confirm} />,
    }
}
