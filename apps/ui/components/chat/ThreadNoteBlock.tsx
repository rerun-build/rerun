'use client'

import { FOREMAN_AGENT_ID, type ThreadNote } from '@rerun/contracts'
import { CoworkerFace } from '@rerun/ui/inbox'
import { useTranslations } from 'next-intl'

import { Message, MessageContent } from '@/components/ai-elements/message'
import { MessageBubbles } from '@/components/chat/MessageBubbles'
import { ThreadDividerDot, ThreadDividerLine, ThreadDividerText } from '@/components/chat/ThreadDividerLine'

/** What the coworker wrote here from another of its conversations: its own words, on its side of the thread. */
export function ThreadNoteBlock({ agentId, coworkerName, note, createdAt }: { agentId: string | undefined; coworkerName: string | undefined; note: ThreadNote; createdAt?: string }) {
    const t = useTranslations('chat.threadNote')
    return (
        <Message from="assistant">
            <ThreadDividerLine>
                <ThreadDividerText icon={<CoworkerFace agentId={agentId ?? FOREMAN_AGENT_ID} size={20} />}>
                    {coworkerName && (
                        <>
                            <span className="font-medium text-foreground">{coworkerName}</span> <ThreadDividerDot />{' '}
                        </>
                    )}
                    {t('fromAnother')}
                </ThreadDividerText>
            </ThreadDividerLine>
            <MessageContent className="overflow-x-clip overflow-y-visible">
                <MessageBubbles agentId={agentId} createdAt={createdAt}>
                    {note.text}
                </MessageBubbles>
            </MessageContent>
        </Message>
    )
}
