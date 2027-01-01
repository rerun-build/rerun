import { creditsFromMicros, formatCredits } from '@rerun/contracts'
import { useLocale, useTranslations } from 'next-intl'

import { alertOf, LONG_RUNWAY_DAYS, runwayDays } from '../console-alerts'
import { isOpenable, type ConsoleWorkspace } from '../types'
import { isSettingUp } from './standing'

// A client in one line: what needs the agency, else what stands between it and live, else its people and its credits.
export function useClientLine() {
    const t = useTranslations('organization')
    const locale = useLocale()
    return (workspace: ConsoleWorkspace): string => {
        const { status, pendingAdmin, memberCount, creditMicros, creditGiven } = workspace
        const alert = alertOf(workspace)
        if (alert?.kind === 'outOfCredit') return t('alerts.outOfCredit')
        if (alert?.kind === 'machine') return t('alerts.machine')
        if (alert?.kind === 'disk') return t('alerts.disk', { percent: alert.percent })
        if (alert?.kind === 'invite' && alert.expired) return t('workspaces.line.expired', { email: alert.email })
        if (alert?.kind === 'lowCredit') return t('alerts.lowCredit', { days: alert.days })
        if (status === 'archived' || status === 'archiving' || status === 'restoring' || status === 'suspended') return t(`workspaces.line.${status}`)
        if (isOpenable(status) && isSettingUp(workspace)) {
            if (pendingAdmin) return t('workspaces.line.waiting', { email: pendingAdmin.email })
            if (memberCount === 0) return t('workspaces.line.noAdmin')
            return status === 'provisioning' ? t('workspaces.line.machine') : t('workspaces.line.noCoworker')
        }
        const people = memberCount
        if (!creditGiven || creditMicros <= 0) return t('workspaces.line.ownAi', { people })
        const days = runwayDays(workspace)
        const credits = { people, count: creditsFromMicros(creditMicros), amount: formatCredits(creditMicros, locale) }
        if (days === null) return t('workspaces.line.unspent', credits)
        return days > LONG_RUNWAY_DAYS ? t('workspaces.line.long', credits) : t('workspaces.line.lasts', { ...credits, days })
    }
}
