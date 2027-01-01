'use client'

import { Badge } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'

import type { TaskOutcome } from '@/lib/schedules/outcomes'
import { shortRelativeTime } from '@/lib/time'

// How a scheduled task or a trigger last ended, under its row. When no recent run went to its end, its
// last start is all there is: the one the engine recorded leaves out a run asked by hand.
export function TaskOutcomeFooter({ outcome, lastStartedAt }: { outcome: TaskOutcome | undefined; lastStartedAt: string | null | undefined }) {
    const t = useTranslations('agent.taskOutcomeFooter')
    const locale = useLocale()
    if (!outcome || outcome.status === 'cancelled') {
        const startedAt = [lastStartedAt, outcome?.startedAt].filter(at => at != null).sort().at(-1)
        return startedAt ? <>{t('lastRun', { time: shortRelativeTime(startedAt, locale) })}</> : <>{t('neverRan')}</>
    }
    const failed = outcome.status === 'error'
    return (
        <span className="flex items-center gap-1.5">
            <Badge size="xs" tone={failed ? 'red' : 'green'} glow={false}>
                {failed ? t('failed') : t('done')}
            </Badge>
            <span className="tabular-nums">{shortRelativeTime(outcome.finishedAt, locale)}</span>
        </span>
    )
}
