'use client'

import { SystemMark, type InboxEntry, type SystemSender } from '@rerun/ui/inbox'
import { Button } from '@rerun/ui/primitives'
import { shortRelativeTime } from '@rerun/ui/time'
import { useLocale, useTranslations } from 'next-intl'

import { ArrowLeftIcon, ArrowRight, XIcon } from '@/lib/icons'

type SystemMessageDetailProps = {
    entry: InboxEntry
    sender: SystemSender
    /** Opens the screen the message is about. Left out when it names none. */
    onAct?: () => void
    onDismiss: () => void
    onBack: () => void
    onClose: () => void
}

/** A message of the team opened from its row: its whole text, and the button that opens the right screen. */
export function SystemMessageDetail({ entry, sender, onAct, onDismiss, onBack, onClose }: SystemMessageDetailProps) {
    const t = useTranslations('notifications.inbox.detail')
    const locale = useLocale()
    return (
        <div className="flex flex-col gap-3 p-3">
            <div className="flex items-start gap-2.5">
                <Button size="icon-sm" variant="ghost" aria-label={t('back')} onClick={onBack}>
                    <ArrowLeftIcon className="size-3.5 rtl:-scale-x-100" />
                </Button>
                <SystemMark />
                <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-sm font-medium text-foreground">{sender.name}</span>
                    {entry.updatedAt && <span className="truncate text-xs text-muted-foreground">{shortRelativeTime(entry.updatedAt, locale)}</span>}
                </div>
                <Button size="icon-sm" variant="ghost" aria-label={t('close')} onClick={onClose}>
                    <XIcon className="size-3.5" />
                </Button>
            </div>
            <div className="flex max-h-64 flex-col gap-1.5 overflow-y-auto">
                <h3 className="text-sm font-semibold [overflow-wrap:anywhere] text-foreground">{entry.title}</h3>
                <p className="text-sm whitespace-pre-line [overflow-wrap:anywhere] text-foreground/80">{entry.message}</p>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-1.5">
                <Button size="sm" variant={onAct ? 'ghost' : 'default'} onClick={onDismiss}>
                    {t('gotIt')}
                </Button>
                {onAct && sender.action && (
                    <Button size="sm" onClick={onAct}>
                        {sender.action}
                        <ArrowRight className="size-3.5 rtl:-scale-x-100" />
                    </Button>
                )}
            </div>
        </div>
    )
}
