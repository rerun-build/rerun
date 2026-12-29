'use client'

import { useLocale, useTranslations } from 'next-intl'

import { routineFrequency } from '@/lib/schedules/cron'

export function CustomRule({ cron, everyWeeks }: { cron: string; everyWeeks: number }) {
    const t = useTranslations('agent')
    const locale = useLocale()
    return <p className="text-sm text-foreground">{routineFrequency({ cron, runAt: null, everyWeeks }, t, locale)}</p>
}
