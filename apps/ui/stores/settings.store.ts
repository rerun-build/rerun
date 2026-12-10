import { create } from 'zustand'
import type { SettingsPage } from '@/lib/settings/panels'

// Where a page of the Settings dialog lands: a section further down the page (the ways to sign in,
// closing the account), the phone editor of the sign-in methods, a tab of the developers' page.
export type SettingsLanding = { section?: 'sign-in' | 'danger'; signInStart?: 'list' | 'phone'; tab?: 'api_keys' | 'webhooks' }

type SettingsState = {
    open: boolean
    // null: the first page the person may open, or the list of every page on a phone.
    page: SettingsPage | null
    landing: SettingsLanding
    // Counts the requests to open: one aimed at the page already shown starts that page over, so it
    // reads what it lands on again.
    request: number
    openSettings: (page?: SettingsPage | null, landing?: SettingsLanding) => void
    setPage: (page: SettingsPage | null) => void
    setOpen: (open: boolean) => void
}

export const useSettingsStore = create<SettingsState>(set => ({
    open: false,
    page: null,
    landing: {},
    request: 0,
    openSettings: (page, landing) => set(state => ({ open: true, page: page ?? null, landing: landing ?? {}, request: state.request + 1 })),
    setPage: page => set({ page, landing: {} }),
    setOpen: open => set(open ? { open } : { open: false, landing: {} }),
}))
