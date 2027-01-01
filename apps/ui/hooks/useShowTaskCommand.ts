'use client'

import { useTranslations } from 'next-intl'
import { useMemo } from 'react'

import type { MentionSlashCommand } from '@/components/chat/MentionAutocomplete'
import { useCanShowTask } from '@/hooks/useTaughtTasks'
import { GraduationCapIcon } from '@/lib/icons'
import { useDesktopStore } from '@/stores/desktop.store'

const SHOW_TASK_COMMAND = 'show'
const NONE: MentionSlashCommand[] = []

// `/show` in a conversation: the coworker's screen opens, already watching, and the task's card lands there.
export function useShowTaskCommand({ agentId, name, sessionId, active = true }: { agentId: string; name: string; sessionId: string | null; active?: boolean }): MentionSlashCommand[] {
    const t = useTranslations('desktop.teach')
    const openTeach = useDesktopStore(s => s.openTeach)
    const offered = useCanShowTask(active ? agentId : null)
    return useMemo(
        () => (offered ? [{ token: SHOW_TASK_COMMAND, name: t('showTask'), description: t('showTaskHint', { name }), icon: GraduationCapIcon, run: () => openTeach(agentId, sessionId ? { sessionId } : {}) }] : NONE),
        [offered, t, name, agentId, sessionId, openTeach],
    )
}
