'use client'

import type { CallEnd } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { AgentWorkspaceMessage } from '@/components/chat/AgentWorkspaceMessage'
import { ThreadDividerDialog } from '@/components/chat/ThreadDividerDialog'
import { ThreadDividerDot, ThreadDividerLine, ThreadDividerLink } from '@/components/chat/ThreadDividerLine'
import { AlertTriangleIcon, ReplyIcon } from '@/lib/icons'

// A task sent to another coworker failed, or ended after the person answered it: the coworker that
// sent it was woken here. A divider marks it, the report one click away.
export function CallEndBlock({ agentId, end }: { agentId: string | undefined; end: CallEnd }) {
    const t = useTranslations('chat.callEnd')
    const [reportOpen, setReportOpen] = useState(false)
    const Icon = end.state === 'failed' ? AlertTriangleIcon : ReplyIcon

    return (
        <>
            <ThreadDividerLine icon={<Icon className={end.state === 'failed' ? 'size-3.5 text-destructive' : 'size-3.5'} />}>
                <span className="min-w-0 truncate font-medium text-foreground">{end.coworker}</span>
                <ThreadDividerDot />
                {t(end.state)}
                <ThreadDividerDot />
                <ThreadDividerLink onClick={() => setReportOpen(true)}>{t('viewReport')}</ThreadDividerLink>
            </ThreadDividerLine>
            <ThreadDividerDialog open={reportOpen} onOpenChange={setReportOpen} icon={Icon} title={end.coworker}>
                <AgentWorkspaceMessage agentId={agentId}>{end.report}</AgentWorkspaceMessage>
            </ThreadDividerDialog>
        </>
    )
}
