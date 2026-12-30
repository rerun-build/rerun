import { ADDON_SLUGS, type AddonSlug } from '@rerun/contracts'

import { isSettingsPage, type SettingsPage, type SettingsScope } from '@/lib/settings/panels'

// `?settings=roles` opens a page of Settings, `?settings=account` the list of the person's side: the
// page open is in the address, so it can be linked, survives a reload, and Back leaves it.
export const SETTINGS_PARAM = 'settings'
// `?settings=addons&addon=slack`: the add-on open on the page.
const ADDON_PARAM = 'addon'

export type SettingsLink = { page: SettingsPage; addon?: AddonSlug } | { scope: SettingsScope }

const isAddonSlug = (value: string | null): value is AddonSlug => (ADDON_SLUGS as readonly string[]).includes(value ?? '')

export function readSettingsLink(params: Pick<URLSearchParams, 'get'>): SettingsLink | null {
    const value = params.get(SETTINGS_PARAM)
    // The page of the email domain, before it became one of the add-ons.
    if (value === 'email') return { page: 'addons', addon: 'email' }
    const addon = params.get(ADDON_PARAM)
    if (value === 'addons' && isAddonSlug(addon)) return { page: value, addon }
    if (isSettingsPage(value)) return { page: value }
    if (value === 'workspace' || value === 'account') return { scope: value }
    return null
}

export const settingsLinkValue = (page: SettingsPage | null, scope: SettingsScope) => page ?? scope

// The address with the page set to `value` and the add-on open on it, or without them.
export function withSettingsParam(href: string, value: string | null, addon: AddonSlug | null = null): string {
    const url = new URL(href)
    if (value !== null && addon) url.searchParams.set(ADDON_PARAM, addon)
    else url.searchParams.delete(ADDON_PARAM)
    if (value === null) url.searchParams.delete(SETTINGS_PARAM)
    else url.searchParams.set(SETTINGS_PARAM, value)
    return `${url.pathname}${url.search}${url.hash}`
}
