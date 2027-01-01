'use client'

import type { ThreadFeed } from '@/hooks/useAgentThreads'
import type { GeneralReset } from '@/components/agent/sheet/ResetGeneralDialog'
import { AgentChat } from '@/components/chat/AgentChat'
import type { MentionAgent, MentionPeople } from '@/components/chat/MentionAutocomplete'
import { StartedByDivider } from '@/components/chat/StartedByDivider'
import { useAgentSkillSummaries } from '@/hooks/useAgentSkillSummaries'
import { useConversationOpener } from '@/hooks/useConversationOpener'
import { useForemanName } from '@/hooks/useForemanName'
import { useMentionMembers } from '@/hooks/useMentionMembers'
import { usePageAttention } from '@/hooks/usePageAttention'
import { NEW_THREAD_TITLE } from '@/hooks/useSessionTabs'
import { ALERT_STATUS, ERROR_STATUS } from '@/lib/board/attention'
import { useBoardStore } from '@/stores/board.store'
import { useSession } from '@/supabase/session/SessionProvider'
import { AGENT_KIND_POLICY, FOREMAN_AGENT_ID } from '@rerun/contracts'
import { formatContact } from '@rerun/i18n/format'
import { useLocale, useTranslations } from 'next-intl'
import { useEffect, useMemo, type ReactNode } from 'react'
import { useHasChiefOfStaff } from '@/components/foreman/useHasChiefOfStaff'

type AgentSheetChatProps = {
    uid: string
    active: boolean
    // Active and in front of the person: a coworker's panel stays mounted, hidden, once another is opened.
    onScreen: boolean
    agentId: string
    sessionId: string | null
    sessionPending?: boolean
    onSessionCreated: (id: string, title?: string) => void
    initialRunId?: string | null
    arrival?: number
    focusMessageId?: string
    setup?: { pending: boolean; prompt: string; skipped: boolean; sessionId: string | null }
    onSetupSkipped?: () => void
    onOpenInstall?: (sessionId: string) => void
    onRunFinished?: () => void
    onNewConversation?: () => void
    // The coworker's General: its first message opens it on the hub, its feed hangs the threads.
    kind?: 'general'
    title?: string
    threadFeed?: ThreadFeed
    // General once it has a row: its context gauge offers to start it over.
    generalReset?: GeneralReset
    onOpenThread?: (sessionId: string, title: string) => void
    aboveComposer?: ReactNode
    call?: { id: string; onEnd: () => void; onReveal: () => void } | null
}

export function AgentSheetChat({ uid, active, onScreen, agentId, sessionId, sessionPending, onSessionCreated, initialRunId, arrival, focusMessageId, setup, onSetupSkipped, onOpenInstall, onRunFinished, onNewConversation, kind, title, threadFeed, generalReset, onOpenThread, aboveComposer, call }: AgentSheetChatProps) {
    const t = useTranslations('agent')
    const locale = useLocale()
    const boardAgents = useBoardStore(s => s.agents)
    const spaces = useBoardStore(s => s.spaces)
    const tForeman = useTranslations('workspaceView.foreman')
    const foremanName = useForemanName()
    // Every agent of the workspace answers to `call_agent`, whichever Box it sits in. Its own Box
    // opens the list, and only the others carry a Box name, so a single-Box workspace sees none.
    // The Chief of Staff answers too, under its fixed id: the engine does not know the name the
    // workspace gave it, so the mention is `@foreman`. An organization's workspace has one only once the organization gave it.
    const chiefOfStaff = useHasChiefOfStaff()
    const mentionAgents = useMemo<MentionAgent[]>(() => {
        const self = boardAgents.find(a => a.id === agentId)
        if (!self) return []
        const boxNames = new Map(spaces.map(space => [space.id, space.name]))
        const foreman: MentionAgent = {
            id: FOREMAN_AGENT_ID,
            name: tForeman('name', foremanName),
            handle: FOREMAN_AGENT_ID,
            hint: foremanName.named === 'yes' ? tForeman('name', { named: 'no', name: '' }) : undefined,
            look: AGENT_KIND_POLICY.foreman.look,
        }
        const coworkers = boardAgents
            .filter(a => a.id !== agentId && !a.disabledAt)
            .map(a => ({ id: a.id, name: a.name, handle: a.handle, hint: a.spaceId === self.spaceId ? undefined : (boxNames.get(a.spaceId) ?? undefined), preferred: a.spaceId === self.spaceId }))
        return chiefOfStaff ? [foreman, ...coworkers] : coworkers
    }, [boardAgents, spaces, agentId, tForeman, foremanName, chiefOfStaff])

    const mentionSkills = useAgentSkillSummaries(agentId)

    // The teammates `@` offers under the coworkers, with the Box that decides who can see this chat.
    const mentionMembers = useMentionMembers(agentId)
    const boxName = useMemo(() => {
        const spaceId = boardAgents.find(a => a.id === agentId)?.spaceId
        return spaces.find(space => space.id === spaceId)?.name ?? ''
    }, [boardAgents, spaces, agentId])
    const selfId = useSession().user?.id ?? null
    // Alone in the workspace, there is nobody to call in: the list stays the coworkers'.
    const mentionPeople = useMemo<MentionPeople | null>(() => (mentionMembers.some(member => member.id !== selfId) ? { members: mentionMembers, boxName, selfId } : null), [mentionMembers, boxName, selfId])

    const opener = useConversationOpener(sessionId)

    const onSessionInsert = useBoardStore(s => s._onSessionInsert)
    const setSessionStatus = useBoardStore(s => s.setSessionStatus)

    // Two booleans rather than the array: a tab mounted in the background does not re-render
    // because another agent's session moved.
    const sessionWorking = useBoardStore(s => s.sessions.some(entry => entry.id === sessionId && entry.status === 'working'))
    const alertPending = useBoardStore(s => s.sessions.some(entry => entry.id === sessionId && entry.status === 'awaiting_ack'))
    const sessionIdle = useBoardStore(s => s.sessions.some(entry => entry.id === sessionId && entry.status === 'idle'))
    const errorPending = useBoardStore(s => s.sessions.some(entry => entry.id === sessionId && entry.status === 'error'))
    // The chat replays the error of the run that failed: once someone has it in front of them, the coworker's mark has said what it had to (RER-884).
    const pageFocused = usePageAttention() === 'focused'
    const seen = onScreen && pageFocused
    useEffect(() => {
        if (seen && errorPending && sessionId) useBoardStore.getState().markSessionsHandled([sessionId], ERROR_STATUS)
    }, [seen, errorPending, sessionId])
    const onAlertSeen = useMemo(() => (seen && sessionId ? () => useBoardStore.getState().markSessionsHandled([sessionId], ALERT_STATUS) : undefined), [seen, sessionId])

    const body = useMemo(() => ({ source: 'builder' as const, ...(kind === 'general' && { kind }) }), [kind])
    const agentName = boardAgents.find(a => a.id === agentId)?.name ?? t('panelsShared.yourCoworker')
    // A thread keeps the default name until the hub has named it after its first message.
    const composerPlaceholder = kind === 'general' || !sessionId || !title || title === NEW_THREAD_TITLE ? undefined : t('agentSheetChat.replyPlaceholder', { title: formatContact(title, locale) })

    const opening = opener && <StartedByDivider agentId={opener.agentId} name={opener.name} />

    return (
        <AgentChat
            uid={uid}
            active={active}
            onScreen={onScreen}
            agentId={agentId}
            agentName={agentName}
            sessionId={sessionId}
            sessionPending={sessionPending}
            onSessionCreated={onSessionCreated}
            initialRunId={initialRunId}
            arrival={arrival}
            focusMessageId={focusMessageId}
            mentionAgents={mentionAgents}
            mentionSkills={mentionSkills}
            mentionPeople={mentionPeople}
            sessionWorking={sessionWorking}
            sessionIdle={sessionIdle}
            alertPending={alertPending}
            onAlertSeen={onAlertSeen}
            body={body}
            opening={opening}
            setup={setup}
            onSetupSkipped={onSetupSkipped}
            onOpenInstall={onOpenInstall}
            onRunFinished={onRunFinished}
            onNewConversation={onNewConversation}
            onSessionInserted={onSessionInsert}
            onSessionStatusChange={setSessionStatus}
            threadFeed={threadFeed}
            generalReset={generalReset}
            onOpenThread={onOpenThread}
            composerPlaceholder={composerPlaceholder}
            aboveComposer={aboveComposer}
            call={call}
        />
    )
}
