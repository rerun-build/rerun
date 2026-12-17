'use client'

import { Alert, AlertAction, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { PanelList, PanelSection } from '@/components/ui/panel-list'
import { PANEL_CARD, PANEL_CARD_INTERACTIVE, PanelRow, PANEL_ROW_SEPARATOR } from '@/components/ui/panel-row'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { AlertCircleIcon, ChevronRight, InboxIcon, MailIcon, Plus } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { useTranslations } from 'next-intl'

import { AlertKindTile, AlertSummary } from './RunAlertParts'
import { newRunAlert, RUN_ALERT_KINDS, RUN_ALERTS_MAX, upsertAlert, type RunAlert, type RunAlertKind } from '@/lib/notifications/run-alerts'

import { RUN_ALERT_ICONS, type RunAlertsProps } from './run-alerts'

const SUGGESTIONS: { kind: RunAlertKind; patch: Partial<RunAlert> }[] = [
    { kind: 'failures', patch: { threshold: 3, windowHours: 24 } },
    { kind: 'approvals', patch: { threshold: 4 } },
    { kind: 'routine', patch: { threshold: 1, email: true } },
]

// Each rule reads as one line; a click opens it on a page of its own. `fired`: how many times each rule
// went off this week, by id.
export function RunAlertsRuleList({ alerts, coworkers, onChange, onEdit, fired }: RunAlertsProps & { onEdit: (alertId: string) => void; fired?: Record<string, number> }) {
    const t = useTranslations('notifications.settings.alerts')
    const full = alerts.length >= RUN_ALERTS_MAX
    const create = (kind: RunAlertKind, patch: Partial<RunAlert> = {}) => {
        const alert = newRunAlert(kind, patch)
        onChange(upsertAlert(alerts, alert))
        onEdit(alert.id)
    }

    if (alerts.length === 0) {
        return (
            <PanelSection label={t('rules.startTitle')} description={t('rules.startDetail')}>
                <div className="@container">
                    <div className="grid gap-2 @lg:grid-cols-3">
                        {SUGGESTIONS.map(({ kind, patch }) => {
                            const suggestion = newRunAlert(kind, { ...patch, id: `suggestion-${kind}` })
                            return (
                                <button key={kind} type="button" onClick={() => create(kind, patch)} className={cn('group flex flex-col items-start gap-3 p-4 text-start outline-none focus-visible:ring-3 focus-visible:ring-ring/50', PANEL_CARD, PANEL_CARD_INTERACTIVE)}>
                                    <AlertKindTile kind={kind} />
                                    <AlertSummary alert={suggestion} coworkers={coworkers} />
                                    <span className="mt-auto flex items-center gap-1 text-xs font-medium text-muted-foreground group-hover:text-foreground">
                                        <Plus className="size-3" />
                                        {t('rules.use')}
                                    </span>
                                </button>
                            )
                        })}
                    </div>
                </div>
            </PanelSection>
        )
    }

    return (
        <PanelSection
            label={t('title')}
            description={t('detail')}
            aside={
                <DropdownMenu>
                    <TooltipDisabledReason reason={full ? t('rules.limit', { max: RUN_ALERTS_MAX }) : undefined}>
                        <DropdownMenuTrigger asChild>
                            <Button type="button" variant="ghost" size="sm" disabled={full}>
                                <Plus />
                                {t('rules.add')}
                            </Button>
                        </DropdownMenuTrigger>
                    </TooltipDisabledReason>
                    <DropdownMenuContent align="end">
                        {RUN_ALERT_KINDS.map(kind => {
                            const KindIcon = RUN_ALERT_ICONS[kind]
                            return (
                                <DropdownMenuItem key={kind} onSelect={() => create(kind)}>
                                    <KindIcon />
                                    {t(`kinds.${kind}.label`)}
                                </DropdownMenuItem>
                            )
                        })}
                    </DropdownMenuContent>
                </DropdownMenu>
            }
        >
            <PanelList>
                {alerts.map(alert => {
                    const ChannelIcon = alert.email ? MailIcon : InboxIcon
                    const firedCount = fired ? (fired[alert.id] ?? 0) : null
                    return (
                        <PanelRow
                            key={alert.id}
                            onClick={() => onEdit(alert.id)}
                            leading={<AlertKindTile kind={alert.kind} className={cn('transition-opacity duration-(--motion-fast) ease-standard', !alert.enabled && 'opacity-35')} />}
                            actions={
                                <>
                                    <Switch aria-label={t('rules.toggle')} checked={alert.enabled} onCheckedChange={enabled => onChange(upsertAlert(alerts, { ...alert, enabled }))} onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()} />
                                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                                </>
                            }
                        >
                            <AlertSummary alert={alert} coworkers={coworkers} />
                            <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                                <span className="flex items-center gap-1">
                                    <ChannelIcon className="size-3" />
                                    {t(alert.email ? 'channel.email' : 'channel.app')}
                                </span>
                                {firedCount !== null && <span className={cn(firedCount > 0 && 'text-foreground')}>{t('rules.fired', { count: firedCount })}</span>}
                            </span>
                        </PanelRow>
                    )
                })}
            </PanelList>
        </PanelSection>
    )
}

// The same section, rows and switches as the list, while it is read.
export function RunAlertsSkeleton() {
    return (
        <section className="flex flex-col gap-2.5" aria-busy>
            <div className="flex items-start justify-between gap-3">
                <div className="flex flex-col gap-1.5">
                    <Skeleton className="h-3.5 w-28" />
                    <Skeleton className="h-3 w-44" />
                </div>
                <Skeleton className="h-7 w-24" />
            </div>
            <div className={cn('overflow-hidden', PANEL_CARD)}>
                {[0, 1, 2].map(row => (
                    <div key={row} className="group/row flex items-center gap-3 ps-4">
                        <Skeleton className="size-8 shrink-0 rounded-lg" />
                        <div className={cn('flex min-w-0 flex-1 items-center gap-3 py-3 pe-4', PANEL_ROW_SEPARATOR)}>
                            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                                <Skeleton className="h-3.5 w-3/4" />
                                <Skeleton className="h-3 w-1/3" />
                            </div>
                            <Skeleton className="h-[22px] w-10 rounded-full" />
                        </div>
                    </div>
                ))}
            </div>
        </section>
    )
}

export function RunAlertsLoadError({ onRetry }: { onRetry: () => void }) {
    const t = useTranslations('notifications.settings.alerts')
    return (
        <Alert variant="danger">
            <AlertCircleIcon />
            <AlertDescription>{t('loadFailed')}</AlertDescription>
            <AlertAction>
                <Button type="button" variant="outline" size="sm" onClick={onRetry}>
                    {t('retry')}
                </Button>
            </AlertAction>
        </Alert>
    )
}
