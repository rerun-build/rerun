'use client'

import { AppsMenuSection } from '@rerun/cloud/apps.client'
import type { AppSlug } from '@rerun/cloud/apps'
import { useCreditSoldApps } from '@/components/vault/useCreditSoldApps'
import { useWorkspaceSettingsStore } from '@/stores/workspace-settings.store'

// Every paid app offered to the workspace, account or not: its dialog opens on the app's presentation,
// since an app is bought per account and another one can always be added, or on the sign-in of an
// account the provider signed out. The apps sold per call on the
// credit (X) sit beside them and open in the Vault, which needs a plan.
export function WorkspaceMenuApps({ apps, needsPlan, onOpen }: { apps: AppSlug[]; needsPlan: boolean; onOpen: (slug: AppSlug, reconnectId?: string) => void }) {
    const creditSold = useCreditSoldApps()
    const openVaultApp = useWorkspaceSettingsStore(state => state.openVaultApp)
    const sold = needsPlan ? [] : creditSold
    return apps.length + sold.length > 0 ? <AppsMenuSection apps={apps} creditSold={sold} onOpen={onOpen} onOpenCreditSold={openVaultApp} /> : null
}
