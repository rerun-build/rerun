import { FOREMAN_AGENT_ID, parseServiceRegistryKey, vaultAccountLabel, type VaultItemSummary } from '@rerun/contracts'

import { requireLightSessionActor, signerIdOf, type Actor, agentRowIdOf } from '@/app/api/_auth/access'
import { AuthorizationError } from '@/app/api/_auth/ownership'
import { auditByOfCaller, recordAudit } from '@/app/api/_services/audit.service'
import { resolveAgentTarget } from '@/app/api/_services/chat.service'
import { appConnectNeed } from '@/app/api/_auth/permissions'
import { syncAppConnector, unbindAgent } from '@rerun/cloud/apps.server'
import { isAppSlug } from '@rerun/cloud/apps'
import { paidAppsOffered } from '@/ee/lib/billing/paid-apps-offered'
import { isLifetimePlan } from '@/ee/lib/billing/plans'
import { appOfService, onlyOfferedPaidApps } from '@/lib/apps/catalog'
import { isCoworkerAppSlug, type AppSlug } from '@/lib/apps/types'
import { agentConnections, heldAccountsSignedOut } from '@/lib/apps/connections'
import { composioUserForKey } from '@/lib/vault/composio'
import { type Edition, manifestForEdition, workspaceEdition } from '@/lib/services/editions'
import { keptReads } from '@/lib/cache/kept-reads'
import { listCatalogServices, searchCatalog } from './service-catalog.service'
import { currentServiceSlug, hiddenSlugsOf, onlyServedInWorkspace, workspaceOfAgent } from './service-editions.service'
import { assertAppActivated, lockedSlugs, markLockedApps } from '@/lib/services/team-activation'
import { attachVaultItem, getVaultItem, listVaultItems, patchVaultItem, createVaultItem, deleteVaultItem, detachVaultItem } from '@/lib/engine/vault-client'
import { VAULT_METHOD_KINDS, compileIntoVault } from '@/lib/vault/install'
import { decompileMigrationCopy } from '@/lib/vault/copies'
import { emptyRetiredRegistrySignIns, emptyVaultEntry } from '@/lib/vault/empty-entry'
import { isRegistryItem, vaultRegistryKey } from '@/lib/vault/registry-view'
import { assertCanChangeItem, canChangeItem, lendVaultEntry, recordVaultAccess, recordVaultAdded, rethrowConflict, seenVaultItems, vaultContext, type VaultContext } from '@/app/api/_services/vault.service'
import { AccessDeniedError } from '@/app/api/_auth/access'
import { getMcpServerStatuses, supportsVault } from '@/lib/engine/client'
import type { ConnectionTest } from '@/lib/services/connection-test'
import { refuseMaskedKey, testConnection } from './connection-test.service'
import type { EngineConnection } from '@/lib/engine/types'
import { getManagedProvider } from '@/lib/managed/registry'
import { compileService, decompileService } from '@/lib/services/compiler'
import { type AuthMethod, type ServiceManifest, getMethod, isPaidApp, missingRequiredInputs, requiredSecretInputs, serviceManifestSchema, takesSeveralAccounts, usesInstances } from '@/lib/services/manifest'
import { type ServiceInstanceSeed, heldAccounts, instanceServerName, nextServiceInstance, ordinalInstanceLabel } from '@/lib/services/instances'
import {
    type ServiceRegistry,
    entriesOfSlug,
    primaryStatusOfSlug,
    readRegistry,
    registryFootprint,
    removeRegistryEntry,
    resolveRegistryEntry,
    sharedSkillSlugs,
    upsertRegistryEntry,
} from '@/lib/services/registry'
import { workspaceAiRegion } from '@/lib/workspace/ai-data.server'
import { checkFileCredentials } from '@/lib/services/file-credentials'
import { checkShopifyCredentials } from '@/lib/services/shopify-credentials'
import type { AgentServiceStatus, AuthMethodSummary, InstallResult, InstalledService, ServiceDetails, ServiceSearchResult } from '@/lib/services/types'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMany, selectMaybeSingle, selectSingle } from '@/supabase/supabase-helpers'

// A registry entry outlives the catalog: a service that moved off the managed path leaves
// entries pointing at a provider we no longer serve. Dropping the target here makes the UI
// fall back to its "no sign-in target" branch, which offers a reinstall instead of a Connect
// button that could only ever fail.
export function liveManaged<T extends { provider: string }>(managed: T | undefined): T | undefined {
    return managed && getManagedProvider(managed.provider) ? managed : undefined
}

// --- Catalog (UI database) ---

export async function loadManifest(slugOrKey: string): Promise<ServiceManifest | null> {
    const supabase = createServiceRoleClient()
    const { data } = await selectSingle(supabase, 'services', ['manifest', 'enabled'] as const, { slug: parseServiceRegistryKey(slugOrKey).slug })
    if (!data || !data.enabled) return null
    return serviceManifestSchema.parse(data.manifest)
}

const KEPT_MANIFEST_MS = 60_000
const KEPT_MANIFESTS_MAX = 2_000

type ManifestRead = { failed: boolean; manifest: ServiceManifest | null; error?: unknown }
const manifestReads = keptReads<ManifestRead>({ ttlMs: KEPT_MANIFEST_MS, failedTtlMs: 0, max: KEPT_MANIFESTS_MAX })

// The manifest for the calls the engines make to a hosted app, several per connection and thousands at
// the top of the hour (RER-2016). An app switched off in the catalog still answers them for a minute.
export async function loadKeptManifest(slugOrKey: string): Promise<ServiceManifest | null> {
    const { slug } = parseServiceRegistryKey(slugOrKey)
    const { manifest, error } = await manifestReads(slug, () =>
        loadManifest(slug).then(
            (manifest): ManifestRead => ({ failed: manifest === null, manifest }),
            (error: unknown): ManifestRead => ({ failed: true, manifest: null, error })
        )
    )
    if (error) throw error
    return manifest
}

// The manifest as a workspace may use it: only the ways of connecting its edition offers, none at all
// for an app it cannot connect.
export async function loadWorkspaceManifest(slugOrKey: string, workspaceId: number | undefined): Promise<ServiceManifest | null> {
    const manifest = await loadManifest(slugOrKey)
    if (!manifest || workspaceId === undefined) return manifest
    return manifestForEdition(manifest, await workspaceEdition(workspaceId))
}

// Client-safe view of a service's auth methods (never leaks mcpServers/envKeys).
export function toAuthMethodSummaries(manifest: ServiceManifest): AuthMethodSummary[] {
    return manifest.authMethods.map(m => ({
        id: m.id,
        label: m.label,
        kind: m.kind,
        recommended: m.recommended,
        inputs: m.inputs,
        requiresSecrets: requiredSecretInputs(m).length > 0,
    }))
}

// Which services are installed is the AGENT's own state, read from its engine-side
// registry (see lib/services/registry.ts) — never from the UI database. The status comes
// along: a declared entry still waiting for a sign-in is not an installed connector.
async function installedStatuses(agentId: string, actor?: Actor): Promise<Map<string, AgentServiceStatus>> {
    try {
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'use', actor)
        const reg = await readRegistry(conn, engineAgentId)
        const slugs = new Set(Object.keys(reg.services).map(key => parseServiceRegistryKey(key).slug))
        const statuses = new Map([...slugs].map(slug => [slug, primaryStatusOfSlug(reg, slug) as AgentServiceStatus]))
        const signedOut = await signedOutApps(agentId, Object.values(reg.services), actor)
        for (const [key, entry] of Object.entries(reg.services)) if (entry.app && signedOut.has(entry.app.appSlug)) statuses.set(parseServiceRegistryKey(key).slug, 'needs_auth')
        return statuses
    } catch (err) {
        // An unreachable engine legitimately degrades to "nothing installed". An authorization
        // failure does not: it would tell the agent its working connectors are missing, so it
        // surfaces instead of quietly turning every service into a setup prompt.
        if (err instanceof AuthorizationError) throw err
        console.warn(`[services] could not read the registry of agent ${agentId}:`, err instanceof Error ? err.message : err)
        return new Map()
    }
}

// Mark a service as pending config in the agent registry without compiling anything
// (used when an install is triggered but required inputs are still missing). Records the
// chosen method so the config form re-opens on the right one.
export async function markServiceNeedsConfig(agentId: string, key: string, authMethodId?: string, actor?: Actor, seed?: { instanceId: string; label: string }): Promise<void> {
    const { conn, engineAgentId } = await resolveAgentTarget(agentId, appConnectNeed(actor), actor)
    // Pending: no engine footprint yet (empty mcpServers/envKeys/skills).
    await upsertRegistryEntry(conn, engineAgentId, key, { status: 'needs_config', config: {}, authMethodId, mcpServers: [], envKeys: [], skills: [], ...seed, installedAt: new Date().toISOString() })
}

// Another account of an app the coworker may already hold, or null for an app whose accounts are not
// instances.
export async function allocateServiceInstance(agentId: string, manifest: ServiceManifest, actor?: Actor): Promise<ServiceInstanceSeed | null> {
    if (!usesInstances(manifest)) return null
    const { conn, engineAgentId } = await resolveAgentTarget(agentId, appConnectNeed(actor), actor)
    return nextServiceInstance(manifest, heldAccounts(await readRegistry(conn, engineAgentId), manifest.slug))
}

// --- Public service functions ---

// Semantic capability search over the library. A natural-language query ("schedule social
// posts") is embedded and matched by cosine similarity against each service, so the right
// service surfaces even with no shared keywords. Falls back to substring matching when
// there's no query or no embedding key configured — nothing breaks before the backfill.
export async function searchServices(agentId: string, query?: string, category?: string, actor?: Actor): Promise<{ results: ServiceSearchResult[] }> {
    const [installed, { offered, workspaceId }] = await Promise.all([installedStatuses(agentId, actor), paidAppsOfferedTo(agentId, actor)])
    const [edition, region] = await Promise.all([editionOf(workspaceId), workspaceId ? workspaceAiRegion(workspaceId) : undefined])
    const results = await searchCatalog(installed, edition, query, category, region)
    return { results: await markLockedApps(await onlyServedInWorkspace(onlyOfferedPaidApps(results, offered), workspaceId), workspaceId) }
}

// The whole catalog, a page at a time, each app marked as the coworker holds it.
export async function browseServices(agentId: string, page: { category?: string; offset?: number; limit?: number }, actor?: Actor): Promise<{ results: ServiceSearchResult[] }> {
    const [installed, { offered, workspaceId }] = await Promise.all([installedStatuses(agentId, actor), paidAppsOfferedTo(agentId, actor)])
    const [except, edition] = await Promise.all([hiddenSlugsOf(workspaceId), editionOf(workspaceId)])
    return { results: await markLockedApps(onlyOfferedPaidApps(await listCatalogServices({ ...page, except, edition }, installed), offered), workspaceId) }
}

// The row a paid app's account is bound to (app_connection_agents): a coworker's own, and the Chief
// of Staff's, which the app calls by its address. Read once its caller passed the access check.
export async function appHolderOf(agentId: string, actor?: Actor): Promise<{ id: string; workspace_id: number } | null> {
    if (agentId === FOREMAN_AGENT_ID) {
        const workspaceId = (actor ?? (await requireLightSessionActor())).workspaceId
        return { id: await agentRowIdOf(agentId, workspaceId), workspace_id: workspaceId }
    }
    const { data } = await selectMaybeSingle(createServiceRoleClient(), 'agents', ['id', 'workspace_id'] as const, { id: agentId })
    return data
}

// No workspace (an agent out of reach): the classic cloud's view, which the sign-in itself narrows.
async function editionOf(workspaceId: number | undefined): Promise<Edition> {
    return workspaceId === undefined ? 'classic' : workspaceEdition(workspaceId)
}

async function paidAppsOfferedTo(agentId: string, actor?: Actor): Promise<{ offered: AppSlug[]; workspace: { plan: string | null } | null; workspaceId: number | undefined }> {
    const agent = await appHolderOf(agentId, actor)
    const supabase = createServiceRoleClient()
    const workspace = agent ? (await selectMaybeSingle(supabase, 'workspaces', ['id', 'plan'] as const, { id: agent.workspace_id })).data : null
    const offered = await paidAppsOffered(supabase, workspace)
    // The Chief of Staff has no Slack nor Telegram of its own: its conversations are each member's.
    return { offered: agentId === FOREMAN_AGENT_ID ? offered.filter(app => !isCoworkerAppSlug(app)) : offered, workspace, workspaceId: agent?.workspace_id }
}

export async function getServiceDetails(agentId: string, askedKey: string, actor?: Actor): Promise<ServiceDetails> {
    const slugOrKey = await currentServiceKey(agentId, askedKey, actor)
    const [full, workspaceId] = await Promise.all([loadManifest(slugOrKey), workspaceOfAgent(agentId, 'use', actor)])
    if (!full) throw new Error(`Service not found: ${slugOrKey}`)
    const served = workspaceId === undefined ? full : manifestForEdition(full, await workspaceEdition(workspaceId))

    // A registry entry alone proves nothing: needs_config and needs_auth entries are declared
    // on the agent but unusable, and reporting them as installed leaves the user with no way
    // to finish the setup and the agent believing it holds tools it cannot call.
    let installStatus: AgentServiceStatus | null = null
    let installedMethodId: string | undefined
    let oauth: ServiceDetails['oauth']
    let managed: ServiceDetails['managed']
    let composio: ServiceDetails['composio']
    let app: ServiceDetails['app']
    let label: string | undefined
    let instances: ServiceDetails['instances'] = []
    try {
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'use', actor)
        const reg = await emptyRetiredRegistrySignIns(conn, await readRegistry(conn, engineAgentId))
        const entry = resolveRegistryEntry(reg, slugOrKey)?.entry
        label = entry && vaultAccountLabel(entry)
        instances = entriesOfSlug(reg, full.slug).map(({ key, entry: other }) => {
            const otherLabel = vaultAccountLabel(other)
            return { key, status: other.status, ...(otherLabel ? { label: otherLabel } : {}) }
        })
        installStatus = entry?.status ?? null
        if (entry?.app && (await signedOutApps(agentId, [entry], actor)).has(entry.app.appSlug)) installStatus = 'needs_auth'
        installedMethodId = entry?.authMethodId
        oauth = entry?.oauth
        managed = liveManaged(entry?.managed)
        composio = entry?.composio
        app = entry?.app
    } catch (err) {
        // Unreachable engine → treat as not installed. An authorization failure is a different
        // story: reporting a working connector as absent is worse than failing the call.
        if (err instanceof AuthorizationError) throw err
        console.warn(`[services] could not read ${slugOrKey} on agent ${agentId}:`, err instanceof Error ? err.message : err)
    }

    // An app the edition hides still opens for the coworker that holds it, to be removed or to hear
    // why it no longer signs in (assertSignInOffered).
    const manifest = served ?? (installStatus !== null ? full : null)
    if (!manifest) throw new Error(`Service not found: ${slugOrKey}`)
    // A coworker switched off or without a machine still belongs to a workspace, where the app may be on.
    const needsTeamActivation = installStatus !== 'active' && (await lockedSlugs(workspaceId ?? (await appHolderOf(agentId, actor))?.workspace_id)).has(manifest.slug)

    return {
        key: slugOrKey,
        slug: manifest.slug,
        ...(label ? { label } : {}),
        name: manifest.name,
        category: manifest.category,
        summary: manifest.summary,
        description: manifest.description,
        authMethods: toAuthMethodSummaries(manifest),
        installed: installStatus === 'active',
        installStatus,
        installedMethodId,
        oauth,
        managed,
        composio,
        app,
        multiInstance: takesSeveralAccounts(manifest),
        instances,
        ...(needsTeamActivation ? { needsTeamActivation } : {}),
    }
}

// An app another one replaced leads there, unless the coworker still holds it: it keeps working on
// the token it was given, and is managed under its own name.
async function currentServiceKey(agentId: string, key: string, actor?: Actor): Promise<string> {
    const current = await currentServiceSlug(key)
    if (current === key) return key
    try {
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'use', actor)
        return resolveRegistryEntry(await readRegistry(conn, engineAgentId), key) ? key : current
    } catch (err) {
        if (err instanceof AuthorizationError) throw err
        return key
    }
}

// Install a service using the chosen auth method (falls back to the default). Returns
// needs_config (without compiling) when the method's required inputs are missing, so the
// caller (chat renderer / settings panel) can show the config form.
// `newInstance` adds another account next to the ones the coworker holds, for an app that takes
// several: anywhere else it is ignored and the base account is (re)installed.
// `pending` leaves the app waiting for its owner even when nothing is missing: an app declared
// through the API with several ways to connect is theirs to choose.
// `ownEntry` never borrows nor takes back an entry the Vault already holds for other coworkers.
export async function installService(
    agentId: string,
    askedKey: string,
    values: Record<string, string> = {},
    authMethodId?: string,
    actor?: Actor,
    opts?: { newInstance?: boolean; pending?: boolean; ownEntry?: boolean },
): Promise<InstallResult> {
    const slugOrKey = await currentServiceKey(agentId, askedKey, actor)
    const workspaceId = await workspaceOfAgent(agentId, appConnectNeed(actor), actor)
    const manifest = await loadWorkspaceManifest(slugOrKey, workspaceId)
    if (!manifest) throw new Error(`Service not found: ${slugOrKey}`)
    if (isPaidApp(manifest)) {
        const app = appOfService(manifest.slug)
        const { offered, workspace } = await paidAppsOfferedTo(agentId, actor)
        if (!app || !offered.includes(app)) throw new Error(isLifetimePlan(workspace) ? `${manifest.name} is not included in the lifetime plan.` : `${manifest.name} is not available in this workspace.`)
    }

    const instance = await installTarget(agentId, manifest, slugOrKey, Boolean(opts?.newInstance), actor)
    const key = instance?.key ?? manifest.slug
    const method = getMethod(manifest, authMethodId)
    const missing = missingRequiredInputs(method, values)
    const vault = await vaultInstallTarget(agentId, key, method, values, Boolean(opts?.ownEntry), actor)
    if (vault?.lend) {
        const item = await lendVaultEntry(vault.ctx, vault.lend, vault.engineAgentId)
        recordVaultAccess(vault.ctx, vault.lend, item, { engineAgentId: vault.engineAgentId }, auditByOfCaller(actor, { agentId }))
        return { status: 'installed', key, slug: manifest.slug, name: manifest.name, toolNames: item.mcpServers.map(server => server.name), message: `${manifest.name} installed. Its tools become available on your next turn.` }
    }
    await assertAppActivated(workspaceId, manifest.slug)
    if (missing.length > 0 || opts?.pending) {
        // The recommended method stands in for one nobody named: recorded, the form would open on it
        // as if the owner had picked it, and never offer the others.
        const ownerChose = Boolean(authMethodId) || manifest.authMethods.length === 1
        const chosenMethodId = ownerChose ? method.id : undefined
        if (vault) await rethrowConflict(vault.ctx, () => markVaultNeedsConfig(vault, manifest, chosenMethodId, instance))
        else await markServiceNeedsConfig(agentId, key, chosenMethodId, actor, instance ? { instanceId: instance.instanceId, label: instance.label } : undefined)
        return { status: 'needs_config', key, slug: manifest.slug, name: manifest.name, authMethods: toAuthMethodSummaries(manifest), authMethodId: chosenMethodId, message: `${manifest.name} needs configuration. A form has been shown to the user — ask them to fill it in.` }
    }
    if (method.kind === 'key') refuseMaskedKey(manifest.name, method.inputs.filter(input => input.secret).map(input => values[input.key]))
    const engine = async () => vault?.conn ?? (await resolveAgentTarget(agentId, appConnectNeed(actor), actor)).conn
    const checked = await checkFileCredentials(manifest, method, await checkShopifyCredentials(manifest.slug, method.id, values), engine)

    const intoVault = vault
        ? await rethrowConflict(vault.ctx, () => compileIntoVault({ conn: vault.conn, manifest, values: checked, authMethodId: method.id, instance: instance ?? undefined, itemId: vault.itemId, engineAgentId: vault.engineAgentId, createdBy: vault.createdBy }))
        : null
    const { toolNames, oauth, managed, composio, app } = intoVault ?? (await compileService(agentId, manifest, checked, method.id, actor, instance ?? undefined))
    const keyTyped = method.kind === 'key' && method.inputs.some(input => input.secret && checked[input.key]?.trim())
    const test = keyTyped ? await testKeyedConnection({ agentId, key, manifest, method, instance, freshAccount: Boolean(opts?.newInstance && usesInstances(manifest)), actor, vaultItem: intoVault?.item ?? null }) : null
    if (oauth) {
        return { status: 'needs_auth', key, slug: manifest.slug, name: manifest.name, oauth, message: `${manifest.name} needs the user to sign in. A Connect button has been shown to them.` }
    }
    if (managed) {
        return { status: 'needs_auth', key, slug: manifest.slug, name: manifest.name, managed, message: `${manifest.name} needs the user to connect their account. A Connect button has been shown to them.` }
    }
    if (composio) {
        return { status: 'needs_auth', key, slug: manifest.slug, name: manifest.name, composio, message: `${manifest.name} needs the user to connect their account. A Connect button has been shown to them.` }
    }
    if (app) {
        // A coworker that already picked an account (a reinstall) is ready at once.
        const accounts = isAppSlug(app.appSlug) ? await syncAppConnector(createServiceRoleClient(), (await appHolderOf(agentId, actor))?.id ?? agentId, app.appSlug) : 0
        if (accounts === 0) {
            return { status: 'needs_auth', key, slug: manifest.slug, name: manifest.name, app, message: `${manifest.name} needs the user to pick the account you act with. A picker has been shown to them.` }
        }
    }
    // A paid app is logged when an account is picked for the coworker (`attachAgentToConnection`).
    if (!app) recordInstalled(agentId, manifest.name, actor, vault, intoVault?.item ?? null, Object.values(checked).some(value => value.trim() !== ''))
    if (test?.outcome === 'outage') {
        return { status: 'installed', key, slug: manifest.slug, name: manifest.name, toolNames, test, message: `${manifest.name} installed with the key the user typed, but ${manifest.name} did not answer the connection test (down or slow). The key is kept: tell the user to try again in a minute if its tools fail.` }
    }
    return { status: 'installed', key, slug: manifest.slug, name: manifest.name, toolNames, ...(test ? { test } : {}), message: `${manifest.name} installed. Its tools become available on your next turn.` }
}

type KeyInstall = {
    agentId: string
    key: string
    manifest: ServiceManifest
    method: AuthMethod
    instance: ServiceInstanceSeed | null
    // An account this very call added: a retry allocates another one, so it is not left to configure.
    freshAccount: boolean
    actor?: Actor
    vaultItem: VaultItemSummary | null
}

// An app refuses a wrong key only when it is called: dialed once here, so the person who typed it
// hears it at once instead of the coworker at its first run. Anything but a pass or an outage undoes
// the install. A server the engine would have to start is left alone, starting it proves nothing
// about the key and can take the whole probe deadline.
async function testKeyedConnection({ agentId, key, manifest, method, instance, freshAccount, actor, vaultItem }: KeyInstall): Promise<ConnectionTest | null> {
    const servers = method.mcpServers.filter(server => server.url).map(server => ({ name: instance ? instanceServerName(server.name, instance.instanceId) : server.name, url: server.url }))
    if (servers.length === 0) return null
    const { conn, engineAgentId } = await resolveAgentTarget(agentId, appConnectNeed(actor), actor)
    return testConnection({
        name: manifest.name,
        custom: false,
        servers,
        probe: () =>
            getMcpServerStatuses(
                conn,
                engineAgentId,
                servers.map(server => server.name),
            ),
        undo: async () => {
            if (vaultItem && freshAccount) {
                await deleteVaultItem(conn, vaultItem.id)
            } else if (vaultItem) {
                await emptyVaultEntry(conn, vaultItem)
            } else {
                await uninstallService(agentId, key, actor)
                if (!freshAccount) await markServiceNeedsConfig(agentId, key, method.id, actor, instance ? { instanceId: instance.instanceId, label: instance.label } : undefined)
            }
        },
    })
}

// `lend`: an account of the Vault the coworker borrows as it is. `joining`: `itemId` is an entry of the
// Vault the coworker did not hold, configured in place and attached to it.
type VaultInstallTarget = { conn: EngineConnection; engineAgentId: string; itemId: string | null; createdBy: string | null; ctx: VaultContext; lend?: VaultItemSummary; joining?: boolean }

// The entries of this account the coworker does not hold yet. A connected one is lent as it is when the
// install brings nothing; one other coworkers use is never compiled again from here, or a typo in a key
// would disconnect them. Only an entry still waiting on its sign-in, or a connected one nobody uses any
// more given a new value, is taken back. Another account of the app has a key of its own, and one the
// caller does not see in the Vault is never offered.
async function vaultEntryToReuse(ctx: VaultContext, engineAgentId: string, key: string, authMethodId: string, values: Record<string, string>): Promise<{ lend?: VaultItemSummary; join?: VaultItemSummary }> {
    const typed = Object.values(values).some(value => value.trim())
    const sameAccount = (await listVaultItems(ctx.conn)).filter(item => isRegistryItem(item) && vaultRegistryKey(item) === key && !item.sharedWithAll && !item.agentIds.includes(engineAgentId))
    const candidates = (await seenVaultItems(ctx, sameAccount)).sort((a, b) => b.agentIds.length - a.agentIds.length || b.updatedAt.localeCompare(a.updatedAt))
    const lend = typed ? undefined : candidates.find(item => item.status === 'active' && item.authMethodId === authMethodId)
    return { lend, join: lend ? undefined : candidates.find(item => item.status !== 'active' || (typed && item.agentIds.length === 0)) }
}

// Where an install goes. The Vault item the coworker already draws this account from, which only
// someone allowed to change it for every coworker using it may compile again. A new account goes to
// the Vault when the box keeps one, unless the coworker already holds the app
// in its own folder (it is reconfigured where it is) or its sign-in is one the Vault does not hold yet.
// A person connecting an app the Vault already holds reuses its entry. A coworker's own call never
// does: it would hand itself an account nobody gave it. Nor does `ownEntry`.
async function vaultInstallTarget(agentId: string, key: string, method: AuthMethod, values: Record<string, string>, ownEntry: boolean, actor?: Actor): Promise<VaultInstallTarget | null> {
    const { conn, engineAgentId } = await resolveAgentTarget(agentId, appConnectNeed(actor), actor)
    // A box without a Vault takes the path it always took, with no read more than the capability.
    if (!(await supportsVault(conn))) return null
    const entry = (await readRegistry(conn, engineAgentId)).services[key]
    if (entry && !entry.vaultItemId) return null
    if (!entry && !VAULT_METHOD_KINDS.has(method.kind)) return null
    // An entry of the Vault is never compiled into a sign-in the Vault does not hold yet.
    if (entry?.vaultItemId && !VAULT_METHOD_KINDS.has(method.kind)) throw new AccessDeniedError('vaultMethodUnsupported')
    const ctx = await vaultContext(actor)
    const createdBy = signerIdOf(ctx.actor)
    if (!entry?.vaultItemId) {
        if (ctx.actor.kind === 'workspace' || ownEntry) return { conn, engineAgentId, itemId: null, createdBy, ctx }
        const { lend, join } = await vaultEntryToReuse(ctx, engineAgentId, key, method.id, values)
        if (lend) return { conn, engineAgentId, itemId: null, createdBy, ctx, lend }
        const joining = !!join && (await canChangeItem(ctx.actor, join, ctx, engineAgentId))
        return { conn, engineAgentId, itemId: joining ? join.id : null, createdBy, ctx, joining }
    }
    await assertCanChangeItem(ctx.actor, await getVaultItem(conn, entry.vaultItemId), ctx, engineAgentId)
    return { conn, engineAgentId, itemId: entry.vaultItemId, createdBy, ctx }
}

async function markVaultNeedsConfig(target: VaultInstallTarget, manifest: ServiceManifest, authMethodId: string | undefined, instance: ServiceInstanceSeed | null): Promise<void> {
    if (target.itemId) {
        await patchVaultItem(target.conn, target.itemId, { status: 'needs_config', authMethodId: authMethodId ?? null })
        if (target.joining) await attachVaultItem(target.conn, target.itemId, target.engineAgentId)
        return
    }
    await createVaultItem(target.conn, {
        kind: 'service',
        slug: manifest.slug,
        name: manifest.name,
        status: 'needs_config',
        authMethodId,
        ...(instance ? { instanceId: instance.instanceId, label: instance.label } : {}),
        agentIds: [target.engineAgentId],
        createdBy: target.createdBy,
    })
}

// Which registry entry an install writes: null for the base account, a fresh key for a new
// account, or the existing extra account the caller addressed by its key (keeping its label).
async function installTarget(agentId: string, manifest: ServiceManifest, slugOrKey: string, newInstance: boolean, actor?: Actor): Promise<ServiceInstanceSeed | null> {
    if (newInstance) return allocateServiceInstance(agentId, manifest, actor)
    const { instanceId } = parseServiceRegistryKey(slugOrKey)
    if (!instanceId || !usesInstances(manifest)) return null
    const { conn, engineAgentId } = await resolveAgentTarget(agentId, appConnectNeed(actor), actor)
    const reg = await readRegistry(conn, engineAgentId)
    return { key: slugOrKey, instanceId, label: reg.services[slugOrKey]?.label ?? ordinalInstanceLabel(manifest.name, heldAccounts(reg, manifest.slug)) }
}

export async function listInstalledServices(agentId: string, actor?: Actor): Promise<{ services: InstalledService[] }> {
    const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'use', actor)
    return { services: await withHeldAccountsStatus(agentId, await installedFromRegistry(await emptyRetiredRegistrySignIns(conn, await readRegistry(conn, engineAgentId))), actor) }
}

// The status a paid app's entry carries is the one written when the coworker last picked its accounts:
// an account the provider, a pause or a move of the machine signed out since leaves it active. The
// accounts are read live instead, as the proxy reads them before every call. Answers the app slugs
// (`linkedin`) whose accounts are all signed out.
async function signedOutApps(agentId: string, entries: Array<{ app?: { appSlug: string } }>, actor?: Actor): Promise<Set<string>> {
    const signedOut = new Set<string>()
    const paidSlugs = [...new Set(entries.flatMap(entry => (entry.app && isAppSlug(entry.app.appSlug) ? [entry.app.appSlug] : [])))]
    if (paidSlugs.length === 0) return signedOut
    try {
        const holderId = (await appHolderOf(agentId, actor))?.id ?? agentId
        const supabase = createServiceRoleClient()
        for (const slug of paidSlugs) if (isAppSlug(slug) && heldAccountsSignedOut(await agentConnections(supabase, holderId, slug))) signedOut.add(slug)
    } catch (err) {
        console.warn(`[apps] accounts of agent ${agentId} left unread:`, err instanceof Error ? err.message : err)
    }
    return signedOut
}

export async function withHeldAccountsStatus(agentId: string, services: InstalledService[], actor?: Actor): Promise<InstalledService[]> {
    const signedOut = await signedOutApps(agentId, services, actor)
    return services.map(service => (service.app && signedOut.has(service.app.appSlug) ? { ...service, status: 'needs_auth' } : service))
}

// One row per account, every account of an app grouped under it, the base one first.
export async function installedFromRegistry(reg: ServiceRegistry): Promise<InstalledService[]> {
    const slugs = [...new Set(Object.keys(reg.services).map(key => parseServiceRegistryKey(key).slug))]
    if (slugs.length === 0) return []

    // Resolve display metadata from the catalog (best-effort).
    const supabase = createServiceRoleClient()
    const { data: svcs } = await selectMany(supabase, 'services', ['slug', 'name', 'icon', 'category'] as const, { slug: { in: slugs } })
    const bySlug = new Map((svcs ?? []).map(s => [s.slug, s]))

    return slugs.flatMap(slug =>
        entriesOfSlug(reg, slug).map(({ key, entry }) => {
            const cat = bySlug.get(slug)
            const { instanceId } = parseServiceRegistryKey(key)
            const label = vaultAccountLabel(entry)
            return {
                key,
                slug,
                ...(instanceId ? { instanceId } : {}),
                ...(label ? { label } : {}),
                name: cat?.name ?? slug,
                icon: cat?.icon ?? null,
                category: cat?.category ?? 'other',
                status: entry.status,
                toolNames: registryFootprint(entry).mcpServers,
                oauth: entry.oauth,
                managed: liveManaged(entry.managed),
                composio: entry.composio,
                app: entry.app,
                authMethodId: entry.authMethodId,
                installedAt: entry.installedAt,
                ...(entry.vaultItemId ? { vault: { itemId: entry.vaultItemId, sharedWithAll: entry.vaultSharedWithAll ?? false } } : {}),
            }
        }),
    )
}

// Full teardown: reverse exactly what the install added (per the registry footprint),
// then drop the registry entry. needs_config entries have an empty footprint → no-op
// teardown, just the registry removal.
export async function uninstallService(agentId: string, key: string, actor?: Actor): Promise<void> {
    const { conn, engineAgentId } = await resolveAgentTarget(agentId, appConnectNeed(actor), actor)
    const reg = await readRegistry(conn, engineAgentId)
    const entry = reg.services[key]
    // An entry shared with every coworker cannot be taken from one of them: it is changed in the Vault,
    // and saying it was uninstalled while the coworker keeps it would be a lie.
    if (entry?.vaultSharedWithAll) throw new AccessDeniedError('vaultSharedItem')
    if (entry) {
        const composioUser = entry.composio?.connectedAccountId && !entry.vaultItemId ? await composioUserForKey(conn, conn.workspaceId, engineAgentId, agentId, key) : undefined
        await decompileService(conn, engineAgentId, entry, { keepSkills: sharedSkillSlugs(reg, key), composioUser })
    }
    // An account the coworker connected itself under the entry's key is no copy: it keeps its place in
    // the coworker's registry, and only the entry leaves.
    const lentFrom = entry?.vaultItemId && !(await decompileMigrationCopy(conn, engineAgentId, key, entry, reg)) ? entry.vaultItemId : null
    const detached = lentFrom ? await detachVaultItem(conn, lentFrom, engineAgentId) : null
    if (!lentFrom) await removeRegistryEntry(conn, engineAgentId, key)
    if (entry?.app && isAppSlug(entry.app.appSlug)) {
        const agent = await appHolderOf(agentId, actor)
        if (agent) await unbindAgent(createServiceRoleClient(), agent.workspace_id, agent.id, entry.app.appSlug)
    }
    if (entry && conn.workspaceId) void recordUninstalled(conn.workspaceId, agentId, engineAgentId, key, detached, actor).catch(err => console.error('[audit] app removal not written to the audit log', err))
}

export const appNameOf = async (key: string) => (await loadManifest(parseServiceRegistryKey(key).slug).catch(() => null))?.name ?? key

// An app taken from a coworker leaves the Vault as it was for the others: who may use it changed.
async function recordUninstalled(workspaceId: number, agentId: string, engineAgentId: string, key: string, detached: VaultItemSummary | null, actor: Actor | undefined) {
    const by = auditByOfCaller(actor, { agentId })
    const ctx = await vaultContext(actor).catch(() => null)
    if (ctx && detached) return recordVaultAccess(ctx, { ...detached, agentIds: [...detached.agentIds, engineAgentId] }, detached, { engineAgentId }, by)
    const coworker = ctx?.byEngineId.get(engineAgentId)?.name ?? null
    void recordAudit(workspaceId, by, { action: 'vaultAccessChanged', target: await appNameOf(key), before: coworker, after: 'No coworker', about: { agentId } })
}

// An app a coworker can use from now on, connected from its panel, the API or its own run: a new
// entry of the Vault, or one of the Vault it joins. `workTool`: something was typed for it, so it counts.
export function recordInstalled(agentId: string, app: string, actor: Actor | undefined, vault: VaultInstallTarget | null, item: VaultItemSummary | null, workTool = true) {
    const by = auditByOfCaller(actor, { agentId })
    if (vault && item) {
        if (vault.joining) return recordVaultAccess(vault.ctx, { ...item, agentIds: item.agentIds.filter(id => id !== vault.engineAgentId) }, item, { engineAgentId: vault.engineAgentId }, by)
        return recordVaultAdded(vault.ctx, item, by, workTool && item.status === 'active')
    }
    void resolveAgentTarget(agentId, 'use', actor)
        .then(({ conn }) => {
            if (conn.workspaceId) void recordAudit(conn.workspaceId, by, { action: 'vaultAppAdded', target: app, about: { agentId } })
        })
        .catch(err => console.error('[audit] app install not written to the audit log', err))
}
