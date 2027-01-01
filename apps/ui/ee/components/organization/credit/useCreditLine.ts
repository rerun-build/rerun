import { creditsFromMicros, formatCredits } from '@rerun/contracts'
import { useLocale, useTranslations } from 'next-intl'

import { LONG_RUNWAY_DAYS, LOW_RUNWAY_DAYS, runwayDays } from '../console-alerts'
import { isOpenable, type ConsoleWorkspace } from '../types'
import { isOutOfCredits, standingOf } from './standing'

// A client's credits in one line: what stops it, else how long they last, else why it needs none.
export function useCreditLine() {
    const t = useTranslations('organization')
    const locale = useLocale()
    return (workspace: ConsoleWorkspace): string => {
        if (!isOpenable(workspace.status)) return t(`status.${workspace.status}`)
        if (isOutOfCredits(workspace)) return t('alerts.outOfCredit')
        if (standingOf(workspace) === 'ownAi') return t(workspace.creditGiven ? 'credit.line.ownAiSpent' : 'credit.line.ownAi')
        const days = runwayDays(workspace)
        const count = creditsFromMicros(workspace.creditMicros)
        const amount = formatCredits(workspace.creditMicros, locale)
        if (days === null) return t('credit.line.unspent', { count, amount })
        if (days < LOW_RUNWAY_DAYS) return t('credit.line.low', { count, amount, days })
        return days > LONG_RUNWAY_DAYS ? t('credit.line.long', { count, amount }) : t('credit.line.lasts', { count, amount, days })
    }
}
