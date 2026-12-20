import { isSettingsPage, type SettingsPage, type SettingsScope } from '@/lib/settings/panels'

// `?settings=roles` opens a page of Settings, `?settings=account` the list of the person's side: the
// page open is in the address, so it can be linked, survives a reload, and Back leaves it.
export const SETTINGS_PARAM = 'settings'

export type SettingsLink = { page: SettingsPage } | { scope: SettingsScope }

export function readSettingsLink(value: string | null): SettingsLink | null {
    if (isSettingsPage(value)) return { page: value }
    if (value === 'workspace' || value === 'account') return { scope: value }
    return null
}

export const settingsLinkValue = (page: SettingsPage | null, scope: SettingsScope) => page ?? scope

// The address with the param set to `value`, or without it.
export function withSettingsParam(href: string, value: string | null): string {
    const url = new URL(href)
    if (value === null) url.searchParams.delete(SETTINGS_PARAM)
    else url.searchParams.set(SETTINGS_PARAM, value)
    return `${url.pathname}${url.search}${url.hash}`
}
