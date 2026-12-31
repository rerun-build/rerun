'use client'

import { tieredMonthlyCents, WHITE_LABEL_MIN_WORKSPACES, whiteLabelMonthlyCents, type Currency } from '@rerun/contracts'
import { longDate } from '@rerun/i18n/format'
import { CurrencyPicker, CurrencyProvider } from '@rerun/ui/forms'
import { Appear } from '@rerun/ui/motion'
import { Badge, type BadgeTone } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'
import { useState, type ComponentType, type ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { PanelList } from '@/components/ui/panel-list'
import { PanelRow } from '@/components/ui/panel-row'
import { Skeleton } from '@/components/ui/skeleton'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { useInvoiceCurrency } from '@/ee/components/dialogs/billing/useInvoiceCurrency'
import type { AutoTopUp, AutoTopUpChange } from '@/ee/lib/billing/auto-top-up'
import type { OrganizationBillingStatus } from '@/ee/lib/billing/white-label'
import type { OrganizationBilling } from '@/ee/services/organization-billing.service'
import type { SeatsQuote } from '@/ee/services/organization-seats.service'
import { useErrorText } from '@/hooks/useErrorText'
import { CoinsIcon, CreditCardIcon, ExternalLinkIcon } from '@/lib/icons'

import { useAutoTopUpSummary } from './auto-top-up/parts'
import { Heading, Page, Section } from './parts'
import { SeatsDialog, type SeatsDialogTab } from './SeatsDialog'
import type { ConsoleResult, WriteBlock } from './types'
import { useBlockReason } from './useBlockReason'
import { useMoney } from './useMoney'

const WIDTH = 'max-w-3xl'
const HELP_EMAIL = 'help@rerun.build'

const TONES: Record<OrganizationBillingStatus, BadgeTone> = { trialing: 'cyan', active: 'green', past_due: 'red', canceling: 'orange', ended: 'neutral' }

type BillingViewProps = {
    billing: OrganizationBilling
    block: WriteBlock | null
    onQuote: (seats: number) => Promise<ConsoleResult<{ quote: SeatsQuote }>>
    onChangeSeats: (seats: number) => Promise<ConsoleResult>
    onPortal: () => Promise<ConsoleResult>
    onKeep: () => Promise<ConsoleResult>
    onRenew: (seats: number) => Promise<ConsoleResult>
    onKeepSeats: () => Promise<ConsoleResult>
    onAutoTopUp: (change: AutoTopUpChange) => Promise<ConsoleResult>
    onCurrency: (currency: Currency) => Promise<ConsoleResult>
}

export function BillingView({ billing, ...props }: BillingViewProps) {
    const t = useTranslations('organization.billing')
    return (
        <Page width={WIDTH}>
            <div className="space-y-10">
                <Heading title={t('title')} />
                {billing.mode === 'manual' ? (
                    <ManualBilling />
                ) : (
                    <CurrencyProvider currency={billing.currency}>
                        <StripeBilling billing={billing} {...props} />
                    </CurrencyProvider>
                )}
            </div>
        </Page>
    )
}

function ManualBilling() {
    const t = useTranslations('organization.billing.manual')
    return (
        <Section title={t('title')}>
            <p className="pt-4 text-sm text-muted-foreground text-pretty">
                {t.rich('description', {
                    email: () => (
                        <a href={`mailto:${HELP_EMAIL}`} className="text-foreground underline underline-offset-4">
                            {HELP_EMAIL}
                        </a>
                    ),
                })}
            </p>
        </Section>
    )
}

type Pending = 'portal' | 'keep' | 'renew' | 'keepSeats' | null

type Hints = Record<OrganizationBillingStatus, string>

function StripeBilling({ billing, block, onQuote, onChangeSeats, onPortal, onKeep, onRenew, onKeepSeats, onAutoTopUp, onCurrency }: Omit<BillingViewProps, 'billing'> & { billing: Extract<OrganizationBilling, { mode: 'stripe' }> }) {
    const t = useTranslations('organization.billing')
    const tTopUp = useTranslations('organization.autoTopUp')
    const locale = useLocale()
    const errorText = useErrorText()
    const blockReason = useBlockReason(block)
    const heldReason = useBlockReason(billing.heldByRerun ? 'suspended' : null)
    const [changing, setChanging] = useState<SeatsDialogTab | null>(null)
    // Kept while the dialog leaves, so it does not change tab on its way out.
    const [lastTab, setLastTab] = useState<SeatsDialogTab>('once')
    const openSeats = (tab: SeatsDialogTab) => {
        setLastTab(tab)
        setChanging(tab)
    }
    const [pending, setPending] = useState<Pending>(null)
    const [error, setError] = useState<string | null>(null)
    const money = useMoney()
    const date = (iso: string | null) => (iso ? longDate(iso, locale) : '')
    const { status, seats, activeWorkspaces, workspaceCents, proAppsCents, machinesCents, monthlyCents, periodEnd, trialEndsAt, cancelAt, deletionAt, card, scheduledSeats, autoTopUp } = billing
    const addOnsCents = proAppsCents + machinesCents
    const monthlyDetail = (perWorkspaceCents: number) => {
        const parts = { workspace: money(perWorkspaceCents), apps: money(proAppsCents), machines: money(machinesCents) }
        if (proAppsCents > 0 && machinesCents > 0) return t('perWorkspaceAppsAndMachines', parts)
        if (proAppsCents > 0) return t('perWorkspaceAndApps', parts)
        if (machinesCents > 0) return t('perWorkspaceAndMachines', parts)
        return t('perWorkspace', { amount: parts.workspace })
    }

    // The portal and a new subscription leave the page: their button stays busy until it is gone.
    const run = async (which: Exclude<Pending, null>, action: () => Promise<ConsoleResult>) => {
        setPending(which)
        setError(null)
        const result = await action()
        if (result.ok && which !== 'keep' && which !== 'keepSeats') return
        setPending(null)
        if (!result.ok) setError(errorText(result))
    }

    const renewSeats = Math.max(seats, activeWorkspaces, WHITE_LABEL_MIN_WORKSPACES)
    const changeReason = blockReason ?? (status === 'past_due' ? t('settleFirst') : status === 'ended' ? t('endedFirst') : undefined)
    const when: Hints = { trialing: t('trialEnds', { date: date(trialEndsAt) }), active: t('renews', { date: date(periodEnd) }), past_due: t('pastDue'), canceling: t('endsOn', { date: date(cancelAt) }), ended: t('deletedOn', { date: date(deletionAt) }) }
    const hint: Hints = { trialing: t('trialHint'), active: t('cancelHint'), past_due: t('pastDueHint'), canceling: trialEndsAt ? t('cancelingTrialHint') : t('cancelingHint'), ended: t('endedHint') }

    return (
        <>
            <Section title={t('plan')} meta={<Badge size="xs" tone={TONES[status]}>{t(`status.${status}`)}</Badge>}>
                <PanelList>
                    <Row
                        label={t('seats', { count: seats })}
                        detail={t('places', { running: activeWorkspaces, left: Math.max(seats - activeWorkspaces, 0) })}
                        action={
                            <TooltipDisabledReason reason={changeReason}>
                                <Button variant="outline" size="sm" disabled={!!changeReason} onClick={() => openSeats('once')}>
                                    {t('change')}
                                </Button>
                            </TooltipDisabledReason>
                        }
                    />
                    <Appear preset="collapse" show={!!scheduledSeats} initial={false}>
                        {scheduledSeats && (
                            <Row
                                separated
                                label={t('scheduled', { count: scheduledSeats.seats, date: date(scheduledSeats.date) })}
                                detail={billing.priceTiers ? t('monthly', { amount: money(tieredMonthlyCents(billing.priceTiers, scheduledSeats.seats) + addOnsCents) }) : undefined}
                                action={
                                    <TooltipDisabledReason reason={changeReason}>
                                        <Button variant="outline" size="sm" loading={pending === 'keepSeats'} disabled={!!changeReason} onClick={() => run('keepSeats', onKeepSeats)}>
                                            {t('keepSeats', { count: seats })}
                                        </Button>
                                    </TooltipDisabledReason>
                                }
                            />
                        )}
                    </Appear>
                    <AutoTopUpRow saved={autoTopUp} seats={seats} blockReason={status === 'trialing' ? tTopUp('afterTrial') : changeReason} onOpen={() => openSeats('automatic')} />
                    {monthlyCents !== null && workspaceCents !== null && <Row label={t('monthly', { amount: money(monthlyCents) })} detail={monthlyDetail(workspaceCents)} />}
                    <Row label={when[status]} detail={hint[status]} />
                </PanelList>
            </Section>
            <Section title={t('payment')}>
                <PanelList>
                    <Row
                        label={card ? t('card', { cardBrand: card.brand.charAt(0).toUpperCase() + card.brand.slice(1), last4: card.last4 }) : t('noCard')}
                        detail={t('portalHint')}
                        icon={CreditCardIcon}
                        action={
                            <Button variant="outline" size="sm" loading={pending === 'portal'} onClick={() => run('portal', onPortal)}>
                                {t('portal')}
                                <ExternalLinkIcon />
                            </Button>
                        }
                    />
                    <CurrencyRow billing={billing} blockReason={status === 'ended' ? heldReason : blockReason} onCurrency={onCurrency} />
                </PanelList>
            </Section>
            {status === 'trialing' && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-4">
                    <p className="min-w-0 text-sm text-pretty">{t('payNowLead', { count: seats })}</p>
                    <TooltipDisabledReason reason={blockReason}>
                        <Button disabled={!!blockReason} onClick={() => openSeats('once')}>
                            {t('payNow')}
                        </Button>
                    </TooltipDisabledReason>
                </div>
            )}
            {(status === 'canceling' || status === 'ended') && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-4">
                    <p className="min-w-0 text-sm text-pretty">{status === 'canceling' ? t('keepLead', { date: date(cancelAt) }) : t('renewLead', { count: renewSeats, amount: money(whiteLabelMonthlyCents(renewSeats, billing.currency) + addOnsCents), date: date(deletionAt) })}</p>
                    {status === 'canceling' ? (
                        <TooltipDisabledReason reason={blockReason}>
                            <Button loading={pending === 'keep'} disabled={!!blockReason} onClick={() => run('keep', onKeep)}>
                                {t('keep')}
                            </Button>
                        </TooltipDisabledReason>
                    ) : (
                        <TooltipDisabledReason reason={heldReason}>
                            <Button loading={pending === 'renew'} disabled={!!heldReason} onClick={() => run('renew', () => onRenew(renewSeats))}>
                                {t('renew')}
                            </Button>
                        </TooltipDisabledReason>
                    )}
                </div>
            )}
            {error && <p className="text-sm text-destructive">{error}</p>}
            <SeatsDialog
                open={changing !== null}
                onOpenChange={open => !open && setChanging(null)}
                startsOn={lastTab}
                automatic={status !== 'trialing' ? { saved: autoTopUp, onSave: onAutoTopUp } : undefined}
                topUpThreshold={autoTopUp.enabled ? autoTopUp.threshold : undefined}
                seats={seats}
                floor={activeWorkspaces}
                tiers={billing.priceTiers}
                addOnsCents={addOnsCents}
                endsTrial={status === 'trialing'}
                onQuote={onQuote}
                onChange={onChangeSeats}
            />
        </>
    )
}

// The invoices already out keep the currency they were in: the date of the first one in the new currency
// shows until it comes.
function CurrencyRow({ billing, blockReason, onCurrency }: { billing: Extract<OrganizationBilling, { mode: 'stripe' }>; blockReason?: string; onCurrency: BillingViewProps['onCurrency'] }) {
    const t = useTranslations('billing.tiles.payment')
    const locale = useLocale()
    const currency = useInvoiceCurrency(billing, onCurrency)
    const reason = blockReason ?? currency.locked
    return (
        <Row
            label={t('currency')}
            detail={currency.startsAt ? t('currencyFrom', { currency: currency.value, date: longDate(currency.startsAt, locale) }) : undefined}
            icon={CoinsIcon}
            action={
                <TooltipDisabledReason reason={reason}>
                    <CurrencyPicker value={currency.value} onChange={currency.onChange} disabled={!!reason || currency.changing} />
                </TooltipDisabledReason>
            }
        />
    )
}

// `separated`: a row wrapped in its own motion is always the first of its parent, and would lose its hairline.
function Row({ label, detail, icon, action, separated = false }: { label: string; detail?: string; icon?: ComponentType<{ className?: string }>; action?: ReactNode; separated?: boolean }) {
    return (
        <PanelRow title={<span className="block text-pretty whitespace-normal">{label}</span>} icon={icon} actions={action} className={separated ? '[&>span]:border-t!' : undefined}>
            {detail && <span className="text-xs text-pretty text-muted-foreground">{detail}</span>}
        </PanelRow>
    )
}

function AutoTopUpRow({ saved, seats, blockReason, onOpen }: { saved: AutoTopUp; seats: number; blockReason?: string; onOpen: () => void }) {
    const t = useTranslations('organization.autoTopUp')
    const summary = useAutoTopUpSummary()
    const state = !saved.enabled ? null : saved.pausedAt ? ({ tone: 'red', label: t('pausedBadge') } as const) : seats >= saved.max ? ({ tone: 'orange', label: t('limitBadge') } as const) : ({ tone: 'green', label: t('onBadge') } as const)
    return (
        <PanelRow
            title={
                <span className="flex items-center gap-2">
                    {t('title')}
                    {state && (
                        <Badge size="xs" tone={state.tone}>
                            {state.label}
                        </Badge>
                    )}
                </span>
            }
            actions={
                <TooltipDisabledReason reason={blockReason}>
                    <Button variant="outline" size="sm" disabled={!!blockReason} onClick={onOpen}>
                        {t(saved.enabled ? 'edit' : 'setUp')}
                    </Button>
                </TooltipDisabledReason>
            }
        >
            <span className="text-xs text-pretty text-muted-foreground">{summary(saved)}</span>
        </PanelRow>
    )
}

export function BillingSkeleton() {
    const t = useTranslations('organization.billing')
    return (
        <Page width={WIDTH}>
            <div className="space-y-10">
                <Heading title={t('title')} />
                {[4, 2].map((rows, index) => (
                    <Section key={index} title={index === 0 ? t('plan') : t('payment')}>
                        <PanelList>
                            {Array.from({ length: rows }, (_, row) => (
                                <PanelRow key={row} actions={row === 0 ? <Skeleton className="h-8 w-20 rounded-lg" /> : undefined}>
                                    <Skeleton className="h-4 w-40" />
                                    <Skeleton className="h-3.5 w-56" />
                                </PanelRow>
                            ))}
                        </PanelList>
                    </Section>
                ))}
            </div>
        </Page>
    )
}
