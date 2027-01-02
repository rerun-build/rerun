'use client'

import { useTranslations } from 'next-intl'
import { createContext, useContext, useState, type ReactNode } from 'react'
import { toast } from 'sonner'

import { disconnectAppConnectionAction } from '@/app/api/_actions/apps.actions'
import { openPaidApp } from '@/components/apps/open-paid-app'
import { leavesTrialSlot } from '@/components/apps/paid-app-copy'
import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { openCreditSoldApp } from '@/components/vault/useCreditSoldApps'
import { useErrorText } from '@/hooks/useErrorText'
import { appInfo } from '@/lib/apps/catalog'
import { isAppSlug, isCoworkerAppSlug, type AppSlug, type CoworkerAppSlug } from '@/lib/apps/types'
import { usePaidAppsStore } from '@/stores/paid-apps.store'
import { useSettingsStore } from '@/stores/settings.store'
import { useWorkspaceSettingsStore } from '@/stores/workspace-settings.store'
import { useSession } from '@/supabase/session/SessionProvider'

import type { AddonAccount, AddonView } from './addon'

export type NumberScreen = 'answers' | 'chats'

// What a block opens beside the page: the windows that already sign an account in, and the steps of the
// surface it sits in. A step the surface has no room for is left out, and its row leads nowhere.
type AddonSteps = {
    openNumber?: (accountId: string, screen: NumberScreen) => void
    openDomain?: () => void
    openCoworker?: (coworkerId: string) => void
}
type AddonActions = AddonSteps & {
    connect: (addon: AddonView) => void
    reconnect: (addon: AddonView, account: AddonAccount) => void
    disconnect: (addon: AddonView, account: AddonAccount) => void
}

const AddonActionsContext = createContext<AddonActions | null>(null)

export function useAddonActions(): AddonActions {
    const actions = useContext(AddonActionsContext)
    if (!actions) throw new Error('useAddonActions is read outside of AddonActionsProvider')
    return actions
}

// An X account lives in the Vault: that is where it is signed in and removed.
function openInVault(entryId: string) {
    useSettingsStore.getState().setOpen(false)
    useWorkspaceSettingsStore.getState().openVault(entryId)
}

type Leaving = { slug: AppSlug; connectionId: string; name: string }

export function AddonActionsProvider({ children, ...steps }: AddonSteps & { children: ReactNode }) {
    const [leaving, setLeaving] = useState<Leaving | null>(null)

    const actions: AddonActions = {
        ...steps,
        connect: addon => (isAppSlug(addon.slug) ? openPaidApp(addon.slug, { intro: true }) : openCreditSoldApp(addon.slug)),
        reconnect: (addon, account) => (isAppSlug(addon.slug) ? openPaidApp(addon.slug, { reconnectId: account.id }) : openInVault(account.id)),
        disconnect: (addon, account) => (isAppSlug(addon.slug) ? setLeaving({ slug: addon.slug, connectionId: account.id, name: account.name ?? appInfo(addon.slug).name }) : openInVault(account.id)),
    }

    return (
        <AddonActionsContext value={actions}>
            {children}
            {leaving && <DisconnectDialog leaving={leaving} onClose={() => setLeaving(null)} />}
        </AddonActionsContext>
    )
}

const DISCONNECT_DESCRIPTION = {
    slack: 'disconnectDescriptionSlack',
    teams: 'disconnectDescriptionTeams',
    telegram: 'disconnectDescriptionTelegram',
} as const satisfies Record<CoworkerAppSlug, string>

function DisconnectDialog({ leaving, onClose }: { leaving: Leaving; onClose: () => void }) {
    const t = useTranslations('apps.accounts')
    const tVault = useTranslations('vault.paid')
    const errorText = useErrorText()
    const bumpRevision = usePaidAppsStore(s => s.bumpRevision)
    const { workspace } = useSession()
    const [pending, setPending] = useState(false)
    const { slug, connectionId, name } = leaving
    const provider = appInfo(slug).providerLabel

    const disconnect = async () => {
        setPending(true)
        const result = await disconnectAppConnectionAction(slug, connectionId)
        setPending(false)
        onClose()
        if (!result.ok) return void toast.error(errorText(result))
        bumpRevision()
    }

    return (
        <ConfirmDialog
            open
            onOpenChange={next => !next && !pending && onClose()}
            title={t('disconnectTitle', { name })}
            description={isCoworkerAppSlug(slug) ? t(DISCONNECT_DESCRIPTION[slug]) : leavesTrialSlot(slug, workspace) ? t('disconnectDescriptionTrial', { provider }) : tVault('disconnectDescription', { provider })}
            confirmLabel={t('disconnect')}
            confirmVariant="destructive"
            pending={pending}
            onConfirm={event => {
                event.preventDefault()
                void disconnect()
            }}
        />
    )
}
