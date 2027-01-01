'use client'

import { track } from '@rerun/analytics/client'
import { longDate } from '@rerun/i18n/format'
import { useLocale, useTranslations } from 'next-intl'
import Link from 'next/link'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { CONSOLE_SECTIONS } from '@/ee/lib/organizations/console-routes'
import { ArrowLeftIcon, ArrowRightIcon, EllipsisIcon, PlusIcon } from '@/lib/icons'

import { BuyCreditDialog, type BuyCredit } from '../BuyCreditDialog'
import { CreditTransferDialog } from '../CreditTransferDialog'
import { useMenuGuard } from '../frame/useMenuGuard'
import { useHeldBy, type WriteGuard } from '../frame/WriteGuard'
import { wholeCredits } from '../input'
import { ConsolePage } from '../page/ConsolePage'
import { LimitNote } from '../page/LimitNote'
import { isOpenable, type ConsoleResult, type ConsoleWorkspace, type CreditMovement, type CreditTransfer, type WriteBlock } from '../types'
import { CreditCard, type CardNote } from './CreditCard'
import { CreditCards } from './CreditCards'
import { CreditHistory } from './CreditHistory'
import { CreditsExplainer } from './CreditsExplainer'
import { CreditsInfo, FirstClientLink, FirstClientTask, ReserveEmptyTask, TrialTask } from './CreditTasks'
import { GiveSeveralDialog, type GiveCredits } from './GiveSeveralDialog'
import { ReserveTotals } from './ReserveTotals'
import { byStanding, heldMicros, isOutOfCredits, reserveDays } from './standing'

const LONG_RESERVE_DAYS = 99

type CreditViewProps = {
    reserveMicros: number
    workspaces: ConsoleWorkspace[]
    movements: CreditMovement[]
    hasMore: boolean
    loadingMore: boolean
    // The agency's own, for the band.
    color: string | null
    block: WriteBlock | null
    // What keeps this person from starting the plan: Billing is the owners' alone.
    planBlock: WriteBlock | null
    // False until the plan is paid: the page then shows the way to it.
    canBuy: boolean
    trialEndsAt?: string | null
    onLoadMore: () => void
    onGive: GiveCredits
    onTakeBack: (transfer: CreditTransfer) => Promise<ConsoleResult>
    // Absent where nothing is sold.
    onBuy?: BuyCredit
}

type BuyFrom = 'header' | 'reserve' | 'client' | 'several'
type Moving = { direction: 'allocate' | 'takeBack'; workspaceId?: number }
type NoteKind = 'plan' | 'reserveEmpty' | 'notReady'

export function CreditView({ reserveMicros, workspaces, movements, hasMore, loadingMore, color, block, planBlock, canBuy, trialEndsAt = null, onLoadMore, onGive, onTakeBack, onBuy }: CreditViewProps) {
    const t = useTranslations('organization.credit')
    const tStatus = useTranslations('organization.status')
    const locale = useLocale()
    const held = useHeldBy(block)
    const planHeld = useHeldBy(planBlock)
    const [planNote, setPlanNote] = useState(false)
    const [cardNote, setCardNote] = useState<{ workspaceId: number; kind: NoteKind } | null>(null)
    // `for`: the client the credits are bought for, when the purchase starts from its card.
    const [buying, setBuying] = useState<{ for?: string } | null>(null)
    const [moving, setMoving] = useState<Moving | null>(null)
    const [givingSeveral, setGivingSeveral] = useState(false)

    const clients = byStanding(workspaces)
    const withClients = heldMicros(workspaces)
    const reserveEmpty = wholeCredits(reserveMicros) < 1
    const waitsForPlan = !!onBuy && !canBuy
    const used = !reserveEmpty || withClients > 0 || movements.length > 0
    const asksToBuy = !!onBuy && canBuy && reserveEmpty && workspaces.length > 0 && !block

    const showPlan = (from: BuyFrom) => track('console_credits_plan_note_shown', { from })
    const buy = (from: BuyFrom, workspace?: ConsoleWorkspace) => {
        track('console_credits_buy_opened', { from })
        setBuying({ for: workspace?.name })
    }
    const buyFromPage = (from: BuyFrom) => {
        if (!waitsForPlan) return buy(from)
        showPlan(from)
        setPlanNote(true)
    }
    const giveSeveral = () => (reserveEmpty ? buyFromPage('several') : setGivingSeveral(true))

    const add = (workspace: ConsoleWorkspace) => {
        const say = (kind: NoteKind) => setCardNote({ workspaceId: workspace.id, kind })
        if (!isOpenable(workspace.status)) return say('notReady')
        if (!reserveEmpty) return setMoving({ direction: 'allocate', workspaceId: workspace.id })
        if (!onBuy) return say('reserveEmpty')
        if (canBuy) return buy('client', workspace)
        showPlan('client')
        say('plan')
    }

    const startPlan = (size?: 'sm') => (
        <Button asChild size={size} className="shrink-0 self-start sm:self-auto">
            <Link href={CONSOLE_SECTIONS.billing!} onClick={planHeld.guard(() => track('console_credits_plan_clicked', {}))}>
                {t('plan.action')}
            </Link>
        </Button>
    )

    const noteOf = (workspace: ConsoleWorkspace): CardNote | null => {
        if (cardNote?.workspaceId !== workspace.id) return null
        if (cardNote.kind === 'plan') return waitsForPlan ? { title: t('plan.title'), action: startPlan('sm') } : null
        if (cardNote.kind === 'reserveEmpty') return reserveEmpty ? { title: t('reserveEmpty') } : null
        return isOpenable(workspace.status) ? null : { title: tStatus(workspace.status), line: t('notReady') }
    }

    const lasts = () => {
        const days = reserveDays(reserveMicros, clients)
        if (days === null) return t('lead.unspent')
        return days > LONG_RESERVE_DAYS ? t('lead.long') : t('lead.lasts', { days })
    }
    const lead = () => {
        if (waitsForPlan) return trialEndsAt ? t('lead.trial', { date: longDate(trialEndsAt, locale) }) : t('lead.plan')
        if (onBuy && workspaces.length === 0) return t('lead.empty')
        if (reserveEmpty) return t(onBuy ? 'lead.reserveEmpty' : 'reserveEmpty')
        return lasts()
    }

    return (
        <ConsolePage
            title={t('title')}
            lead={
                <>
                    {lead()} {onBuy && <CreditsInfo />}
                </>
            }
            aside={
                <div className="flex items-center gap-2 max-sm:w-full">
                    {onBuy && !asksToBuy && (
                        <Button onClick={held.guard(() => buyFromPage('header'))} className="max-sm:flex-1">
                            <PlusIcon />
                            {t('buy.action')}
                        </Button>
                    )}
                    <PageMenu
                        held={held}
                        onGiveSeveral={clients.length > 1 && (!!onBuy || !reserveEmpty) ? giveSeveral : undefined}
                        onTakeBack={workspaces.some(({ creditMicros }) => wholeCredits(creditMicros) >= 1) ? () => setMoving({ direction: 'takeBack' }) : undefined}
                    />
                </div>
            }
        >
            <CreditsExplainer color={color} />
            {waitsForPlan && (
                <LimitNote
                    shown={planNote}
                    title={t('plan.title')}
                    line={t(workspaces.length === 0 ? 'plan.firstClient' : 'plan.until')}
                    action={
                        workspaces.length === 0 ? (
                            <FirstClientLink held={held} size="sm">
                                {t('firstClient.action')}
                            </FirstClientLink>
                        ) : (
                            startPlan('sm')
                        )
                    }
                />
            )}
            {workspaces.length === 0 && <FirstClientTask held={held} trial={waitsForPlan && !trialEndsAt} />}
            {waitsForPlan && clients.length > 0 && <TrialTask workspace={clients[0]} endsAt={trialEndsAt} startPlan={startPlan()} />}
            {(used || (!waitsForPlan && workspaces.length > 0)) && <ReserveTotals reserveMicros={reserveMicros} heldMicros={withClients} />}
            {asksToBuy && <ReserveEmptyTask waiting={clients.find(isOutOfCredits) ?? null} onBuy={() => buy('reserve')} />}
            {clients.length > 0 && (used || !waitsForPlan) && (
                <CreditCards
                    workspaces={clients}
                    card={workspace => <CreditCard workspace={workspace} note={noteOf(workspace)} held={held} onAdd={() => add(workspace)} onTakeBack={() => setMoving({ direction: 'takeBack', workspaceId: workspace.id })} />}
                />
            )}
            {movements.length > 0 && <CreditHistory movements={movements} hasMore={hasMore} loadingMore={loadingMore} onLoadMore={onLoadMore} />}
            {onBuy && <BuyCreditDialog open={buying !== null} onOpenChange={open => !open && setBuying(null)} onBuy={onBuy} description={buying?.for ? t('buy.forWorkspace', { workspace: buying.for }) : undefined} />}
            <GiveSeveralDialog open={givingSeveral} onOpenChange={setGivingSeveral} reserveMicros={reserveMicros} workspaces={clients} onGive={onGive} />
            <CreditTransferDialog
                direction={moving?.direction ?? null}
                onOpenChange={open => !open && setMoving(null)}
                reserveMicros={reserveMicros}
                workspaces={workspaces}
                fixedWorkspaceId={moving?.workspaceId}
                onSubmit={async transfer => {
                    if (moving?.direction === 'takeBack') return onTakeBack(transfer)
                    const refusal = (await onGive([transfer])).get(transfer.workspaceId)
                    return refusal ?? { ok: true }
                }}
            />
        </ConsolePage>
    )
}

// What the page does beyond its cards. Taking back from here reaches the clients that are put away too.
function PageMenu({ held, onGiveSeveral, onTakeBack }: { held: WriteGuard; onGiveSeveral?: () => void; onTakeBack?: () => void }) {
    const t = useTranslations('organization.credit')
    const { trigger, onSelect, onCloseAutoFocus } = useMenuGuard(held)
    if (!onGiveSeveral && !onTakeBack) return null
    return (
        <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
                <Button ref={trigger} variant="outline" size="icon" aria-label={t('more')}>
                    <EllipsisIcon />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-auto min-w-52" onCloseAutoFocus={onCloseAutoFocus}>
                {onGiveSeveral && (
                    <DropdownMenuItem onSelect={onSelect(onGiveSeveral)}>
                        <ArrowRightIcon />
                        {t('several.action')}
                    </DropdownMenuItem>
                )}
                {onTakeBack && (
                    <DropdownMenuItem onSelect={onSelect(onTakeBack)}>
                        <ArrowLeftIcon />
                        {t('takeBackCredits')}
                    </DropdownMenuItem>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    )
}
