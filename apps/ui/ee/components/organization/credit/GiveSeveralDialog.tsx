'use client'

import { formatCredits, MICROS_PER_CREDIT } from '@rerun/contracts'
import { formatNumber } from '@rerun/i18n/format'
import { ScrollFade } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'
import { useRef, useState, type FormEvent } from 'react'
import { toast } from 'sonner'

import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { PanelDialogContent } from '@/components/dialogs/PanelDialogContent'
import { Button } from '@/components/ui/button'
import { Dialog, DialogFooter } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useErrorText } from '@/hooks/useErrorText'
import { CoinsIcon } from '@/lib/icons'
import { randomUuid } from '@/lib/random-uuid'
import { cn } from '@/lib/utils'

import { readCredits, wholeCredits } from '../input'
import { SquareLogo } from '../SquareLogo'
import { isOpenable, type ConsoleRefusal, type ConsoleWorkspace, type CreditTransfer } from '../types'
import { useHeldDialog, type Hold } from '../useHeldDialog'
import { useCreditLine } from './useCreditLine'

const FORM_ID = 'give-credits'
const COLUMNS = { has: 'w-16 text-end max-sm:hidden', give: 'w-24 shrink-0', then: 'w-16 text-end max-sm:hidden' }

// `requestId` is the same for every send of one amount: sent again after an answer that got lost, the
// credits move once.
type Draft = { credits: number; requestId: string }

// The ones that did not go through, by workspace.
export type GiveCredits = (transfers: CreditTransfer[]) => Promise<ReadonlyMap<number, ConsoleRefusal>>

type GiveSeveralProps = { reserveMicros: number; workspaces: ConsoleWorkspace[]; onGive: GiveCredits }

export function GiveSeveralDialog({ open, onOpenChange, ...form }: GiveSeveralProps & { open: boolean; onOpenChange: (open: boolean) => void }) {
    const dialog = useHeldDialog(onOpenChange)
    return (
        <Dialog open={open} onOpenChange={dialog.onOpenChange}>
            <PanelDialogContent className="sm:max-w-2xl">{open && <GiveSeveralForm {...form} hold={dialog.hold} onClose={dialog.close} />}</PanelDialogContent>
        </Dialog>
    )
}

function GiveSeveralForm({ reserveMicros, workspaces, onGive, hold, onClose }: GiveSeveralProps & { hold: Hold; onClose: () => void }) {
    const t = useTranslations('organization.credit')
    const locale = useLocale()
    const [drafts, setDrafts] = useState<ReadonlyMap<number, Draft>>(new Map())
    const [refusals, setRefusals] = useState<ReadonlyMap<number, ConsoleRefusal>>(new Map())
    const [sending, setSending] = useState(false)
    // A double click submits twice before `sending` re-renders.
    const sendingNow = useRef(false)

    const given = workspaces.flatMap(({ id }) => {
        const draft = drafts.get(id)
        return draft && draft.credits > 0 ? [{ workspaceId: id, ...draft }] : []
    })
    const moved = given.reduce((sum, { credits }) => sum + credits, 0)
    const reserve = wholeCredits(reserveMicros)
    const tooMuch = moved > reserve

    const type = (id: number, credits: number | null) => {
        setDrafts(current => {
            const next = new Map(current)
            if (credits === null) next.delete(id)
            else next.set(id, { credits, requestId: randomUuid() })
            return next
        })
        setRefusals(current => new Map([...current].filter(([workspaceId]) => workspaceId !== id)))
    }

    const clear = () => {
        setDrafts(new Map())
        setRefusals(new Map())
    }

    const give = async (event: FormEvent) => {
        event.preventDefault()
        if (moved === 0 || tooMuch || sendingNow.current) return
        sendingNow.current = true
        setSending(true)
        const refused = await hold(() => onGive(given))
        sendingNow.current = false
        setSending(false)
        if (refused.size === 0) return onClose()
        setRefusals(refused)
        setDrafts(current => new Map([...current].filter(([id]) => refused.has(id))))
        toast.error(t('notGiven', { count: refused.size }))
    }

    return (
        <>
            <DialogHeaderBar icon={CoinsIcon} title={t('several.title')} description={t('several.description')} />
            <form id={FORM_ID} onSubmit={give} className="flex min-h-0 flex-1 flex-col">
                <div aria-hidden className="flex items-center gap-4 border-b border-border px-4 py-2 text-xs text-muted-foreground">
                    <span className="flex-1">{t('columns.workspace')}</span>
                    <span className={COLUMNS.has}>{t('columns.has')}</span>
                    <span className={cn(COLUMNS.give, 'text-end')}>{t('columns.give')}</span>
                    <span className={COLUMNS.then}>{t('columns.then')}</span>
                </div>
                <ScrollFade className="min-h-0 flex-1" contentClassName="px-4 pb-4">
                    {workspaces.map(workspace => (
                        <GiveRow key={workspace.id} workspace={workspace} credits={drafts.get(workspace.id)?.credits ?? null} refusal={refusals.get(workspace.id)} disabled={sending} onType={credits => type(workspace.id, credits)} />
                    ))}
                </ScrollFade>
            </form>
            <DialogFooter className="mx-0 mb-0 shrink-0 items-center">
                <p role="status" className={cn('text-sm tabular-nums max-sm:order-last sm:me-auto', tooMuch ? 'text-destructive' : 'text-muted-foreground')}>
                    {tooMuch ? t('tooMuch') : t('leftInReserve', { amount: formatNumber(reserve - moved, locale) })}
                </p>
                {drafts.size > 0 && (
                    <Button type="button" variant="ghost" disabled={sending} onClick={clear} className="max-sm:w-full">
                        {t('clear')}
                    </Button>
                )}
                <Button type="submit" form={FORM_ID} loading={sending} disabled={moved === 0 || tooMuch} className="max-sm:w-full">
                    {t('giveAll', { count: moved })}
                </Button>
            </DialogFooter>
        </>
    )
}

type GiveRowProps = { workspace: ConsoleWorkspace; credits: number | null; refusal?: ConsoleRefusal; disabled: boolean; onType: (credits: number | null) => void }

function GiveRow({ workspace, credits, refusal, disabled, onType }: GiveRowProps) {
    const t = useTranslations('organization')
    const locale = useLocale()
    const errorText = useErrorText()
    const line = useCreditLine()(workspace)
    const { name, iconUrl, creditMicros, status } = workspace
    return (
        <div className="flex items-center gap-4 border-b border-border py-2.5 last:border-b-0">
            <span className="flex min-w-0 flex-1 items-center gap-3">
                <SquareLogo name={name} iconUrl={iconUrl} className="size-8" />
                <span className="min-w-0">
                    <span className="block truncate text-sm">{name}</span>
                    {refusal ? <span className="block text-xs text-destructive">{errorText(refusal)}</span> : <span className="block truncate text-xs text-muted-foreground tabular-nums">{line}</span>}
                </span>
            </span>
            <span className={cn('text-sm text-muted-foreground tabular-nums', COLUMNS.has)}>{formatCredits(creditMicros, locale)}</span>
            {isOpenable(status) ? (
                <Input
                    aria-label={t('credit.give', { name })}
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder={formatNumber(0, locale)}
                    disabled={disabled}
                    value={credits === null ? '' : formatNumber(credits, locale)}
                    onChange={event => onType(readCredits(event.target.value))}
                    className={cn('text-end tabular-nums', COLUMNS.give)}
                />
            ) : (
                <span className={cn('text-end text-xs text-muted-foreground', COLUMNS.give)}>{t(`status.${status}`)}</span>
            )}
            <span className={cn('text-sm tabular-nums', COLUMNS.then, credits ? 'font-medium' : 'text-muted-foreground')}>{formatCredits(creditMicros + (credits ?? 0) * MICROS_PER_CREDIT, locale)}</span>
        </div>
    )
}
