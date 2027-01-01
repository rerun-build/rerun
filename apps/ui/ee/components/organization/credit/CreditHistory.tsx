'use client'

import { track } from '@rerun/analytics/client'
import { formatCredits } from '@rerun/contracts'
import { fullDateTime, shortDate } from '@rerun/i18n/format'
import { PANEL_CARD, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { ArrowLeftIcon, ArrowRightIcon, CoinsIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { Section } from '../parts'
import type { CreditMovement } from '../types'

const PAGE_SIZE = 10
const SIDE_CELL = 'max-w-48 truncate text-muted-foreground max-md:hidden'

type CreditHistoryProps = { movements: CreditMovement[]; hasMore: boolean; loadingMore: boolean; onLoadMore: () => void }

// The rows already read unfold first, then the next page is asked for.
export function CreditHistory({ movements, hasMore, loadingMore, onLoadMore }: CreditHistoryProps) {
    const t = useTranslations('organization.credit')
    const [limit, setLimit] = useState(PAGE_SIZE)

    const showMore = () => {
        track('console_credits_history_more', {})
        const next = limit + PAGE_SIZE
        setLimit(next)
        if (hasMore && movements.length < next) onLoadMore()
    }

    return (
        <Section title={t('history')} description={t('historyLine')}>
            <div className={cn('overflow-hidden', PANEL_CARD)}>
                <Table>
                    <TableHeader>
                        <TableRow className="hover:bg-transparent">
                            <TableHead className="ps-4 text-xs font-normal text-muted-foreground">{t('columns.movement')}</TableHead>
                            <TableHead className="text-xs font-normal text-muted-foreground max-md:hidden">{t('columns.by')}</TableHead>
                            <TableHead className="text-xs font-normal text-muted-foreground max-md:hidden">{t('columns.note')}</TableHead>
                            <TableHead className="text-xs font-normal text-muted-foreground">{t('columns.date')}</TableHead>
                            <TableHead className="pe-4 text-end text-xs font-normal text-muted-foreground">{t('title')}</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {movements.slice(0, limit).map(movement => (
                            <MovementRow key={movement.id} movement={movement} />
                        ))}
                    </TableBody>
                </Table>
            </div>
            {(movements.length > limit || hasMore) && (
                <Button variant="outline" size="sm" className="self-center" loading={loadingMore} onClick={showMore}>
                    {t('loadMore')}
                </Button>
            )}
        </Section>
    )
}

function MovementRow({ movement }: { movement: CreditMovement }) {
    const t = useTranslations('organization.credit')
    const locale = useLocale()
    const { kind, micros, reversed, reversalOf, actorName, note, createdAt } = movement
    const gained = micros > 0
    const MovementIcon = kind === 'purchase' ? CoinsIcon : gained ? ArrowLeftIcon : ArrowRightIcon
    const outcome = reversed ? t('reversed') : reversalOf ? t('reversal') : null
    const details = [actorName, note].filter(Boolean).join(' · ')
    return (
        <TableRow>
            <TableCell className="w-full max-w-0 py-2.5 ps-4">
                <span className="flex min-w-0 items-center gap-3">
                    <MovementIcon className="size-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0">
                        <span className="block truncate">{t(`kinds.${kind}`, { workspace: movement.workspaceName ?? t('deletedWorkspace') })}</span>
                        {outcome && <span className="block truncate text-xs text-muted-foreground">{outcome}</span>}
                        {details && <span className="block truncate text-xs text-muted-foreground md:hidden">{details}</span>}
                    </span>
                </span>
            </TableCell>
            <TableCell className={SIDE_CELL}>{actorName}</TableCell>
            <TableCell className={SIDE_CELL} title={note ?? undefined}>
                {note}
            </TableCell>
            <TableCell className="text-muted-foreground">
                <time dateTime={createdAt} title={fullDateTime(createdAt, locale)}>
                    {shortDate(createdAt, locale)}
                </time>
            </TableCell>
            <TableCell className="pe-4 text-end">
                <span dir="ltr" className={cn('tabular-nums', reversed ? 'text-muted-foreground line-through' : gained && 'text-success')}>
                    {gained ? '+' : '−'}
                    {formatCredits(Math.abs(micros), locale)}
                </span>
            </TableCell>
        </TableRow>
    )
}
