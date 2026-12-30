'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { PanelList, PanelSection } from '@/components/ui/panel-list'
import { PanelToggle } from '@/components/ui/panel-row'
import { useErrorText, type Refusal } from '@/hooks/useErrorText'
import { CircleCheckIcon } from '@/lib/icons'

type Props = {
    // Undefined on an entry that has no such setting.
    asks: boolean | undefined
    save: (ask: boolean) => Promise<{ ok: true } | ({ ok: false } & Refusal)>
    changeReason?: string
    onChanged: () => Promise<void>
}

// Whether a coworker asks before what it posts or sends through an entry or a paid account.
export function VaultApprovalGroup({ asks, save, changeReason, onChanged }: Props) {
    const t = useTranslations('vault')
    const errorText = useErrorText()
    const [busy, setBusy] = useState(false)
    if (asks === undefined) return null

    const toggle = async (ask: boolean) => {
        setBusy(true)
        const res = await save(ask)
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
                    checked={asks}
                    onCheckedChange={on => void toggle(on)}
                    disabled={busy}
                    disabledReason={changeReason}
                    data-testid="vault-ask-before-posting"
                />
            </PanelList>
        </PanelSection>
    )
}
