'use client'

import { ConversationEmptyState } from '@/components/ai-elements/conversation'
import { Suggestion, Suggestions } from '@/components/ai-elements/suggestion'
import { useAgentBuddyMood } from '@/hooks/useAgentBuddyMood'
import { COWORKER_STARTER_SUGGESTIONS } from '@rerun/contracts'
import { CoworkerFace } from '@rerun/ui/inbox'
import { useTranslations } from 'next-intl'

export function CoworkerEmptyState({ agentId, onSuggestion }: { agentId: string; onSuggestion: (text: string) => void }) {
    const t = useTranslations('chat.agentChat')
    const buddyMood = useAgentBuddyMood(agentId)
    return (
        <ConversationEmptyState data-chat-empty="">
            <CoworkerFace agentId={agentId} mood={buddyMood} size={72} alive />
            <div className="space-y-1">
                <h3 className="font-medium text-sm">{t('emptyTitle')}</h3>
                <p className="text-muted-foreground text-sm">{t('emptyDescription')}</p>
            </div>
            <Suggestions className="mt-2 justify-center">
                {COWORKER_STARTER_SUGGESTIONS.map(s => (
                    <Suggestion key={s} suggestion={s} onClick={onSuggestion} />
                ))}
            </Suggestions>
        </ConversationEmptyState>
    )
}
