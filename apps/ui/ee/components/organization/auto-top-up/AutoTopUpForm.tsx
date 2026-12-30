'use client'

import type { WhiteLabelStripeTier } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { Button } from '@/components/ui/button'
import { DialogFooter } from '@/components/ui/dialog'
import { PANEL_CARD } from '@/components/ui/panel-row'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { LayoutGridIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import type { Hold } from '../useHeldDialog'
import { BuysNow, RuleCost, RuleNotice, RuleRows, useSaveLabel, useSaveReason } from './parts'
import { useAutoTopUpDraft, type AutoTopUpDraftInput } from './useAutoTopUpDraft'

type AutoTopUpFormProps = AutoTopUpDraftInput & { tiers: WhiteLabelStripeTier[] | null; addOnsCents: number; tabs: ReactNode; hold: Hold; onClose: () => void }

// The second tab of the dialog that already buys workspaces.
export function AutoTopUpForm({ tiers, addOnsCents, tabs, hold, onClose, ...input }: AutoTopUpFormProps) {
    const t = useTranslations('organization.autoTopUp')
    const tSeats = useTranslations('organization.seats')
    const tCommon = useTranslations('common')
    const draft = useAutoTopUpDraft(input)
    const label = useSaveLabel(draft)
    const reason = useSaveReason(draft) ?? (input.saved.enabled && !draft.pending ? tSeats('unchanged') : undefined)
    const close = async (send: () => Promise<boolean>) => {
        if (await hold(send)) onClose()
    }
    return (
        <>
            <DialogHeaderBar icon={LayoutGridIcon} title={tSeats('title')} description={t('description')} />
            <div className="space-y-4">
                {tabs}
                <RuleNotice draft={draft} />
                <RuleRows draft={draft} />
                <RuleCost draft={draft} tiers={tiers} addOnsCents={addOnsCents} className={cn('p-3', PANEL_CARD)} />
                <BuysNow draft={draft} />
                {draft.error && <p className="text-sm text-destructive">{draft.error}</p>}
            </div>
            <DialogFooter>
                <Button type="button" variant="outline" disabled={draft.saving} onClick={input.saved.enabled ? () => close(draft.turnOff) : onClose}>
                    {input.saved.enabled ? t('turnOff') : tCommon('cancel')}
                </Button>
                <TooltipDisabledReason reason={reason} className="max-sm:w-full">
                    <Button type="button" loading={draft.saving} disabled={!!reason} className="max-sm:w-full" onClick={() => close(draft.save)}>
                        {label}
                    </Button>
                </TooltipDisabledReason>
            </DialogFooter>
        </>
    )
}
