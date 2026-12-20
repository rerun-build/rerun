'use client'

import { Alert, AlertAction, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { PanelList, PanelSection } from '@/components/ui/panel-list'
import { PANEL_CARD, PANEL_CARD_INTERACTIVE, PANEL_ROW_SEPARATOR, PanelToggle } from '@/components/ui/panel-row'
import { Skeleton } from '@/components/ui/skeleton'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { AlertCircleIcon, InboxIcon, MailIcon, Plus, Trash2 } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { useTranslations } from 'next-intl'
import { useEffect, useState } from 'react'

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import type { CoworkerOption } from '@/hooks/useCoworkerOptions'
import { useAlertEstimate } from '@/hooks/useRunAlerts'

import { AlertKindTile, AlertSummary } from './RunAlertParts'
import { RunAlertEditor } from './RunAlertEditor'
import { newRunAlert, RUN_ALERT_KINDS, RUN_ALERTS_MAX, upsertAlert, type RunAlert, type RunAlertKind } from '@/lib/notifications/run-alerts'

import { RUN_ALERT_ICONS, type RunAlertsProps } from './run-alerts'

const SUGGESTIONS: { kind: RunAlertKind; patch: Partial<RunAlert> }[] = [
    { kind: 'failures', patch: { threshold: 3, windowHours: 24 } },
    { kind: 'approvals', patch: { threshold: 4 } },
    { kind: 'routine', patch: { threshold: 1, email: true } },
]

const rowId = (alertId: string) => `run-alert-${alertId}`

// Each rule is a switch; once on, the sentence that sets it opens under it. `fired`: how many times each
// rule went off this week, by id. `focusId`: the rule an alert that went off was opened on.
export function RunAlertsRuleList({ alerts, coworkers, onChange, fired, focusId }: RunAlertsProps & { fired?: Record<string, number>; focusId?: string | null }) {
    const t = useTranslations('notifications.settings.alerts')
    const full = alerts.length >= RUN_ALERTS_MAX
    // Only the rule last worked on counts its week: one estimate at a time, as the hub answers them in turn.
    const [activeId, setActiveId] = useState<string | null>(null)
    const create = (kind: RunAlertKind, patch: Partial<RunAlert> = {}) => {
        const alert = newRunAlert(kind, patch)
        setActiveId(alert.id)
        onChange([alert, ...alerts])
    }
    const save = (alert: RunAlert) => onChange(upsertAlert(alerts, alert))

    useEffect(() => {
        if (focusId) document.getElementById(rowId(focusId))?.scrollIntoView({ block: 'center' })
    }, [focusId])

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
                    <DropdownMenuContent align="end" className="w-auto">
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
                {alerts.map(alert => (
                    <RunAlertRow key={alert.id} alert={alert} coworkers={coworkers} fired={fired ? (fired[alert.id] ?? 0) : null} active={activeId === alert.id} onActive={() => setActiveId(alert.id)} onChange={save} onDelete={() => onChange(alerts.filter(other => other.id !== alert.id))} />
                ))}
            </PanelList>
        </PanelSection>
    )
}

function RunAlertRow({ alert, coworkers, fired, active, onActive, onChange, onDelete }: { alert: RunAlert; coworkers: CoworkerOption[]; fired: number | null; active: boolean; onActive: () => void; onChange: (alert: RunAlert) => void; onDelete: () => void }) {
    const t = useTranslations('notifications.settings.alerts')
    const estimate = useAlertEstimate(alert.enabled && active ? alert : undefined)
    const ChannelIcon = alert.email ? MailIcon : InboxIcon
    return (
        <PanelToggle
            id={rowId(alert.id)}
            leading={<AlertKindTile kind={alert.kind} className={cn('transition-opacity duration-(--motion-fast) ease-standard', !alert.enabled && 'opacity-35')} />}
            title={t(`kinds.${alert.kind}.label`)}
            description={
                <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                    <span className="flex items-center gap-1">
                        <ChannelIcon className="size-3" />
                        {t(alert.email ? 'channel.email' : 'channel.app')}
                    </span>
                    {!alert.enabled ? <span>{t('rules.off')}</span> : fired !== null && <span className={cn(fired > 0 && 'text-foreground')}>{t('rules.fired', { count: fired })}</span>}
                    {!alert.enabled && <AlertSummary alert={alert} coworkers={coworkers} className="basis-full text-xs" />}
                </span>
            }
            checked={alert.enabled}
            onCheckedChange={enabled => {
                if (enabled) onActive()
                onChange({ ...alert, enabled })
            }}
            trailing={
                <ConfirmDialog title={t('editor.confirmTitle')} description={t('editor.confirmDescription')} confirmLabel={t('editor.delete')} onConfirm={onDelete}>
                    <Button type="button" variant="ghost" size="icon-sm" aria-label={t('editor.delete')} className="text-muted-foreground hover:text-destructive">
                        <Trash2 />
                    </Button>
                </ConfirmDialog>
            }
        >
            <div className="rounded-lg bg-background/70 px-3 py-2" onPointerEnter={onActive} onFocusCapture={onActive}>
                <RunAlertEditor alert={alert} coworkers={coworkers} estimate={estimate} onChange={onChange} />
            </div>
        </PanelToggle>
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
