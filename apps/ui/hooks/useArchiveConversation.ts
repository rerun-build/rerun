'use client'

import { useTranslations } from 'next-intl'
import { useCallback } from 'react'
import { toast } from 'sonner'

import { archiveConversationAction, restoreConversationAction } from '@/app/api/_actions/session.actions'
import { useErrorText, type Refusal } from '@/hooks/useErrorText'
import { announceConversationGone } from '@/lib/chat/conversation-gone'
import { useUnseenRunsStore } from '@/stores/unseen-runs.store'
import { useWorkspaceConversationsStore } from '@/stores/workspace-conversations.store'

const UNDO_MS = 6000

const UNANSWERED = { ok: false, code: 'generic' } as const

/**
 * Archives a conversation from the list or from its tab, a run under way stopped first. It leaves the list at once
 * and its tab once the hub took it; a refusal brings it back and says why, Undo restores it.
 */
export function useArchiveConversation() {
    const t = useTranslations('agent.agentChatsList.toast')
    const errorText = useErrorText()
    return useCallback(
        async (sessionId: string): Promise<void> => {
            const list = useWorkspaceConversationsStore.getState()
            const row = list.rows?.get(sessionId)
            const refused = (refusal: Refusal) => toast.error(errorText(refusal))

            const archiving = archiveConversationAction(sessionId).catch(() => UNANSWERED)
            const undo = async () => {
                if (!(await archiving).ok) return
                if (row) list.applySession(row)
                const restored = await restoreConversationAction(sessionId).catch(() => UNANSWERED)
                if (restored.ok) return
                list.forget(sessionId)
                refused(restored)
            }
            list.setLeaving(sessionId, true)
            const toastId = toast(t('archived'), { duration: UNDO_MS, action: { label: t('undo'), onClick: () => void undo() } })

            const archived = await archiving
            if (archived.ok) {
                list.forget(sessionId)
                void useUnseenRunsStore.getState().markSeen([sessionId])
                announceConversationGone(sessionId)
            } else {
                toast.dismiss(toastId)
                refused(archived)
            }
            list.setLeaving(sessionId, false)
        },
        [t, errorText]
    )
}
