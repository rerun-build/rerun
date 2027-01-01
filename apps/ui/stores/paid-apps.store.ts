import { create } from 'zustand'
import type { AppSlug } from '@/lib/apps/types'

// `reconnectId` lands straight on the sign-in of this account rather than on the list. `intro` lands
// on the app's presentation even when accounts are already connected, as the Add-ons
// page does: an app is bought per account, so it is always offered again.
export type OpenPaidAppOptions = { reconnectId?: string; intro?: boolean }

// A paid app's dialog is opened from Settings › Add-ons, from a coworker's Services, from billing
// and from a notification: a store rather than a prop, like the workspace settings panels. One app
// dialog is open at a time.
// Microsoft Teams is set up in the page of Settings itself (`openPaidApp`).
type WindowedApp = Exclude<AppSlug, 'teams'>

type PaidAppsState = {
    openSlug: WindowedApp | null
    reconnectId: string | null
    intro: boolean
    // Bumped whenever an account is connected or removed, for the views that list accounts, the Vault included.
    revision: number
    openApp: (slug: WindowedApp, options?: OpenPaidAppOptions) => void
    // Once the person moves on from the presentation, the dialog comes back to its list of accounts.
    leaveIntro: () => void
    closeApp: () => void
    bumpRevision: () => void
}

export const usePaidAppsStore = create<PaidAppsState>(set => ({
    openSlug: null,
    reconnectId: null,
    intro: false,
    revision: 0,
    openApp: (slug, options) => set({ openSlug: slug, reconnectId: options?.reconnectId ?? null, intro: options?.intro ?? false }),
    leaveIntro: () => set({ intro: false }),
    closeApp: () => set({ openSlug: null, reconnectId: null, intro: false }),
    bumpRevision: () => set(state => ({ revision: state.revision + 1 })),
}))
