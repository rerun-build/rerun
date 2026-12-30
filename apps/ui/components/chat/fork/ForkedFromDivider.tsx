'use client'

import { useTranslations } from 'next-intl'

import { ThreadDividerDot, ThreadDividerLine, ThreadDividerLink } from '@/components/chat/ThreadDividerLine'
import { ForkIcon } from '@/lib/icons'

/** At the head of a thread a message was forked into: where it came from, one click away. */
export function ForkedFromDivider({ threadTitle, onOpen }: { threadTitle: string; onOpen?: () => void }) {
    const t = useTranslations('chat.fork')
    return (
        <ThreadDividerLine wrap icon={<ForkIcon className="size-3.5" />}>
            {t('forkedFrom')}
            <ThreadDividerDot />
            <span className="min-w-0 truncate font-medium text-foreground">{threadTitle}</span>
            {onOpen && (
                <>
                    <ThreadDividerDot />
                    <ThreadDividerLink onClick={onOpen}>{t('open')}</ThreadDividerLink>
                </>
            )}
        </ThreadDividerLine>
    )
}
