'use client'

import { AppsMenuSection } from '@rerun/cloud/apps.client'
import type { AppSlug } from '@rerun/cloud/apps'
import { useCreditSoldApps } from '@/components/vault/useCreditSoldApps'
import { useWorkspaceSettingsStore } from '@/stores/workspace-settings.store'

// Every paid app offered to the workspace, account or not: before the first one, its dialog presents the
// app and connects it. The apps sold per call on the credit (X) sit beside them and open in the Vault,
// which needs a plan.
export function WorkspaceMenuApps({ apps, needsPlan, onOpen }: { apps: AppSlug[]; needsPlan: boolean; onOpen: (slug: AppSlug) => void }) {
    const creditSold = useCreditSoldApps()
    const openVaultApp = useWorkspaceSettingsStore(state => state.openVaultApp)
    const sold = needsPlan ? [] : creditSold
    return apps.length + sold.length > 0 ? <AppsMenuSection apps={apps} creditSold={sold} onOpen={onOpen} onOpenCreditSold={openVaultApp} /> : null
}
