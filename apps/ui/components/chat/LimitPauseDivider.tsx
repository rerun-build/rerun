'use client'

import { SubscriptionLimitGlyph } from '@/components/chat/ProviderErrorNotice'
import { ThreadDividerDot, ThreadDividerLine, ThreadDividerLink } from '@/components/chat/ThreadDividerLine'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { chatErrorTitle } from '@/lib/chat-error'
import { calendarDaysBetween, messageTime, shortDate } from '@rerun/i18n/format'
import { useLocale, useTranslations } from 'next-intl'
import { useEffect, useState } from 'react'

// A run stopped on a spent plan with no backup to take over, and the engine carries it on by itself
// once the plan resets: nothing failed, so a quiet line across the thread says until when, its waves
// running while it waits, instead of the error card. Switching model is still one click away.
export function LimitPauseDivider({ message, resumesAt, onSwitchModel, switchDisabledReason }: { message: string; resumesAt: string; onSwitchModel?: () => void; switchDisabledReason?: string }) {
    const t = useTranslations('chat.limitPause')
    const tErrors = useTranslations('chatErrors')
    const locale = useLocale()
    const [now, setNow] = useState(() => Date.now())
    const due = Date.parse(resumesAt)

    useEffect(() => {
        const left = due - Date.now()
        if (!(left > 0)) return
        const timer = setTimeout(() => setNow(Date.now()), left)
        return () => clearTimeout(timer)
    }, [due])

    const when = due <= now ? t('resuming') : calendarDaysBetween(new Date(now), new Date(due)) === 0 ? t('resumesAt', { time: messageTime(resumesAt, locale) }) : t('resumesOn', { date: shortDate(resumesAt, locale), time: messageTime(resumesAt, locale) })

    return (
        <ThreadDividerLine flowing icon={<SubscriptionLimitGlyph message={message} className="size-3.5" />}>
            <span className="min-w-0 truncate">{chatErrorTitle('usage_limit', message, tErrors)}</span>
            <ThreadDividerDot />
            <span className="font-medium text-foreground">{when}</span>
            {onSwitchModel && (
                <>
                    <ThreadDividerDot />
                    <TooltipDisabledReason reason={switchDisabledReason}>
                        <ThreadDividerLink onClick={onSwitchModel} disabled={Boolean(switchDisabledReason)}>
                            {t('switch')}
                        </ThreadDividerLink>
                    </TooltipDisabledReason>
                </>
            )}
        </ThreadDividerLine>
    )
}
