'use client'

import { track } from '@rerun/analytics/client'
import { creditsFromMicros, type Currency } from '@rerun/contracts'

import { allocateOrganizationCreditAction, loadOrganizationCreditAction, takeBackOrganizationCreditAction } from '@/ee/actions/organization.actions'
import type { OrganizationCredit } from '@/ee/services/organization-credit.service'

import { attempt } from './attempt'
import { mergeCreditHistory } from './console-data'
import { useConsole, useWriteBlock } from './ConsoleProvider'
import { CreditView } from './credit/CreditView'
import type { ConsoleRefusal, CreditTransfer } from './types'
import { useConsoleChange } from './useConsoleChange'
import { useConsoleData } from './useConsoleData'
import { useBuyCredit } from './useBuyCredit'
import { useTakeBackNotice } from './useTakeBackNotice'

export function CreditScreen({ initial }: { initial: OrganizationCredit }) {
    const block = useWriteBlock()
    const planBlock = useWriteBlock('owner')
    const { workspaces, reserveMicros, brand, planNotStarted, billingNotice, reload: reloadConsole } = useConsole()
    const { data, update, reload } = useConsoleData(initial, loadOrganizationCreditAction, { merge: mergeCreditHistory })
    const { submit } = useConsoleChange(() => Promise.all([reload(), reloadConsole()]))
    const history = useConsoleChange<'more'>(async () => {})
    const noticeTakeBack = useTakeBackNotice()
    const buy = useBuyCredit()

    const loadMore = () =>
        history.run('more', async () => {
            const result = await loadOrganizationCreditAction(data.nextBeforeSeq ?? undefined)
            if (result.ok) update(current => ({ ...current, movements: [...current.movements, ...result.movements.filter(movement => movement.seq < (current.movements.at(-1)?.seq ?? Infinity))], nextBeforeSeq: result.nextBeforeSeq }))
            return result
        })

    const takeBack = async (transfer: CreditTransfer) => {
        const result = await submit(() => takeBackOrganizationCreditAction(transfer))
        if (!result.ok) return result
        const taken = creditsFromMicros(result.micros)
        track('console_credits_taken_back', { credits: taken, took_less: taken < transfer.credits })
        noticeTakeBack(transfer, result.micros)
        return result
    }

    // One after the other: they all leave the same reserve. The page is read again once, at the end.
    const give = async (transfers: CreditTransfer[]) => {
        const refusals = new Map<number, ConsoleRefusal>()
        await submit(async () => {
            for (const transfer of transfers) {
                const result = await attempt(() => allocateOrganizationCreditAction(transfer))
                if (!result.ok) refusals.set(transfer.workspaceId, result)
            }
            return refusals.size < transfers.length ? { ok: true as const } : [...refusals.values()][0]
        })
        const moved = transfers.filter(({ workspaceId }) => !refusals.has(workspaceId))
        track('console_credits_given', { clients: moved.length, credits: moved.reduce((sum, { credits }) => sum + credits, 0), refused: refusals.size })
        return refusals
    }

    // Credits open with the plan: during its free trial, or before it, an organization buys none.
    const canBuy = !planNotStarted && billingNotice?.status !== 'trialing'
    const checkout =
        buy &&
        ((dollars: number, currency: Currency) => {
            track('console_credits_checkout_started', { dollars })
            return buy(dollars, currency)
        })

    return (
        <CreditView
            reserveMicros={reserveMicros}
            workspaces={workspaces}
            movements={data.movements}
            hasMore={data.nextBeforeSeq !== null}
            loadingMore={history.pending === 'more'}
            color={brand.color}
            block={block}
            planBlock={planBlock}
            canBuy={canBuy}
            trialEndsAt={billingNotice?.status === 'trialing' ? billingNotice.date : null}
            onLoadMore={loadMore}
            onGive={give}
            onTakeBack={takeBack}
            onBuy={checkout}
        />
    )
}
