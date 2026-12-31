'use client'

import { ChatAvatar } from '@/components/agent/messages-trigger/MessagesTriggerParts'
import { ThreadDividerDot, ThreadDividerLine } from '@/components/chat/ThreadDividerLine'
import { MessageSquareIcon, PaperclipIcon } from '@/lib/icons'
import type { TriggeringMessage } from '@rerun/contracts'
import { formatContact } from '@rerun/i18n/format'
import { useLocale, useTranslations } from 'next-intl'

// Someone wrote on the Mac, not the user in this chat: a divider says where it came from, then the
// message itself, on the side of who is not the reader.
export function MessagesRunBlock({ message }: { message: TriggeringMessage }) {
    const t = useTranslations('agent.messagesTrigger')
    const locale = useLocale()
    const { conversation, attachments, text } = message
    const sender = message.from.name ?? message.from.handle
    return (
        <div className="flex w-full flex-col gap-3">
            <ThreadDividerLine wrap icon={<MessageSquareIcon className="size-3.5" />}>
                {t('received')}
                <ThreadDividerDot />
                <span className="min-w-0 truncate font-medium text-foreground">{formatContact(conversation.name || sender, locale)}</span>
            </ThreadDividerLine>
            <div className="flex items-end gap-2">
                <ChatAvatar chat={{ name: sender, group: conversation.group }} />
                <div className="flex max-w-[80%] min-w-0 flex-col items-start gap-1">
                    {conversation.group && <span className="px-3 text-xs text-muted-foreground">{formatContact(sender, locale)}</span>}
                    {text && (
                        <p dir="auto" className="max-w-full rounded-2xl bg-muted px-3 py-2 text-sm break-words whitespace-pre-wrap text-foreground">
                            {text}
                        </p>
                    )}
                    {attachments.length > 0 && (
                        <span className="flex items-center gap-1.5 rounded-2xl bg-muted px-3 py-2 text-sm text-muted-foreground">
                            <PaperclipIcon className="size-3.5" />
                            {t('attachments', { count: attachments.length })}
                        </span>
                    )}
                </div>
            </div>
        </div>
    )
}
