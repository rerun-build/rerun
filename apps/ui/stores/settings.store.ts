import type { AddonSlug } from '@rerun/contracts'
import { create } from 'zustand'
import { settingsScopeOf, type SettingsPage, type SettingsScope } from '@/lib/settings/panels'

// Where a page of Settings lands: a section further down the page (the ways to sign in, closing the
// account), the phone editor of the sign-in methods, one of the add-ons.
export type SettingsLanding = { section?: 'sign-in' | 'danger'; signInStart?: 'list' | 'phone'; addon?: AddonSlug | null }

type SettingsState = {
    open: boolean
    // The workspace's settings or the person's: two places, each with its own navigation. Read from the
    // page asked for, so no caller names it.
    scope: SettingsScope
    // null: the first page the person may open, or the list of the scope's pages on a phone.
    page: SettingsPage | null
    landing: SettingsLanding
    // Counts the requests to open: one aimed at the page already shown starts that page over, so it
    // reads what it lands on again.
    request: number
    // `scope` only counts without a page: the list of that side on a phone.
    openSettings: (page?: SettingsPage | null, landing?: SettingsLanding, scope?: SettingsScope) => void
    setPage: (page: SettingsPage | null) => void
    // The add-on open on the Add-ons page, kept here for the address to name it.
    setAddon: (addon: AddonSlug | null) => void
    setOpen: (open: boolean) => void
}

export const useSettingsStore = create<SettingsState>(set => ({
    open: false,
    scope: 'workspace',
    page: null,
    landing: {},
    request: 0,
    openSettings: (page, landing, scope) =>
        set(state => ({ open: true, scope: page ? settingsScopeOf(page) : (scope ?? 'workspace'), page: page ?? null, landing: landing ?? {}, request: state.request + 1 })),
    setPage: page => set(state => ({ page, scope: page ? settingsScopeOf(page) : state.scope, landing: {} })),
    setAddon: addon => set({ landing: { addon } }),
    setOpen: open => set(open ? { open } : { open: false, landing: {} }),
}))
