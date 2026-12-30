'use client'

import { tieredMonthlyCents, tieredWorkspaceCents, WHITE_LABEL_MIN_WORKSPACES, WHITE_LABEL_SELF_SERVE_MAX, type WhiteLabelStripeTier } from '@rerun/contracts'
import { longDate } from '@rerun/i18n/format'
import { Segmented } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'
import { useRef, useState, type FormEvent, type ReactNode } from 'react'

import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { PANEL_CARD } from '@/components/ui/panel-row'
import { Skeleton } from '@/components/ui/skeleton'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import type { AutoTopUp, AutoTopUpChange } from '@/ee/lib/billing/auto-top-up'
import { useErrorText } from '@/hooks/useErrorText'
import { LayoutGridIcon } from '@/lib/icons'
import { landingUrl } from '@/lib/site'
import { cn } from '@/lib/utils'

import { AutoTopUpForm } from './auto-top-up/AutoTopUpForm'
import { CountStepper } from './CountStepper'
import { AmountLine } from './parts'
import type { ConsoleResult } from './types'
import { useHeldDialog, type Hold } from './useHeldDialog'
import { useMoney } from './useMoney'
import { useSeatsQuote, type QuoteSeats } from './useSeatsQuote'

type SeatsFormProps = {
    seats: number
    // Never under the workspaces running, nor under the minimum.
    floor: number
    // The count it opens on: one more, from a console that reached its maximum.
    initial?: number
    // The tiers of the price the organization subscribed on: a change of its count keeps that price. Null
    // when Stripe did not tell them: the quote alone says the price.
    tiers: WhiteLabelStripeTier[] | null
    // The Pro apps accounts it gives its workspaces and their larger machines, on the same monthly bill.
    addOnsCents?: number
    // On the free trial: paying ends it, on the count it chose or another one.
    endsTrial?: boolean
    // The workspaces left the auto top-up buys at: a lower count that leaves no more would be bought back.
    topUpThreshold?: number
    tabs?: ReactNode
    onQuote: QuoteSeats
    onChange: (seats: number) => Promise<ConsoleResult>
}

export type SeatsDialogTab = 'once' | 'automatic'

type AutomaticTab = { saved: AutoTopUp; onSave: (change: AutoTopUpChange) => Promise<ConsoleResult> }

type SeatsDialogProps = Omit<SeatsFormProps, 'tabs'> & { open: boolean; onOpenChange: (open: boolean) => void; automatic?: AutomaticTab; startsOn?: SeatsDialogTab }

export function SeatsDialog({ open, onOpenChange, automatic, startsOn = 'once', ...form }: SeatsDialogProps) {
    const dialog = useHeldDialog(onOpenChange)
    return (
        <Dialog open={open} onOpenChange={dialog.onOpenChange}>
            <DialogContent className="sm:max-w-md">
                {open && (automatic ? <SeatsTabs {...form} automatic={automatic} startsOn={startsOn} hold={dialog.hold} onClose={dialog.close} /> : <SeatsForm {...form} hold={dialog.hold} onClose={dialog.close} />)}
            </DialogContent>
        </Dialog>
    )
}

type FrameProps = { hold: Hold; onClose: () => void }

function SeatsTabs({ automatic, startsOn, hold, onClose, ...form }: SeatsFormProps & FrameProps & { automatic: AutomaticTab; startsOn: SeatsDialogTab }) {
    const t = useTranslations('organization.autoTopUp')
    const [tab, setTab] = useState(startsOn)
    const tabs = (
        <Segmented
            label={t('title')}
            value={tab}
            onChange={setTab}
            options={[
                { value: 'once', label: t('once') },
                { value: 'automatic', label: t('automatic') },
            ]}
        />
    )
    if (tab === 'once') return <SeatsForm {...form} tabs={tabs} hold={hold} onClose={onClose} />
    return <AutoTopUpForm {...automatic} seats={form.seats} activeWorkspaces={form.floor} tiers={form.tiers} addOnsCents={form.addOnsCents ?? 0} tabs={tabs} onQuote={form.onQuote} hold={hold} onClose={onClose} />
}

// How many client workspaces the organization pays for. A raise is charged today, prorated; a cut
// starts at the end of the month paid. Everyone pays the price the total reaches. On the free trial, paying
// ends it: the first invoice is charged today.
function SeatsForm({ seats, floor, initial, tiers, addOnsCents = 0, endsTrial = false, topUpThreshold, tabs, onQuote, onChange, hold, onClose }: SeatsFormProps & FrameProps) {
    const t = useTranslations('organization.seats')
    const tCommon = useTranslations('common')
    const locale = useLocale()
    const errorText = useErrorText()
    const topUpFloor = topUpThreshold === undefined ? 0 : Math.min(seats, floor + topUpThreshold + 1)
    const min = Math.max(WHITE_LABEL_MIN_WORKSPACES, floor, topUpFloor)
    const floorHint = (target: number) => (target > min ? undefined : topUpFloor === min ? t('topUpFloor', { count: min }) : floor > WHITE_LABEL_MIN_WORKSPACES ? t('floor', { count: floor }) : undefined)
    const [target, setTarget] = useState(Math.min(WHITE_LABEL_SELF_SERVE_MAX, Math.max(min, initial ?? seats)))
    const [sending, setSending] = useState(false)
    const sendingNow = useRef(false)
    const [error, setError] = useState<string | null>(null)
    const { quote, failed } = useSeatsQuote(target, endsTrial ? null : seats, onQuote)
    const money = useMoney()

    const unchanged = target === seats && !endsTrial
    const reason = unchanged ? t('unchanged') : !quote ? (failed ? t('quoteFailed') : t('quoting')) : undefined

    const submit = async (event: FormEvent) => {
        event.preventDefault()
        if (reason || sendingNow.current) return
        sendingNow.current = true
        setSending(true)
        setError(null)
        const result = await hold(() => onChange(target))
        sendingNow.current = false
        setSending(false)
        if (result.ok) onClose()
        else setError(errorText(result))
    }

    return (
        <form onSubmit={submit} className="contents">
            <DialogHeaderBar icon={LayoutGridIcon} title={t(endsTrial ? 'trial.title' : 'title')} description={t(endsTrial ? 'trial.description' : 'description')} />
            <div className="space-y-4">
                {tabs}
                <Field label={t('count')} htmlFor="seats-count" error={error ?? undefined} helperText={floorHint(target)}>
                    <CountStepper id="seats-count" value={target} min={min} max={WHITE_LABEL_SELF_SERVE_MAX} labels={{ fewer: t('fewer'), more: t('more') }} onChange={next => (setTarget(next), setError(null))} />
                </Field>
                {(tiers || !unchanged) && (
                    <dl className={cn('space-y-2 p-3 text-sm', PANEL_CARD)}>
                        {tiers ? (
                            <>
                                <AmountLine label={t('perWorkspace')} value={money(tieredWorkspaceCents(tiers, target))} />
                                <AmountLine label={t('monthly')} value={money(tieredMonthlyCents(tiers, target) + addOnsCents)} />
                            </>
                        ) : (
                            quote && <AmountLine label={t('monthly')} value={money(quote.nextMonthlyCents)} />
                        )}
                        {!unchanged && (
                            <div className={cn((tiers || quote) && 'border-t border-border pt-2')}>
                                {quote ? (
                                    <p className="text-sm text-pretty">
                                        {quote.endsTrial
                                            ? t('trial.due', { amount: money(quote.dueNowCents) })
                                            : quote.direction === 'up'
                                            ? t('up', { amount: money(quote.dueNowCents) })
                                            : t('down', { count: seats, date: quote.periodEnd ? longDate(quote.periodEnd, locale) : '', amount: money(quote.nextMonthlyCents) })}
                                    </p>
                                ) : failed ? (
                                    <p className="text-sm text-destructive">{t('quoteFailed')}</p>
                                ) : (
                                    <Skeleton className="h-4 w-3/4" />
                                )}
                            </div>
                        )}
                    </dl>
                )}
                {target >= WHITE_LABEL_SELF_SERVE_MAX && (
                    <p className="text-xs text-muted-foreground">
                        {t.rich('max', {
                            max: WHITE_LABEL_SELF_SERVE_MAX,
                            call: chunks => (
                                <a href={landingUrl('/white-label')} target="_blank" rel="noreferrer" className="text-foreground underline underline-offset-4">
                                    {chunks}
                                </a>
                            ),
                        })}
                    </p>
                )}
            </div>
            <DialogFooter>
                <Button type="button" variant="outline" disabled={sending} onClick={onClose}>
                    {tCommon('cancel')}
                </Button>
                <TooltipDisabledReason reason={reason} className="max-sm:w-full">
                    <Button type="submit" loading={sending} disabled={!!reason} className="max-sm:w-full">
                        {quote?.direction === 'up' ? t('pay', { amount: money(quote.dueNowCents) }) : t('confirm')}
                    </Button>
                </TooltipDisabledReason>
            </DialogFooter>
        </form>
    )
}
