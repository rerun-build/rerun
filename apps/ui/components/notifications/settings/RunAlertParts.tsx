'use client'

import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import type { CoworkerOption } from '@/hooks/useCoworkerOptions'
import { UsersIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

import { CoworkerAvatar } from './CoworkerRules'
import type { RunAlert, RunAlertKind } from '@/lib/notifications/run-alerts'

import { RUN_ALERT_ICONS, RUN_ALERT_TONES } from './run-alerts'

export function AlertKindTile({ kind, className }: { kind: RunAlertKind; className?: string }) {
    const KindIcon = RUN_ALERT_ICONS[kind]
    return (
        <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-lg', RUN_ALERT_TONES[kind], className)}>
            <KindIcon className="size-4" />
        </span>
    )
}

// The words shown for a value: one place, so the list and the editor's sentence agree.
export function useAlertLabels(coworkers: CoworkerOption[]) {
    const t = useTranslations('notifications.settings.alerts')
    return {
        threshold: (kind: RunAlertKind, count: number) => t(`values.${kind}`, { count }),
        window: (hours: number) => t(`windowNames.${hours as 1 | 24 | 168}`),
        scope: (agentIds: string[]) => (agentIds.length === 0 ? t('scope.inSentence') : agentIds.length === 1 ? (coworkers.find(c => c.id === agentIds[0])?.name ?? t('scope.many', { count: 1 })) : t('scope.many', { count: agentIds.length })),
        channel: (email: boolean) => t(email ? 'channel.emailInSentence' : 'channel.appInSentence'),
    }
}

// The rule in one line, its values in the foreground.
export function AlertSummary({ alert, coworkers, className }: { alert: RunAlert; coworkers: CoworkerOption[]; className?: string }) {
    const t = useTranslations('notifications.settings.alerts')
    const labels = useAlertLabels(coworkers)
    const b = (chunks: ReactNode) => <span className="font-medium text-foreground">{chunks}</span>
    return (
        <span className={cn('text-sm text-muted-foreground', className)}>
            {t.rich(`summary.${alert.kind}`, { b, count: alert.threshold, window: labels.window(alert.windowHours), wait: labels.threshold('approvals', alert.threshold), scope: labels.scope(alert.agentIds) })}
        </span>
    )
}

// Every coworker, or the few ticked. The trigger is the caller's: a token in a sentence, a row.
export function ScopeMenu({ agentIds, coworkers, onChange, children, align = 'start' }: { agentIds: string[]; coworkers: CoworkerOption[]; onChange: (agentIds: string[]) => void; children: ReactNode; align?: 'start' | 'end' }) {
    const t = useTranslations('notifications.settings.alerts.scope')
    const toggle = (id: string, on: boolean) => onChange(on ? [...agentIds, id] : agentIds.filter(other => other !== id))
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
            <DropdownMenuContent align={align} className="max-h-72 w-64">
                <DropdownMenuCheckboxItem checked={agentIds.length === 0} onCheckedChange={() => onChange([])} onSelect={event => event.preventDefault()}>
                    <UsersIcon />
                    {t('every')}
                </DropdownMenuCheckboxItem>
                <DropdownMenuSeparator />
                {coworkers.map(coworker => (
                    <DropdownMenuCheckboxItem key={coworker.id} checked={agentIds.includes(coworker.id)} onCheckedChange={on => toggle(coworker.id, on)} onSelect={event => event.preventDefault()}>
                        <CoworkerAvatar id={coworker.id} size={14} />
                        <span className="truncate">{coworker.name}</span>
                    </DropdownMenuCheckboxItem>
                ))}
            </DropdownMenuContent>
        </DropdownMenu>
    )
}

export function CoworkerStack({ agentIds }: { agentIds: string[] }) {
    if (agentIds.length === 0) return <UsersIcon className="size-4 text-muted-foreground" />
    return (
        <span className="flex -space-x-1.5 rtl:space-x-reverse">
            {agentIds.slice(0, 3).map(id => (
                <CoworkerAvatar key={id} id={id} size={14} className="rounded-full ring-2 ring-popover" />
            ))}
        </span>
    )
}

export function EstimateLine({ count, className }: { count: number | null; className?: string }) {
    const t = useTranslations('notifications.settings.alerts')
    if (count === null) return null
    return <p className={cn('text-xs', count > 0 ? 'text-foreground' : 'text-muted-foreground', className)}>{t('estimate', { count })}</p>
}
