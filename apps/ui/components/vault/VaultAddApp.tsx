'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import type { VaultListing } from '@rerun/contracts'

import type { VaultCatalogApp } from '@/lib/vault/types'
import { TeamActivationRow } from '@/components/services/TeamActivation'
import { ServiceConfigForm } from '@/components/services/ServiceConfigForm'
import type { ConnectionTestState } from '@/components/services/ConnectionTestSteps'
import { ServiceSetupDriverProvider } from '@/components/services/service-setup-driver'
import { useAskCoworkerInBrowser } from '@/components/services/useAskCoworkerInBrowser'
import { PanelScroller } from '@/components/ui/panel-list'
import { Segmented } from '@/components/ui/segmented'
import { vaultSetupDriver, type VaultSetupState } from './vault-setup-driver'
import { VaultCreditBillingGroup } from './VaultCreditBillingGroup'
import { VaultAddApi } from './VaultAddApi'
import { VaultAddMcp, VaultAddSecret } from './VaultAddOther'

export type VaultAddKind = 'mcp' | 'secret' | 'api'

// What the catalog does not hold: an MCP server, a secret or an API, typed in. Who uses it is picked
// next, on the entry itself.
export function VaultAddCustom({ kind, onKind, onAdded, onChanged }: { kind: VaultAddKind; onKind: (kind: VaultAddKind) => void; onAdded: (itemId: string) => Promise<void>; onChanged: () => Promise<void> }) {
    const t = useTranslations('vault')
    const form =
        kind === 'mcp' ? (
            <VaultAddMcp onAdded={onAdded} onChanged={onChanged} />
        ) : kind === 'api' ? (
            <VaultAddApi onAdded={onAdded} />
        ) : (
            <VaultAddSecret onAdded={onAdded} />
        )

    return (
        <div className="flex h-full flex-col">
            <div className="border-b px-3 pt-3">
                <Segmented
                    className="mb-3 w-full"
                    value={kind}
                    onChange={onKind}
                    options={[
                        { value: 'mcp', label: t('addPage.mcp') },
                        { value: 'secret', label: t('addPage.secret') },
                        { value: 'api', label: t('addPage.api') },
                    ]}
                />
            </div>
            <PanelScroller className="p-4">{form}</PanelScroller>
        </div>
    )
}

// The name the next account of an app takes: "Gmail 2" once the Vault holds a Gmail.
export function vaultAppTitle(app: VaultCatalogApp, listing: VaultListing): string {
    const sameApp = listing.entries.filter(entry => entry.slug === app.slug).length
    return sameApp > 0 && app.multiInstance ? `${app.name} ${sameApp + 1}` : app.name
}

// `setup` is held by the panel, whose header goes back: an entry the form already stored (kept through
// an outage) opens on the way back, so it is never added twice.
export function VaultAppSetup({ app, setup, onAdded, onTestChange }: { app: VaultCatalogApp; setup: VaultSetupState; onAdded: (itemId: string) => Promise<void>; onTestChange: (state: ConnectionTestState | null) => void }) {
    const driver = useMemo(() => vaultSetupDriver(setup, app.name), [setup, app.name])
    // Not in the Vault yet, so no coworker uses it: the Chief of Staff is the one asked.
    const askCoworker = useAskCoworkerInBrowser(app.name, null)

    if (app.needsTeamActivation)
        return (
            <PanelScroller className="p-4">
                <TeamActivationRow name={app.name} />
            </PanelScroller>
        )

    return (
        <PanelScroller className="space-y-6 p-4">
            {app.usagePrice && <VaultCreditBillingGroup price={app.usagePrice} />}
            <ServiceSetupDriverProvider value={driver}>
                <ServiceConfigForm vault agentId="" slug={app.slug} name={app.name} icon={app.icon} authMethods={app.authMethods} onTestChange={onTestChange} onInstalled={key => void onAdded(key)} askCoworker={askCoworker} />
            </ServiceSetupDriverProvider>
        </PanelScroller>
    )
}
