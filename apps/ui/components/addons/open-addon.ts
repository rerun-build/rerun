import { useSettingsStore } from '@/stores/settings.store'
import { useWorkspaceSettingsStore } from '@/stores/workspace-settings.store'

import type { AddonSlug } from './addon'

/** The add-on's page of Settings, in place of the workspace panel it is opened from. */
export function openAddon(slug: AddonSlug) {
    useWorkspaceSettingsStore.getState().setPanel(null)
    useSettingsStore.getState().openSettings('addons', { addon: slug })
}
