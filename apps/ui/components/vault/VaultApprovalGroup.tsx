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
import type { VaultUsagePrice } from '@/lib/vault/types'
import { UsagePriceLabel } from './UsagePriceLabel'

// Whether a coworker asks before what it posts or sends through the app, for an app whose catalog entry
// asks to begin with (X). Its price, when the app is paid per call, heads the group.
export function VaultApprovalGroup({ entry, usagePrice, changeReason, onChanged }: { entry: VaultEntryView; usagePrice?: VaultUsagePrice; changeReason?: string; onChanged: () => Promise<void> }) {
    const t = useTranslations('vault')
    const errorText = useErrorText()
    const asking = entry.mcpServers.find(server => server.askBeforeWriting !== undefined)
    const [busy, setBusy] = useState(false)
    if (!asking) return null

    const toggle = async (ask: boolean) => {
        setBusy(true)
        const res = await setVaultEntryAskBeforeWritingAction(entry.id, ask)
        if (!res.ok) toast.error(errorText(res, t('errors.changeFailed')))
        await onChanged()
        setBusy(false)
    }

    return (
        <PanelSection label={t('approval.title')} description={usagePrice && <UsagePriceLabel price={usagePrice} />}>
            <PanelList>
                <PanelToggle
                    icon={CircleCheckIcon}
                    title={t('approval.askBeforePosting')}
                    checked={asking.askBeforeWriting === true}
                    onCheckedChange={on => void toggle(on)}
                    disabled={busy}
                    disabledReason={changeReason}
                    data-testid="vault-ask-before-posting"
                />
            </PanelList>
        </PanelSection>
    )
}
