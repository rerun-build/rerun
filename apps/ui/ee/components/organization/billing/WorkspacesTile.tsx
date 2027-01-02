'use client'

import { tieredMonthlyCents, WHITE_LABEL_TRIAL_WORKSPACES } from '@rerun/contracts'
import { Appear } from '@rerun/ui/motion'
import { Badge } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useState, type MouseEventHandler, type ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { Tile } from '@/ee/components/dialogs/billing/tiles/bits'
import type { AutoTopUp } from '@/ee/lib/billing/auto-top-up'
import { Building2 } from '@/lib/icons'

import { useAutoTopUpSummary } from '../auto-top-up/parts'
import type { WriteGuard } from '../frame/WriteGuard'
import { LimitNote } from '../page/LimitNote'
import { PlacesGauge } from '../page/PlacesGauge'
import type { SeatsDialogTab } from '../SeatsDialog'
import { SquareLogo } from '../SquareLogo'
import { holdsPlace, type ConsoleWorkspace } from '../types'
import { PayInvoiceButton, RenewButton } from './BillingButtons'
import type { BillingActions } from './types'
import type { BillingFacts, StripeBilling } from './useBillingFacts'

const CLIENTS_SHOWN = 3

type WorkspacesTileProps = { billing: StripeBilling; facts: BillingFacts; clients: ConsoleWorkspace[]; actions: BillingActions; held: WriteGuard; onOpenSeats: (tab: SeatsDialogTab) => void }

export function WorkspacesTile({ billing, facts, clients, actions, held, onOpenSeats }: WorkspacesTileProps) {
    const t = useTranslations('organization.billing')
    const [told, setTold] = useState(false)
    const { status, prorated, seats, activeWorkspaces, autoTopUp } = billing
    // Held by Rerun, nothing they settle would lift it: their block says so.
    const locked = billing.heldByRerun ? null : status === 'past_due' || status === 'paymentDue' || status === 'ended' ? status : null
    // The control stays live: what has to be settled first unfolds under it.
    const unlessLocked = (run: () => void) => (locked ? () => setTold(value => !value) : held.guard(run))

    if (facts.trial)
        return (
            <Tile icon={Building2} title={t('tiles.workspaces')}>
                <Places billing={billing} trial />
                <p className="text-xs text-pretty text-muted-foreground">{t('tiles.trialLine', { running: activeWorkspaces, waiting: Math.max(seats - Math.max(activeWorkspaces, WHITE_LABEL_TRIAL_WORKSPACES), 0), date: facts.date(billing.trialEndsAt) })}</p>
                <OpenClients clients={clients} />
            </Tile>
        )
    return (
        <Tile
            icon={Building2}
            title={t('tiles.workspaces')}
            actions={
                !prorated && (
                    <div className="flex flex-1 flex-col gap-3">
                        <Button variant="outline" size="sm" onClick={unlessLocked(() => onOpenSeats('once'))}>
                            {t('change')}
                        </Button>
                        <LimitNote
                            shown={told && locked !== null}
                            title={locked ? t(`locked.${locked}`) : ''}
                            action={locked === 'ended' ? <RenewButton actions={actions} seats={facts.renewSeats} /> : <PayInvoiceButton billing={billing} actions={actions} />}
                        />
                    </div>
                )
            }
        >
            <Places billing={billing} />
            <p className="text-xs text-pretty text-muted-foreground">{t('places', { running: activeWorkspaces, left: Math.max(seats - activeWorkspaces, 0) })}</p>
            {!facts.over && autoTopUp && (
                <>
                    <ScheduledRule billing={billing} facts={facts} busy={actions.pending === 'keepSeats'} onKeep={unlessLocked(actions.onKeepSeats)} />
                    <AutoTopUpRule saved={autoTopUp} seats={seats} onOpen={unlessLocked(() => onOpenSeats('automatic'))} />
                </>
            )}
        </Tile>
    )
}

function Places({ billing: { activeWorkspaces: used, seats }, trial = false }: { billing: StripeBilling; trial?: boolean }) {
    const t = useTranslations('organization.billing.tiles')
    const label = t('open', { open: used, total: seats })
    return (
        <>
            <p className="flex flex-wrap items-baseline gap-x-2 text-sm text-muted-foreground">
                <span className="text-3xl font-semibold tracking-tight text-foreground tabular-nums">{label}</span>
                {t('openLabel')}
            </p>
            <PlacesGauge taken={used} max={seats} trial={trial} label={label} />
        </>
    )
}

function OpenClients({ clients }: { clients: ConsoleWorkspace[] }) {
    const open = clients.filter(client => holdsPlace(client.status)).slice(0, CLIENTS_SHOWN)
    if (open.length === 0) return null
    return (
        <ul className="flex flex-wrap gap-1.5 pt-1">
            {open.map(client => (
                <li key={client.id} className="flex min-w-0 items-center gap-1.5 rounded-full bg-background py-0.5 ps-0.5 pe-2 text-xs ring-1 ring-border">
                    <SquareLogo name={client.name} iconUrl={client.iconUrl} className="size-4 rounded-full" />
                    <span className="truncate">{client.name}</span>
                </li>
            ))}
        </ul>
    )
}

function Rule({ title, line, action }: { title: ReactNode; line?: string; action: ReactNode }) {
    return (
        <div className="flex items-center gap-3 border-t border-border/70 pt-3">
            <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 text-sm font-medium">{title}</p>
                {line && <p className="text-xs text-pretty text-muted-foreground">{line}</p>}
            </div>
            {action}
        </div>
    )
}

type Press = MouseEventHandler<HTMLButtonElement>

// The lower count asked for, what it will cost, and the way to keep the one paid for.
function ScheduledRule({ billing: { scheduledSeats, priceTiers, proAppsCents, machinesCents, seats }, facts, busy, onKeep }: { billing: StripeBilling; facts: BillingFacts; busy: boolean; onKeep: Press }) {
    const t = useTranslations('organization.billing')
    return (
        <Appear preset="collapse" show={!!scheduledSeats} initial={false}>
            {scheduledSeats && (
                <Rule
                    title={t('scheduled', { count: scheduledSeats.seats, date: facts.date(scheduledSeats.date) })}
                    line={priceTiers ? t('monthly', { amount: facts.money(tieredMonthlyCents(priceTiers, scheduledSeats.seats) + proAppsCents + machinesCents) }) : undefined}
                    action={
                        <Button variant="outline" size="sm" loading={busy} onClick={onKeep}>
                            {t('keepSeats', { count: seats })}
                        </Button>
                    }
                />
            )}
        </Appear>
    )
}

function AutoTopUpRule({ saved, seats, onOpen }: { saved: AutoTopUp; seats: number; onOpen: Press }) {
    const t = useTranslations('organization.autoTopUp')
    const summary = useAutoTopUpSummary()
    const state = !saved.enabled ? null : saved.pausedAt ? ({ tone: 'red', label: t('pausedBadge') } as const) : seats >= saved.max ? ({ tone: 'orange', label: t('limitBadge') } as const) : ({ tone: 'green', label: t('onBadge') } as const)
    return (
        <Rule
            title={
                <>
                    {t('title')}
                    {state && (
                        <Badge size="sm" tone={state.tone} glow={false}>
                            {state.label}
                        </Badge>
                    )}
                </>
            }
            line={summary(saved)}
            action={
                <Button variant="outline" size="sm" onClick={onOpen}>
                    {t(saved.enabled ? 'edit' : 'setUp')}
                </Button>
            }
        />
    )
}
