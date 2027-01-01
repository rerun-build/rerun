'use client'

import { track } from '@rerun/analytics/client'
import type { OrganizationPayment, OrganizationPaymentStatus } from '@rerun/contracts'
import { Badge, PANEL_CARD, PanelList, PanelRow, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, type BadgeTone } from '@rerun/ui/primitives'
import type { ComponentType, ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { Building2, CoinsIcon, DownloadIcon, MonitorIcon, PlusIcon, Receipt, Smartphone, Wallet } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { isOwed, type PaymentWords, type UpcomingPayment } from './usePaymentWords'

const TONES: Record<OrganizationPaymentStatus, BadgeTone> = { paid: 'green', due: 'neutral', failed: 'red', retrying: 'orange', refunded: 'neutral', partlyRefunded: 'neutral', notCharged: 'neutral', credited: 'neutral' }

function iconOf({ kind, what }: OrganizationPayment): ComponentType<{ className?: string }> {
    if (kind !== 'payment') return Wallet
    switch (what.kind) {
        case 'addOns':
            return PlusIcon
        case 'credits':
            return CoinsIcon
        case 'apps':
            return what.pack === 'desktop' ? MonitorIcon : Smartphone
        case 'trialStart':
        case 'other':
            return Receipt
        default:
            return Building2
    }
}

function StatusBadge({ status, words }: { status: OrganizationPaymentStatus | 'upcoming'; words: PaymentWords }) {
    return (
        <Badge size="sm" glow={false} tone={status === 'upcoming' ? 'neutral' : TONES[status]} animated={status === 'retrying'}>
            {words.t(`status.${status}`)}
        </Badge>
    )
}

function Amount({ payment, words }: { payment: OrganizationPayment; words: PaymentWords }) {
    return <span className={cn('text-sm font-medium whitespace-nowrap tabular-nums', payment.status === 'notCharged' && 'text-muted-foreground', isOwed(payment) && 'text-destructive')}>{words.amount(payment)}</span>
}

function UpcomingAmount({ upcoming, words }: { upcoming: UpcomingPayment; words: PaymentWords }) {
    return (
        <span className="text-sm font-medium whitespace-nowrap text-muted-foreground tabular-nums">
            {words.amount(upcoming)} <span className="block text-xs font-normal">{words.t('taxesExcluded')}</span>
        </span>
    )
}

// A payment still to be made is paid from its line; every other one gives its invoice or its receipt.
function RowAction({ payment, words }: { payment: OrganizationPayment; words: PaymentWords }) {
    const { payUrl, documentUrl, what } = payment
    if (payUrl)
        return (
            <Button asChild size="xs" variant="outline">
                <a href={payUrl} target="_blank" rel="noopener noreferrer" onClick={() => track('org_billing_failed_payment_paid', { from: 'history_row' })}>
                    {words.t('payNow')}
                </a>
            </Button>
        )
    if (!documentUrl) return null
    return (
        <Button asChild size="xs" variant="ghost" className="text-muted-foreground">
            <a href={documentUrl} target="_blank" rel="noopener noreferrer" aria-label={words.t('invoice')} onClick={() => track('org_billing_invoice_opened', { kind: what.kind })}>
                <DownloadIcon />
                <span className="max-sm:hidden">{words.t('invoice')}</span>
            </a>
        </Button>
    )
}

type RowsProps = { payments: OrganizationPayment[]; upcoming: UpcomingPayment | null; words: PaymentWords }

// On a narrow page, one row per payment.
export function PaymentRows({ payments, upcoming, words }: RowsProps) {
    return (
        <PanelList>
            {upcoming && <PanelRow icon={Building2} title={words.upcomingTitle(upcoming)} meta={<UpcomingAmount upcoming={upcoming} words={words} />} description={<Said badge={<StatusBadge status="upcoming" words={words} />}>{words.upcomingDetail(upcoming)}</Said>} />}
            {payments.map(payment => (
                <PanelRow
                    key={payment.id}
                    icon={iconOf(payment)}
                    title={words.title(payment)}
                    meta={<Amount payment={payment} words={words} />}
                    description={
                        <Said badge={payment.status !== 'paid' && <StatusBadge status={payment.status} words={words} />} owed={isOwed(payment)}>
                            {[words.date(payment.at), words.detail(payment)].filter(Boolean).join(' · ')}
                        </Said>
                    }
                    actions={<RowAction payment={payment} words={words} />}
                />
            ))}
        </PanelList>
    )
}

function Said({ badge, owed = false, children }: { badge: ReactNode; owed?: boolean; children: ReactNode }) {
    return (
        <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
            {badge}
            <span className={cn(owed && 'text-destructive')}>{children}</span>
        </span>
    )
}

const HEAD = 'h-auto px-3 py-2 text-xs font-medium text-muted-foreground'
const CELL = 'px-3 py-2.5'

export function PaymentTable({ payments, upcoming, words }: RowsProps) {
    const { t } = words
    return (
        <div className={cn('overflow-hidden', PANEL_CARD)}>
            <Table className="table-fixed">
                <colgroup>
                    <col className="w-28" />
                    <col />
                    <col className="w-44" />
                    <col className="w-36" />
                    <col className="w-28" />
                    <col className="w-28" />
                </colgroup>
                <TableHeader>
                    <TableRow className="hover:bg-transparent">
                        <TableHead className={HEAD}>{t('columns.date')}</TableHead>
                        <TableHead className={HEAD}>{t('columns.what')}</TableHead>
                        <TableHead className={HEAD}>{t('columns.card')}</TableHead>
                        <TableHead className={HEAD}>{t('columns.status')}</TableHead>
                        <TableHead className={cn(HEAD, 'text-end')}>{t('columns.amount')}</TableHead>
                        <TableHead className={HEAD}>
                            <span className="sr-only">{t('invoice')}</span>
                        </TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {upcoming && (
                        <TableRow>
                            <TableCell className={cn(CELL, 'text-muted-foreground tabular-nums')}>{words.date(upcoming.at)}</TableCell>
                            <TableCell className={CELL}>
                                <What title={words.upcomingTitle(upcoming)} detail={words.upcomingDetail(upcoming)} />
                            </TableCell>
                            <TableCell />
                            <TableCell className={CELL}>
                                <StatusBadge status="upcoming" words={words} />
                            </TableCell>
                            <TableCell className={cn(CELL, 'text-end')}>
                                <UpcomingAmount upcoming={upcoming} words={words} />
                            </TableCell>
                            <TableCell />
                        </TableRow>
                    )}
                    {payments.map(payment => (
                        <TableRow key={payment.id}>
                            <TableCell className={cn(CELL, 'text-muted-foreground tabular-nums')}>
                                <time dateTime={payment.at}>{words.date(payment.at)}</time>
                            </TableCell>
                            <TableCell className={CELL}>
                                <What title={words.title(payment)} detail={words.detail(payment)} owed={isOwed(payment)} />
                            </TableCell>
                            <TableCell className={cn(CELL, 'truncate text-muted-foreground')}>{words.card(payment)}</TableCell>
                            <TableCell className={CELL}>
                                <StatusBadge status={payment.status} words={words} />
                            </TableCell>
                            <TableCell className={cn(CELL, 'text-end')}>
                                <Amount payment={payment} words={words} />
                            </TableCell>
                            <TableCell className="px-2 py-1.5 text-end">
                                <RowAction payment={payment} words={words} />
                            </TableCell>
                        </TableRow>
                    ))}
                </TableBody>
            </Table>
        </div>
    )
}

function What({ title, detail, owed = false }: { title: string; detail: string | null; owed?: boolean }) {
    return (
        <>
            <p className="truncate font-medium" title={title}>
                {title}
            </p>
            {detail && (
                <p title={detail} className={cn('truncate text-xs', owed ? 'text-destructive' : 'text-muted-foreground')}>
                    {detail}
                </p>
            )}
        </>
    )
}
