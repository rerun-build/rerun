'use client'

import { useCurrency } from '@rerun/ui/forms'
import { Badge } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { INCLUDED_MACHINE_SIZE, addonPriceCents, machineDiskGib, machinePriceCents, type Currency } from '@/ee/lib/billing/plans'
import { cardBrandName } from '@/ee/lib/billing/card-brand'
import { cn } from '@/lib/utils'

import { MachineSizeCards, StorageRow } from '../machine/MachinePicker'
import { BilledFlow, PayFooter, SummaryRows, TermsConsent, UsdFlow, type SummaryRow } from '../parts'
import { CardBrand, cardExpiry, Note, Panel, TILE_FRAME } from './bits'
import { useMachineChange, type MachineChange, type MachineDraft } from './useMachineChange'
import type { PanelProps } from './views'

// The size cards, and under them everything about paying for the change in one frame.
export function MachinePanel({ draft, onDraft, ...props }: PanelProps & { draft?: MachineDraft | null; onDraft?: (draft: MachineDraft) => void }) {
    const t = useTranslations('billing.machine')
    const change = useMachineChange({ state: props.state, onDone: props.onDone, draft, onDraft })
    const { state, lockedReason } = change
    const paying = change.changed && !lockedReason && (change.grows || change.startsPro)
    return (
        <Panel>
            <MachineNotes change={change} />
            <MachineSizeCards current={change.held.machineSize} selected={change.size} interval={state.interval} onSelect={change.setSize} unavailable={change.unavailable} disabledReason={lockedReason} />
            <StorageRow packs={change.packs} onChange={change.setPacks} interval={state.interval} minPacks={change.minPacks} lessReason={change.lessReason} disabledReason={lockedReason} />
            {!change.changed || lockedReason ? (
                <>
                    {change.trial && !lockedReason && <p className="text-center text-xs text-muted-foreground">{t('trial.body')}</p>}
                    <IdleNote change={change} />
                </>
            ) : paying ? (
                <>
                    <Checkout change={change} go={props.go} />
                    {change.shrinks && <Note>{t('notes.partLater', { date: change.renewal })}</Note>}
                    <PayAction change={change} />
                </>
            ) : (
                <LaterFooter change={change} />
            )}
        </Panel>
    )
}

function MachineNotes({ change }: { change: MachineChange }) {
    const t = useTranslations('billing.machine')
    const tSize = useTranslations('billing.machine.sizes')
    const { state, pending, resizing, lockedReason, renewal } = change
    return (
        <>
            {lockedReason && <Note>{lockedReason}</Note>}
            {pending && <Note>{t('notes.pending', { size: tSize(state.machineSize), disk: machineDiskGib(state.machineSize, state.quantities.storage_pack, state.giftedStorageGib), date: renewal })}</Note>}
            {resizing && <Note>{t('notes.resizing')}</Note>}
        </>
    )
}

function Checkout({ change, go }: { change: MachineChange; go: PanelProps['go'] }) {
    const t = useTranslations('billing.machine')
    const tSize = useTranslations('billing.machine.sizes')
    const { currency } = useCurrency()
    const tInvoice = useTranslations('billing.tiles.invoice')
    return (
        <div className={cn('flex flex-col divide-y divide-border', TILE_FRAME)}>
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <span className="text-sm font-medium">{t('rows.machine', change.to)}</span>
                {change.startsPro && (
                    <Badge size="sm" tone="brand">
                        {t('total.startsProBadge')}
                    </Badge>
                )}
            </div>
            {change.startsPro && (
                <div className="flex flex-col gap-1.5 px-4 py-3 text-sm">
                    {checkoutRows(change, currency, tInvoice, tSize).map(row => (
                        <div key={row.label} className="flex justify-between gap-4 text-muted-foreground">
                            <span>{row.label}</span>
                            <span className="tabular-nums">{row.value}</span>
                        </div>
                    ))}
                </div>
            )}
            <div className="flex items-baseline justify-between gap-4 px-4 py-3">
                <span className="flex flex-col">
                    <span className="text-sm font-medium">{t('rows.dueToday')}</span>
                    <span className="text-xs text-muted-foreground">{t.rich('total.then', { amount: () => <BilledFlow cents={change.recurringCents} interval={change.state.interval} /> })}</span>
                </span>
                <span className="text-xl font-semibold tabular-nums">
                    <DueToday change={change} />
                </span>
            </div>
            <div className="px-4 py-2">
                <PaymentLine change={change} go={go} />
            </div>
        </div>
    )
}

// The card the change is charged on, or the way to add one right where it is missing.
function PaymentLine({ change, go }: { change: MachineChange; go: PanelProps['go'] }) {
    const t = useTranslations('billing.machine')
    const tCard = useTranslations('billing.tiles.card')
    const card = change.state.card
    return (
        <div className="flex flex-wrap items-center gap-3 py-1">
            <CardBrand brand={card?.brand ?? null} />
            <div className="min-w-0 flex-1 basis-40">
                {card ? (
                    <>
                        <p className="truncate text-sm font-medium">{tCard('number', { network: cardBrandName(card.brand), last4: card.last4 })}</p>
                        <p className="text-xs text-muted-foreground">{tCard('expires', { date: cardExpiry(card) })}</p>
                    </>
                ) : (
                    <>
                        <p className="text-sm font-medium">{tCard('none')}</p>
                        {change.needsCard && <p className="text-xs text-muted-foreground">{t('payment.needed')}</p>}
                    </>
                )}
            </div>
            {change.needsCard ? (
                <Button size="sm" onClick={() => go('card')}>
                    {t('payment.add')}
                </Button>
            ) : (
                <Button size="sm" variant="ghost" onClick={() => go('card')}>
                    {card ? t('payment.change') : t('payment.add')}
                </Button>
            )}
        </div>
    )
}

// What the bill reads once the change is made: on a trial, the whole plan starting today.
function checkoutRows(change: MachineChange, currency: Currency, t: ReturnType<typeof useTranslations<'billing.tiles.invoice'>>, tSize: ReturnType<typeof useTranslations<'billing.machine.sizes'>>): SummaryRow[] {
    const { size, packs, state, recurringCents } = change
    const interval = state.interval
    const machineCents = size === INCLUDED_MACHINE_SIZE ? 0 : machinePriceCents(size, interval, currency)
    const storageCents = packs * addonPriceCents('storage_pack', interval, currency)
    return [
        { label: t('plan'), value: <UsdFlow cents={Math.max(0, recurringCents - machineCents - storageCents)} /> },
        ...(machineCents ? [{ label: t('machine', { size: tSize(size) }), value: <UsdFlow cents={machineCents} /> }] : []),
        ...(packs ? [{ label: t('storage', { count: packs }), value: <UsdFlow cents={storageCents} /> }] : []),
    ]
}

function DueToday({ change }: { change: MachineChange }) {
    if (change.quote === 'loading') return <Skeleton className="inline-block h-4 w-14" />
    return change.dueCents === null ? null : <UsdFlow cents={change.dueCents} />
}

// A missing payment method disables the button with the reason; the button to add one sits above.
function PayAction({ change }: { change: MachineChange }) {
    const t = useTranslations('billing.machine')
    const due = change.dueCents === null ? null : <UsdFlow cents={change.dueCents} />
    const cta = change.startsPro ? (due ? t.rich('cta.startPro', { amount: () => due }) : t('cta.startProPlain')) : due ? t.rich('cta.upgrade', { amount: () => due }) : t('cta.upgradePlain')
    return (
        <PayFooter
            cta={cta}
            footnote={change.sizeChange > 0 ? t('notes.restartShort') : t('notes.diskLive')}
            onClick={change.pay}
            loading={change.submitting}
            disabled={change.needsCard || !change.accepted || change.quote === 'loading'}
            disabledReason={change.needsCard ? t('payment.needed') : !change.accepted ? t('acceptTerms') : undefined}
            error={change.error}
        >
            <TermsConsent checked={change.accepted} onChange={change.setAccepted} />
        </PayFooter>
    )
}

// What a change that costs nothing today reads: the same size kept, or a smaller one from the renewal.
function LaterFooter({ change }: { change: MachineChange }) {
    const t = useTranslations('billing.machine')
    const { from, to, renewal } = change
    if (!change.shrinks) return <PayFooter cta={t('cta.keep', from)} footnote={t('nothingToday')} onClick={change.keep} loading={change.submitting} error={change.error} />
    return (
        <>
            <SummaryRows
                rows={[
                    { label: t('rows.until', { date: renewal }), value: t('rows.machine', from) },
                    { label: t('rows.from', { date: renewal }), value: t('rows.machine', to), strong: true },
                ]}
            />
            <Note>{t('notes.move', { date: renewal })}</Note>
            <PayFooter cta={t('cta.switchOn', { date: renewal })} footnote={t('nothingToday')} onClick={change.switchLater} loading={change.submitting} error={change.error} />
        </>
    )
}

// Under the picker before anything changed: how full the disk is.
function IdleNote({ change }: { change: MachineChange }) {
    const t = useTranslations('billing.machine')
    const machine = change.machine
    if (machine?.usedDiskGib == null) return null
    return <Note>{t('notes.diskUsed', { used: change.usedGb, total: machine.diskGib })}</Note>
}
