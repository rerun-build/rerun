'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { Badge } from '@rerun/ui/primitives'
import type { VaultListing } from '@rerun/contracts'

import { disconnectAppConnectionAction } from '@/app/api/_actions/apps.actions'
import { attachVaultPaidAccountAction, detachVaultPaidAccountAction, setPaidAccountAskBeforePostingAction } from '@/app/api/_actions/vault.actions'
import type { VaultPaidAccount } from '@/lib/vault/types'
import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { RowChevron } from '@/components/addons/AddonConnection'
import { AddonIcon } from '@/components/addons/AddonIcon'
import { openAddon } from '@/components/addons/open-addon'
import { openPaidApp } from '@/components/apps/open-paid-app'
import { leavesTrialSlot } from '@/components/apps/paid-app-copy'
import { PanelList, PanelScroller } from '@/components/ui/panel-list'
import { PanelRow } from '@/components/ui/panel-row'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { useErrorText } from '@/hooks/useErrorText'
import { appInfo } from '@/lib/apps/catalog'
import { isCoworkerAppSlug } from '@/lib/apps/types'
import { LogOutIcon } from '@/lib/icons'
import { usePaidAppsStore } from '@/stores/paid-apps.store'
import { useSession } from '@/supabase/session/SessionProvider'
import { VaultApprovalGroup } from './VaultApprovalGroup'
import { VaultCoworkersGroup } from './VaultCoworkersGroup'

type Props = { account: VaultPaidAccount; listing: VaultListing; onBack: () => void; onChanged: () => Promise<void> }

// The right of the header on a paid account: its status, and Reconnect when it is signed out.
export function VaultPaidAccountActions({ account, listing }: { account: VaultPaidAccount; listing: VaultListing }) {
    const t = useTranslations('vault')
    const adminOnly = listing.isAdmin ? undefined : t('reasons.adminOnly')
    return (
        <>
            <PaidAccountStatusBadge account={account} />
            {account.status === 'needs_reconnect' && (
                <TooltipDisabledReason reason={adminOnly} className="shrink-0">
                    <Button size="xs" variant="outline" className="shrink-0" disabled={!!adminOnly} onClick={() => openPaidApp(account.slug, { reconnectId: account.connectionId })}>
                        {t('detail.reconnect')}
                    </Button>
                </TooltipDisabledReason>
            )}
        </>
    )
}

// An account of a paid app, seen from the Vault: who acts with it, a way to sign it in again and to
// disconnect it. What wakes them, its rules and its price are on its page of Settings › Add-ons.
export function VaultPaidAccountDetail({ account, listing, onBack, onChanged }: Props) {
    const t = useTranslations('vault')
    const errorText = useErrorText()
    const [busy, setBusy] = useState(false)
    const adminOnly = listing.isAdmin ? undefined : t('reasons.adminOnly')

    // A Box's switch lends it to each of its coworkers in turn, then reads the Vault once.
    const toggle = async (agentIds: string[], on: boolean) => {
        setBusy(true)
        for (const agentId of agentIds) {
            const res = on ? await attachVaultPaidAccountAction(account.slug, account.connectionId, agentId) : await detachVaultPaidAccountAction(account.slug, account.connectionId, agentId)
            if (!res.ok) {
                toast.error(errorText(res, t('errors.changeFailed')))
                break
            }
        }
        await onChanged()
        setBusy(false)
    }

    return (
        <div className="flex h-full flex-col">
            <PanelScroller className="space-y-6 p-4">
                <PanelList>
                    <PanelRow leading={<AddonIcon slug={account.slug} size="sm" />} title={t('paid.openInAddons')} onClick={() => openAddon(account.slug)} actions={<RowChevron />} />
                </PanelList>

                {/* A coworker's Slack app or Telegram bot is that coworker there: there is nobody else to put on it. */}
                {!isCoworkerAppSlug(account.slug) && (
                    <VaultCoworkersGroup
                        coworkers={listing.coworkers}
                        isOn={coworker => account.agentIds.includes(coworker.id)}
                        onToggle={(coworker, on) => void toggle([coworker.id], on)}
                        onToggleMany={(coworkers, on) => void toggle(coworkers.map(coworker => coworker.id), on)}
                        everyone={false}
                        everyoneReason={t('reasons.paidAppEveryone')}
                        hiddenCoworkers={account.hiddenAgents}
                        busy={busy}
                    />
                )}

                <VaultApprovalGroup asks={account.askBeforeWriting} save={ask => setPaidAccountAskBeforePostingAction(account.connectionId, ask)} changeReason={adminOnly} onChanged={onChanged} />

                <DisconnectAccount account={account} adminOnly={adminOnly} onBack={onBack} />
            </PanelScroller>
        </div>
    )
}

function DisconnectAccount({ account, adminOnly, onBack }: { account: VaultPaidAccount; adminOnly: string | undefined; onBack: () => void }) {
    const t = useTranslations('vault')
    const tApps = useTranslations('apps')
    const errorText = useErrorText()
    const bumpRevision = usePaidAppsStore(s => s.bumpRevision)
    const { workspace } = useSession()
    const [open, setOpen] = useState(false)
    const [pending, setPending] = useState(false)
    const { providerLabel } = appInfo(account.slug)
    const name = account.label ?? tApps('accounts.defaultName', { provider: providerLabel })

    const disconnect = async () => {
        setPending(true)
        const res = await disconnectAppConnectionAction(account.slug, account.connectionId)
        setPending(false)
        setOpen(false)
        if (!res.ok) return void toast.error(errorText(res))
        toast.success(t('paid.disconnected', { name }))
        onBack()
        // Reloads the Vault (useVault) and the Add-ons of the menu at once.
        bumpRevision()
    }

    return (
        <div className="flex justify-end">
            <TooltipDisabledReason reason={adminOnly}>
                <Button size="xs" variant="ghost" className="text-destructive" disabled={!!adminOnly} onClick={() => setOpen(true)}>
                    <LogOutIcon className="size-3.5" />
                    {tApps('accounts.disconnect')}
                </Button>
            </TooltipDisabledReason>
            <ConfirmDialog
                open={open}
                onOpenChange={next => !pending && setOpen(next)}
                title={tApps('accounts.disconnectTitle', { name })}
                description={leavesTrialSlot(account.slug, workspace) ? tApps('accounts.disconnectDescriptionTrial', { provider: providerLabel }) : t('paid.disconnectDescription', { provider: providerLabel })}
                confirmLabel={tApps('accounts.disconnect')}
                confirmVariant="destructive"
                pending={pending}
                onConfirm={event => {
                    event.preventDefault()
                    void disconnect()
                }}
            />
        </div>
    )
}

export function PaidAccountStatusBadge({ account }: { account: Pick<VaultPaidAccount, 'status'> }) {
    const t = useTranslations('vault')
    if (account.status === 'connected') {
        return (
            <Badge size="xs" tone="green" glow={false}>
                {t('status.connected')}
            </Badge>
        )
    }
    if (account.status === 'needs_reconnect') {
        return (
            <Badge size="xs" tone="orange" glow={false}>
                {t('status.needsAuth')}
            </Badge>
        )
    }
    if (account.status === 'paused' || account.status === 'connecting') {
        return (
            <Badge size="xs" tone="neutral" glow={false}>
                {t(account.status === 'paused' ? 'paid.paused' : 'paid.connecting')}
            </Badge>
        )
    }
    return null
}
