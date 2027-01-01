import { firstNameOf, FOREMAN_AGENT_ID, MENTION_ROW_PREFIX, needsHuman, SYSTEM_ROW_PREFIX, SYSTEM_SENDER_NAME, type SystemMessage } from '@rerun/contracts'
import type { SystemSender } from '@rerun/ui/inbox'
import { useTranslations } from 'next-intl'
import { useMemo } from 'react'

import { useForemanThreads } from '@/components/foreman/useForemanThreads'
import { useForemanName } from '@/hooks/useForemanName'
import { useMemberProfiles } from '@/hooks/useMemberProfiles'
import { useNotificationPrefs } from '@/hooks/useNotificationPrefs'
import { SYSTEM_STATUS } from '@/lib/notifications/announcement'
import { inboxShowsFinishedRuns } from '@/lib/notifications/routing'
import { SYSTEM_MESSAGE_REASON, systemSenderOf } from '@/lib/notifications/system-message'
import { useForemanVisible } from '@/components/foreman/useForemanVisible'
import { useForemanStore } from '@/stores/foreman.store'
import { useAttentionSessions, type AttentionSession } from '@/hooks/useAttentionSessions'
import { useUnseenGroups } from '@/hooks/useUnseenGroups'
import type { SessionStatus } from '@/lib/board/types'
import { useBoardStore } from '@/stores/board.store'
import { selectHasEntries, useChangelogStore } from '@/stores/changelog.store'
import { useSession } from '@/supabase/session/SessionProvider'
import type { WaitingMention } from '@/lib/notifications/mention'
import { useMentionsStore } from '@/stores/mentions.store'
import { useSystemMessagesStore } from '@/stores/system-messages.store'

// A `done` row is one finished conversation, or every unseen run of one scheduled task, so it
// carries the sessions it stands for.
// A `mentioned` row is a teammate's `@`: `actor` is who wrote it, `mention` what opens it.
// A `system` row is a message of the team behind the app, about no coworker: its `agentId` is empty.
export type InboxItem = Omit<AttentionSession, 'status'> & { status: SessionStatus | 'done' | 'mentioned' | typeof SYSTEM_STATUS; agentName: string; count?: number; sessionIds?: string[]; latestSessionId?: string; actor?: { name: string; avatarUrl: string | null }; mention?: WaitingMention; system?: SystemSender; systemMessage?: SystemMessage }

/** What waits for the person in this workspace: the questions and approvals that reached them, then the finished runs they have not seen. */
export function useInboxItems(): { items: InboxItem[]; sessions: AttentionSession[] } {
    const agents = useBoardStore(s => s.agents)
    const sessions = useAttentionSessions()
    const unseen = useUnseenGroups()
    const { prefs } = useNotificationPrefs()
    // The Chief of Staff's conversations are the reader's own, and wait on nobody else.
    const foremanName = useTranslations('workspaceView.foreman')('name', useForemanName())
    const foremanVisible = useForemanVisible()
    const foremanOnEngine = useForemanStore(s => s.surface === 'engine') && foremanVisible
    const { entries: foremanEntries, sessionIds: foremanSessionIds } = useForemanThreads(foremanOnEngine)
    const mentions = useMentionsStore(s => s.mentions)
    const systemMessages = useSystemMessagesStore(s => s.messages)
    const hasNews = useChangelogStore(selectHasEntries)
    const tMention = useTranslations('notifications.inbox.mention')
    const { workspace } = useSession()
    const authorIds = useMemo(() => [...new Set(mentions.map(mention => mention.authorId))], [mentions])
    const profileOf = useMemberProfiles(workspace?.id, authorIds)

    const items = useMemo<InboxItem[]>(() => {
        const names = new Map(agents.map(a => [a.id, a.name]))
        const attention = sessions.flatMap(s => {
            const agentName = names.get(s.agentId)
            return agentName && s.reason ? [{ ...s, agentName }] : []
        })
        const done = unseen.flatMap(group => {
            // A finished run of the Chief of Staff, which sits on no board, is known by its conversation.
            const ofForeman = foremanSessionIds.has(group.latestSessionId)
            if (!inboxShowsFinishedRuns(prefs, ofForeman ? FOREMAN_AGENT_ID : group.agentId)) return []
            const agentName = ofForeman ? foremanName : names.get(group.agentId)
            if (!agentName) return []
            return [{
                id: `done:${group.key}`,
                agentId: ofForeman ? FOREMAN_AGENT_ID : group.agentId,
                agentName,
                engineSessionId: null,
                status: 'done' as const,
                title: group.label,
                message: group.scheduled ? null : group.message,
                updatedAt: new Date(group.at).toISOString(),
                count: group.count,
                sessionIds: group.sessionIds,
                latestSessionId: group.latestSessionId,
            }]
        })
        const foreman = foremanEntries.flatMap(entry =>
            entry.id && needsHuman(entry.status) ? [{ id: entry.id, agentId: FOREMAN_AGENT_ID, agentName: foremanName, engineSessionId: entry.engineSessionId, status: entry.status, title: entry.title, message: null, updatedAt: entry.updatedAt, reason: 'mine' as const }] : []
        )
        const mentioned = mentions.map(mention => ({
            id: `${MENTION_ROW_PREFIX}${mention.id}`,
            agentId: mention.agentId,
            agentName: names.get(mention.agentId) ?? mention.agentName,
            engineSessionId: mention.engineSessionId,
            status: 'mentioned' as const,
            title: tMention('title', { name: firstNameOf(mention.authorName) }),
            message: mention.message,
            updatedAt: mention.createdAt,
            reason: 'mentioned' as const,
            actor: { name: mention.authorName, avatarUrl: profileOf(mention.authorId)?.photo ?? null },
            mention,
        }))
        const system = systemMessages.map(systemMessage => ({
            id: `${SYSTEM_ROW_PREFIX}${systemMessage.id}`,
            agentId: '',
            agentName: SYSTEM_SENDER_NAME,
            engineSessionId: null,
            status: SYSTEM_STATUS,
            title: systemMessage.title,
            message: systemMessage.message,
            updatedAt: systemMessage.createdAt,
            reason: SYSTEM_MESSAGE_REASON,
            system: systemSenderOf(systemMessage, hasNews),
            systemMessage,
        }))
        return [...system, ...foreman, ...mentioned, ...attention, ...done]
    }, [sessions, agents, unseen, prefs, foremanEntries, foremanSessionIds, foremanName, mentions, systemMessages, hasNews, tMention, profileOf])

    return { items, sessions }
}
