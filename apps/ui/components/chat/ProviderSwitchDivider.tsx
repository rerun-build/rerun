'use client'

import { useBrand } from '@/components/brand/BrandProvider'
import { ThreadDividerLine, ThreadDividerText } from '@/components/chat/ThreadDividerLine'
import { useWorkspaceConnections } from '@/hooks/useWorkspaceConnections'
import { modelName, planName } from '@/lib/engine/ai-sources'
import { ProviderIcon } from '@/lib/engine/provider-icons'
import { ArrowRightIcon } from '@/lib/icons'
import type { ProviderSwitch } from '@rerun/contracts'
import { calendarDaysBetween, messageTime, shortDate } from '@rerun/i18n/format'
import { useLocale, useTranslations } from 'next-intl'
import { useState } from 'react'

// Where the conversation moved to a backup model because a plan hit its limit, its model failed or its
// account was signed out, and where it came back: a quiet line across the thread, not a notice, since
// nothing is asked of the user.
export function ProviderSwitchDivider({ change }: { change: ProviderSwitch }) {
    const t = useTranslations('chat.providerSwitch')
    const brand = useBrand()
    const locale = useLocale()
    const [now] = useState(() => Date.now())
    const { connections } = useWorkspaceConnections()
    const model = modelName(change.to.connectionId, change.to.model, brand.name, connections)

    const text = (() => {
        if (change.kind === 'back') return t(change.reason === 'signedOut' ? 'backSignedIn' : 'back', { plan: planName(change.to, brand), model })
        const plan = planName(change.from, brand)
        if (change.reason === 'error') return t('failed', { plan, model })
        if (change.suspended) return t('suspended', { plan, model })
        if (change.reason === 'signedOut') return t(change.planEnded ? 'noActivePlan' : 'signedOut', { plan, model })
        if (!change.resetsAt || Date.parse(change.resetsAt) <= now) return t('limit', { plan, model })
        const time = messageTime(change.resetsAt, locale)
        return calendarDaysBetween(new Date(now), new Date(change.resetsAt)) === 0 ? t('limitUntil', { plan, model, time }) : t('limitUntilDate', { plan, model, time, date: shortDate(change.resetsAt, locale) })
    })()

    return (
        <ThreadDividerLine>
            <ThreadDividerText
                icon={
                    <span aria-hidden className="flex items-center gap-1">
                        <ProviderIcon provider={change.from.provider} className="size-3.5" />
                        <ArrowRightIcon className="size-3" />
                        <ProviderIcon provider={change.to.provider} className="size-3.5" />
                    </span>
                }
            >
                {text}
            </ThreadDividerText>
        </ThreadDividerLine>
    )
}
