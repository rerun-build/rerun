import { openAddon } from '@/components/addons/open-addon'
import type { AppSlug } from '@/lib/apps/types'
import { usePaidAppsStore, type OpenPaidAppOptions } from '@/stores/paid-apps.store'

/** Where an app is set up: its own window, or its page of Settings › Add-ons for Microsoft Teams, which has none. */
export function openPaidApp(slug: AppSlug, options?: OpenPaidAppOptions) {
    if (slug === 'teams') return openAddon('teams')
    usePaidAppsStore.getState().openApp(slug, options)
}
