'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import type { VaultEntryView } from '@rerun/contracts'
import { setVaultEntryAskBeforeWritingAction } from '@/app/api/_actions/vault.actions'
import { PanelList, PanelSection } from '@/components/ui/panel-list'
import { PanelToggle } from '@/components/ui/panel-row'
import { useErrorText } from '@/hooks/useErrorText'
import { CircleCheckIcon } from '@/lib/icons'
import { askBeforeWritingOf } from '@/lib/vault/ask-before-writing'

// Whether a coworker asks before what it posts or sends through the entry, for every entry with an MCP server.
export function VaultApprovalGroup({ entry, changeReason, onChanged }: { entry: VaultEntryView; changeReason?: string; onChanged: () => Promise<void> }) {
    const t = useTranslations('vault')
    const errorText = useErrorText()
    const { askBeforeWriting } = askBeforeWritingOf(entry)
    const [busy, setBusy] = useState(false)
    if (askBeforeWriting === undefined) return null

    const toggle = async (ask: boolean) => {
        setBusy(true)
        const res = await setVaultEntryAskBeforeWritingAction(entry.id, ask)
        if (!res.ok) toast.error(errorText(res, t('errors.changeFailed')))
        await onChanged()
        setBusy(false)
    }

    return (
        <PanelSection label={t('approval.title')}>
            <PanelList>
                <PanelToggle
                    icon={CircleCheckIcon}
                    title={t('approval.askBeforePosting')}
                    description={t('approval.askBeforePostingHint')}
                    checked={askBeforeWriting}
                    onCheckedChange={on => void toggle(on)}
                    disabled={busy}
                    disabledReason={changeReason}
                    data-testid="vault-ask-before-posting"
                />
            </PanelList>
        </PanelSection>
    )
}
