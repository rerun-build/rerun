import { SUBSCRIPTION_PLAN_PROVIDERS, chatErrorTitle, classifyChatError, describeSubscriptionLimit } from '@rerun/contracts'
import { calendarDaysBetween, formatDate } from '@rerun/i18n/format'
import { useEffect, useState } from 'react'
import { useLocale, useTranslations } from 'use-intl'

import { ThreadDivider, type DividerPiece } from '@/components/chat/origins/ThreadDivider'
import { ProviderLogo } from '@/components/ui/ProviderLogo'
import { useChatErrorCopy } from '@/data/useCreditsOpen'
import { messageTime } from '@/lib/time'

// The web's LimitPauseDivider: a run stopped on a spent plan with no backup to take over, or a routine
// whose endpoint failed every attempt (RER-1514), and the engine carries it on by itself. Nothing failed,
// so a quiet line across the thread says until when, its waves running while it waits, instead of the
// error card. `message` is the run's error when the chat holds it: it names the plan. Opened later, only
// the hour is known.
export function LimitPauseDivider({ message = '', resumesAt, onSwitchModel }: { message?: string; resumesAt: string; onSwitchModel?: () => void }) {
    const t = useTranslations('mobileChat.limitPause')
    const tErrors = useChatErrorCopy()
    const tError = useTranslations('mobileChat.error')
    const locale = useLocale()
    const [now, setNow] = useState(() => Date.now())
    const due = Date.parse(resumesAt)

    useEffect(() => {
        const left = due - Date.now()
        if (!(left > 0)) return
        const timer = setTimeout(() => setNow(Date.now()), left)
        return () => clearTimeout(timer)
    }, [due])

    const time = messageTime(resumesAt, locale)
    const when = due <= now ? t('resuming') : calendarDaysBetween(new Date(now), new Date(due)) === 0 ? t('resumesAt', { time }) : t('resumesOn', { date: formatDate(resumesAt, locale, { month: 'short', day: 'numeric' }), time })
    const plan = describeSubscriptionLimit(message).plan
    const kind = message ? classifyChatError(message) : 'usage_limit'
    const pieces: DividerPiece[] = [{ kind: 'text', text: chatErrorTitle(kind === 'budget' ? 'usage_limit' : kind, message, tErrors) ?? tError('fallbackTitle'), shrink: true }, { kind: 'name', text: when, shrink: false }, ...(onSwitchModel ? [{ kind: 'link' as const, text: tError('switchModel'), onPress: onSwitchModel }] : [])]

    return <ThreadDivider symbol="clock" flowing accessory={plan ? <ProviderLogo provider={SUBSCRIPTION_PLAN_PROVIDERS[plan]} size={13} /> : undefined} pieces={pieces} />
}
