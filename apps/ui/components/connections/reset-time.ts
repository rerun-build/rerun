'use client'

import { messageTime } from '@/lib/time'
import { calendarDaysBetween, formatDate } from '@rerun/i18n/format'
import { useLocale, useTranslations } from 'next-intl'

// A plan's reset in the reader's own time zone and clock: "resets at 4:00 PM" today, "resets Sun, Jan 3 at 4:00 PM" later on.
export function useResetPhrase() {
    const t = useTranslations('connections.planLimits')
    const locale = useLocale()
    return (resetsAt: string) => {
        const time = messageTime(resetsAt, locale)
        if (calendarDaysBetween(new Date(), new Date(resetsAt)) === 0) return t('resetsToday', { time })
        const day = formatDate(resetsAt, locale, { weekday: 'short', month: 'short', day: 'numeric' })
        return t('resetsOn', { day, time })
    }
}
