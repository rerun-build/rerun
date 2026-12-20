import { create } from 'zustand'
import { vaultPaidAccountsAction } from '@/app/api/_actions/vault.actions'
import type { AppSlug } from '@/lib/apps/types'
import type { VaultPaidAccount } from '@/lib/vault/types'

// `reconnectId` lands straight on the sign-in of this account rather than on the list. `intro` lands
// on the app's presentation even when accounts are already connected, as the workspace menu's
// Add-ons does: an app is bought per account, so it is always offered again.
type OpenPaidAppOptions = { reconnectId?: string; intro?: boolean }

// A paid app's dialog is opened from the workspace menu, from a coworker's Services, from billing
// and from a notification: a store rather than a prop, like the workspace settings panels. One app
// dialog is open at a time.
type PaidAppsState = {
    openSlug: AppSlug | null
    reconnectId: string | null
    intro: boolean
    // Bumped whenever an account is connected or removed, for the views that list accounts.
    revision: number
    // The accounts of each app, for the workspace menu's Add-ons.
    connected: Partial<Record<AppSlug, AppAccounts>>
    refreshConnected: () => Promise<void>
    openApp: (slug: AppSlug, options?: OpenPaidAppOptions) => void
    // Once the person moves on from the presentation, the dialog comes back to its list of accounts.
    leaveIntro: () => void
    closeApp: () => void
    bumpRevision: () => void
}

// `running` counts the accounts holding a slot, paused ones included (they come back on their own or with
// their slot). `signedOut` is the first account the provider signed out, to reconnect.
export type AppAccounts = { running: number; signedOut: { count: number; firstId: string } | null }

export function countAccounts(accounts: readonly Pick<VaultPaidAccount, 'slug' | 'status' | 'connectionId'>[]): Partial<Record<AppSlug, AppAccounts>> {
    const counts: Partial<Record<AppSlug, AppAccounts>> = {}
    for (const account of accounts) {
        const app = (counts[account.slug] ??= { running: 0, signedOut: null })
        if (account.status === 'connected' || account.status === 'paused') app.running += 1
        else if (account.status === 'needs_reconnect') app.signedOut = { count: (app.signedOut?.count ?? 0) + 1, firstId: app.signedOut?.firstId ?? account.connectionId }
    }
    return counts
}

export const usePaidAppsStore = create<PaidAppsState>(set => ({
    openSlug: null,
    reconnectId: null,
    intro: false,
    revision: 0,
    connected: {},
    refreshConnected: async () => {
        const accounts = await vaultPaidAccountsAction()
        if (!accounts.ok) return
        set({ connected: countAccounts(accounts.result) })
    },
    openApp: (slug, options) => set({ openSlug: slug, reconnectId: options?.reconnectId ?? null, intro: options?.intro ?? false }),
    leaveIntro: () => set({ intro: false }),
    closeApp: () => set({ openSlug: null, reconnectId: null, intro: false }),
    bumpRevision: () => set(state => ({ revision: state.revision + 1 })),
}))
