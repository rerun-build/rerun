'use server'

import { readOrNothing } from '@/app/api/_services/read-or-nothing'
import { getLocale } from 'next-intl/server'
import { addVaultApiInputSchema, replaceVaultValuesInputSchema, type AddVaultApiInputView, type CoworkerVault, type DriveFolderScope, type VaultCoworker, type VaultItemHealth, type VaultItemSummary, type VaultListing } from '@rerun/contracts'

import { addTestedVaultMcp, addVaultApi, addVaultSecret, addVaultService, editVaultMcp, reconfigureVaultService, replaceSecretValues, creditSoldApps, vaultCatalog, type AddVaultSecretInput, type AddVaultServiceInput } from '@/app/api/_services/vault-install.service'
import type { AddVaultMcpInput, EditVaultMcpInput, VaultAddResult, VaultCatalogApp, VaultPaidAccount } from '@/lib/vault/types'
import { requireLightSessionActor } from '@/app/api/_auth/access'
import { getCatalogCopy } from '@/app/api/_services/catalog-copy.service'
import { withCatalogCopy } from '@/app/api/v1/_lib/service-view'
import { attachVaultPaidAccount, detachVaultPaidAccount, setPaidAccountAskBeforePosting, vaultPaidAccounts } from '@/app/api/_services/vault-apps.service'
import { setVaultDriveScope } from '@/app/api/_services/vault-drive-scope.service'
import { isAppSlug } from '@/lib/apps/types'
import {
    attachVaultEntry,
    deleteVaultEntry,
    detachVaultEntry,
    listVault,
    markVaultEntryAuthorized,
    renameVaultEntry,
    setVaultEntryAskBeforeWriting,
    setVaultEntryCoworkers,
    shareVaultEntry,
    testVaultEntry,
    vaultEntryUsage,
    coworkerVault,
} from '@/app/api/_services/vault.service'
import { failureOf, type ActionFailure } from '@/lib/i18n/action-error'
import type { ConnectionTest } from '@/lib/services/connection-test'
import { requireFeatureContext } from '@/lib/workspace/features.server'

type Result<T> = { ok: true; result: T } | ActionFailure

async function attempt<T>(run: () => Promise<T>): Promise<Result<T>> {
    try {
        return { ok: true, result: await run() }
    } catch (err) {
        return failureOf(err)
    }
}

export async function listVaultAction(): Promise<Result<VaultListing>> {
    await requireFeatureContext('vault')
    return attempt(() => listVault())
}

export async function addVaultServiceAction(input: AddVaultServiceInput): Promise<Result<VaultAddResult>> {
    await requireFeatureContext('vault')
    return attempt(() => addVaultService(input))
}

export async function reconfigureVaultServiceAction(itemId: string, values: Record<string, string>, authMethodId?: string): Promise<Result<VaultAddResult>> {
    await requireFeatureContext('vault')
    return attempt(() => reconfigureVaultService(itemId, values, authMethodId))
}

export async function attachVaultEntryAction(itemId: string, agentId: string): Promise<Result<VaultItemSummary>> {
    await requireFeatureContext('vault')
    return attempt(() => attachVaultEntry(itemId, agentId))
}

export async function detachVaultEntryAction(itemId: string, agentId: string): Promise<Result<VaultItemSummary>> {
    await requireFeatureContext('vault')
    return attempt(() => detachVaultEntry(itemId, agentId))
}

export async function setVaultEntryCoworkersAction(itemId: string, agentIds: string[], on: boolean): Promise<Result<VaultItemSummary | null>> {
    await requireFeatureContext('vault')
    return attempt(() => setVaultEntryCoworkers(itemId, agentIds, on))
}

export async function shareVaultEntryAction(itemId: string, sharedWithAll: boolean): Promise<Result<VaultItemSummary>> {
    await requireFeatureContext('vault')
    return attempt(() => shareVaultEntry(itemId, sharedWithAll))
}

export async function renameVaultEntryAction(itemId: string, name: string | null): Promise<Result<VaultItemSummary>> {
    await requireFeatureContext('vault')
    return attempt(() => renameVaultEntry(itemId, name))
}

export async function replaceVaultSecretAction(itemId: string, values: Record<string, string>): Promise<Result<VaultItemSummary>> {
    await requireFeatureContext('vault')
    return attempt(() => replaceSecretValues(itemId, replaceVaultValuesInputSchema.parse({ values }).values))
}

export async function setVaultEntryAskBeforeWritingAction(itemId: string, ask: boolean): Promise<Result<VaultItemSummary>> {
    await requireFeatureContext('vault')
    return attempt(() => setVaultEntryAskBeforeWriting(itemId, ask))
}

export async function setPaidAccountAskBeforePostingAction(connectionId: string, ask: boolean): Promise<Result<void>> {
    await requireFeatureContext('vault')
    return attempt(() => setPaidAccountAskBeforePosting(connectionId, ask))
}

export async function setVaultDriveScopeAction(itemId: string, folders: DriveFolderScope): Promise<Result<DriveFolderScope>> {
    await requireFeatureContext('vault')
    return attempt(() => setVaultDriveScope(itemId, folders))
}

export async function vaultEntryUsageAction(itemId: string): Promise<Result<{ coworkers: VaultCoworker[]; hidden: number }>> {
    await requireFeatureContext('vault')
    return attempt(() => vaultEntryUsage(itemId))
}

export async function deleteVaultEntryAction(itemId: string): Promise<Result<{ detached: VaultCoworker[] }>> {
    await requireFeatureContext('vault')
    return attempt(() => deleteVaultEntry(itemId))
}

export async function testVaultEntryAction(itemId: string): Promise<Result<VaultItemHealth>> {
    await requireFeatureContext('vault')
    return attempt(() => testVaultEntry(itemId))
}

export async function markVaultEntryAuthorizedAction(itemId: string): Promise<Result<VaultItemSummary>> {
    await requireFeatureContext('vault')
    return attempt(() => markVaultEntryAuthorized(itemId))
}

// The catalog in the reader's language, with the apps Rerun features (`featuredRank`) marked.
export async function vaultCatalogAction(query?: string): Promise<Result<VaultCatalogApp[]>> {
    await requireFeatureContext('vault')
    return attempt(async () => {
        const actor = await requireLightSessionActor()
        const apps = await vaultCatalog(actor.workspaceId, { query })
        const [copy, locale] = await Promise.all([getCatalogCopy(apps.map(app => app.slug)), getLocale()])
        return apps.map(app => {
            const view = withCatalogCopy(app, copy.get(app.slug), locale)
            return { ...app, summary: view.summary, featuredRank: view.featuredRank ?? null }
        })
    })
}

// The apps sold per call on the Rerun credit (X), for Billing and the workspace menu.
export async function creditSoldAppsAction(): Promise<Result<VaultCatalogApp[]>> {
    await requireFeatureContext('vault')
    return attempt(async () => {
        const actor = await requireLightSessionActor()
        return creditSoldApps(actor.workspaceId)
    })
}

export async function coworkerVaultAction(agentId: string): Promise<CoworkerVault | null> {
    return readOrNothing(async () => {
        await requireFeatureContext('vault')
        return coworkerVault(agentId)
    }, null)
}

export async function addVaultSecretAction(input: AddVaultSecretInput): Promise<Result<VaultItemSummary>> {
    await requireFeatureContext('vault')
    return attempt(() => addVaultSecret(input))
}

export async function addVaultApiAction(input: AddVaultApiInputView): Promise<Result<VaultItemSummary>> {
    await requireFeatureContext('vault')
    return attempt(() => addVaultApi(addVaultApiInputSchema.parse(input)))
}

export async function addVaultMcpAction(input: AddVaultMcpInput): Promise<Result<{ item: VaultItemSummary; test: ConnectionTest | null }>> {
    await requireFeatureContext('vault')
    return attempt(() => addTestedVaultMcp(input))
}

export async function editVaultMcpAction(itemId: string, input: EditVaultMcpInput): Promise<Result<{ item: VaultItemSummary; test: ConnectionTest | null }>> {
    await requireFeatureContext('vault')
    return attempt(() => editVaultMcp(itemId, input))
}

export async function vaultPaidAccountsAction(): Promise<Result<VaultPaidAccount[]>> {
    return attempt(() => vaultPaidAccounts())
}

export async function attachVaultPaidAccountAction(slug: string, connectionId: string, agentId: string): Promise<Result<null>> {
    await requireFeatureContext('vault')
    return attempt(async () => {
        if (!isAppSlug(slug)) throw new Error('Unknown paid app')
        await attachVaultPaidAccount(slug, connectionId, agentId)
        return null
    })
}

export async function detachVaultPaidAccountAction(slug: string, connectionId: string, agentId: string): Promise<Result<null>> {
    await requireFeatureContext('vault')
    return attempt(async () => {
        if (!isAppSlug(slug)) throw new Error('Unknown paid app')
        await detachVaultPaidAccount(slug, connectionId, agentId)
        return null
    })
}
