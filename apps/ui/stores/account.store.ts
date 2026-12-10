import { create } from 'zustand'
import type { SettingsLanding } from '@/stores/settings.store'
import { useSettingsStore } from '@/stores/settings.store'
import type { SettingsPage } from '@/lib/settings/panels'

// The tabs the account dialog used to have, still the names its callers (deep links, the foreman,
// the getting-started steps) open it by. Each lands on a page of the Settings dialog.
type AccountTab = 'profile' | 'sign-in' | 'security' | 'language' | 'display' | 'desktop' | 'delete'

// The sign-in methods can open straight on their phone editor, for the getting-started step that asks for it.
type AccountSignInStart = NonNullable<SettingsLanding['signInStart']>

const ACCOUNT_TAB_PAGE: Record<AccountTab, { page: SettingsPage; section?: SettingsLanding['section'] }> = {
    profile: { page: 'profile' },
    'sign-in': { page: 'profile', section: 'sign-in' },
    delete: { page: 'profile', section: 'danger' },
    security: { page: 'security' },
    language: { page: 'preferences' },
    display: { page: 'preferences' },
    desktop: { page: 'preferences' },
}

type AccountState = {
    openAccount: (tab?: AccountTab, signInStart?: AccountSignInStart) => void
}

export const useAccountStore = create<AccountState>(() => ({
    openAccount: (tab, signInStart) => {
        const { page, section } = ACCOUNT_TAB_PAGE[tab ?? 'profile']
        useSettingsStore.getState().openSettings(page, { section, signInStart })
    },
}))
