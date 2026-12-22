'use client'

import { useEffect, useState } from 'react'
import { creditSoldAppsAction } from '@/app/api/_actions/vault.actions'
import type { VaultCatalogApp } from '@/lib/vault/types'
import { useSettingsStore } from '@/stores/settings.store'
import { useWorkspaceSettingsStore } from '@/stores/workspace-settings.store'
import { useSession } from '@/supabase/session/SessionProvider'

export type CreditSoldApp = VaultCatalogApp & { usagePrice: NonNullable<VaultCatalogApp['usagePrice']> }

// Read once per workspace: Billing and the workspace menu both list them, and they only change with a release.
const read = new Map<number, Promise<CreditSoldApp[]>>()

function creditSoldAppsOf(workspaceId: number): Promise<CreditSoldApp[]> {
    const known = read.get(workspaceId)
    if (known) return known
    const loading = creditSoldAppsAction().then(
        res => (res.ok ? res.result.filter((app): app is CreditSoldApp => !!app.usagePrice) : []),
        () => [],
    )
    read.set(workspaceId, loading)
    return loading
}

// The apps sold per call on the Rerun credit (X): listed beside the paid apps, opened in the Vault.
export function useCreditSoldApps(): CreditSoldApp[] {
    const { workspace } = useSession()
    const workspaceId = workspace?.id ?? null
    const [apps, setApps] = useState<{ workspaceId: number; apps: CreditSoldApp[] } | null>(null)
    useEffect(() => {
        if (workspaceId === null) return
        let active = true
        void creditSoldAppsOf(workspaceId).then(result => active && setApps({ workspaceId, apps: result }))
        return () => {
            active = false
        }
    }, [workspaceId])
    return apps && apps.workspaceId === workspaceId ? apps.apps : []
}

// From a page of Settings (Billing), the Settings dialog gives way to the Vault.
export function openCreditSoldApp(slug: string) {
    useSettingsStore.getState().setOpen(false)
    useWorkspaceSettingsStore.getState().openVaultApp(slug)
}
