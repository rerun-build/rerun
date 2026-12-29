'use client'

import type { VaultAccount } from '@rerun/contracts'
import { PanelList, PanelRadioGroup, PanelRow } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Loader2Icon } from '@/lib/icons'
import { serviceIconProps } from '@/lib/services/icons'

type VaultAccountChoiceProps = {
    accounts: VaultAccount[]
    icon: string | null
    category: string
    attaching: string | null
    disabled: boolean
    // Why the user cannot lend an account: written under the block, a phone has no hover.
    blockedReason?: string
    error: string | null
    onAttach: (account: VaultAccount) => void
    // Once the app is connected, the card's own Next is the one filled button: lending another account steps back.
    secondary?: boolean
}

// The Vault's accounts of the app as one choice, the first one picked, and a single button that lends it.
export function VaultAccountChoice({ accounts, icon, category, attaching, disabled, blockedReason, error, onAttach, secondary }: VaultAccountChoiceProps) {
    const t = useTranslations('services.suggestion')
    const [pickedId, setPickedId] = useState(accounts[0]?.id)
    if (accounts.length === 0) return null
    // A lent account leaves the list: the pick falls back to the first one left.
    const picked = accounts.find(account => account.id === pickedId) ?? accounts[0]
    const off = disabled || attaching !== null || !!blockedReason
    const leading = <Icon {...serviceIconProps(icon, category)} size="xs" />
    // A long label reads whole in the list; only the button cuts it.
    const label = (account: VaultAccount) => <span className="wrap-anywhere whitespace-normal">{account.label}</span>

    return (
        <div className="space-y-1.5">
            <p className="text-xs text-muted-foreground">{t('fromVault')}</p>
            {accounts.length > 1 ? (
                <PanelRadioGroup label={t('fromVault')}>
                    {accounts.map(account => (
                        <PanelRow key={account.id} leading={leading} title={label(account)} checked={account.id === picked.id} disabled={off} onClick={() => setPickedId(account.id)} />
                    ))}
                </PanelRadioGroup>
            ) : (
                <PanelList>
                    <PanelRow leading={leading} title={label(picked)} />
                </PanelList>
            )}
            <div className="flex justify-end pt-0.5">
                <Button size="sm" variant={secondary ? 'outline' : 'default'} className="max-w-full" disabled={off} onClick={() => onAttach(picked)}>
                    {attaching === picked.id && <Loader2Icon className="animate-spin" />}
                    <span className="truncate">{t('useAccount', { label: picked.label })}</span>
                </Button>
            </div>
            {blockedReason && <p className="text-xs text-muted-foreground">{blockedReason}</p>}
            {error && <p className="text-xs text-destructive">{error}</p>}
        </div>
    )
}
