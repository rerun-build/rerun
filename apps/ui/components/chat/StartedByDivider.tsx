'use client'

import { CoworkerFace } from '@rerun/ui/inbox'
import { useTranslations } from 'next-intl'

import { ThreadDividerLine, ThreadDividerText } from '@/components/chat/ThreadDividerLine'

/** At the head of a conversation another coworker opened: who did, so its first message does not read as the person's own. */
export function StartedByDivider({ agentId, name }: { agentId: string; name: string }) {
    const t = useTranslations('agent.agentSheetChat')
    return (
        <ThreadDividerLine>
            <ThreadDividerText icon={<CoworkerFace agentId={agentId} size={20} />}>{t.rich('startedBy', { name, b: chunks => <span className="font-medium text-foreground">{chunks}</span> })}</ThreadDividerText>
        </ThreadDividerLine>
    )
}
