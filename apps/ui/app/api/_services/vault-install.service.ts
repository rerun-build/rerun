import 'server-only'

import { paidAppFlags } from '@rerun/cloud/apps.server'
import { bestEffort, FOREMAN_AGENT_ID, MCP_PLACEHOLDER, mcpPlaceholderNames, trimEndMatching, type AddVaultApiInputView, type SecretVaultTarget, type VaultApiAuth, type VaultItemSummary, VAULT_ENTRY_NAME_MAX } from '@rerun/contracts'

import { AccessDeniedError, signerIdOf, type Actor } from '@/app/api/_auth/access'
import { assertPermissionOnAgent } from '@/app/api/_auth/permissions'
import { appInfo, appOfService } from '@/lib/apps/catalog'
import { asksForSignIn } from '@/lib/mcp-oauth'
import { APP_SLUGS, isAppSlug, type AppSlug } from '@/lib/apps/types'
import { attachVaultItem, createVaultItem, deleteVaultItem, deleteVaultToken, getVaultItem, getVaultItemMcpStatuses, listVaultItems, moveAgentKeysToVault, patchVaultItem, putVaultItemHealth, updateVaultItemEnv } from '@/lib/engine/vault-client'
import { appTarget, getMethod, goesThroughThirdParty, missingRequiredInputs, takesSeveralAccounts, type AuthMethod } from '@/lib/services/manifest'
import { catalogUsagePrice, closedCreditApps } from '@/lib/managed/billing'
import { creditSoldServiceSlugs } from '@/lib/managed/registry'
import type { ConnectionTest } from '@/lib/services/connection-test'
import { sanitizeIlike } from '@/lib/search/ilike'
import { nextServiceInstance } from '@/lib/services/instances'
import { checkFileCredentials } from '@/lib/services/file-credentials'
import { checkShopifyCredentials } from '@/lib/services/shopify-credentials'
import type { AuthMethodSummary } from '@/lib/services/types'
import type { AddVaultMcpInput, EditVaultMcpInput, VaultAddResult, VaultCatalogApp } from '@/lib/vault/types'
import { emptyVaultEntry } from '@/lib/vault/empty-entry'
import { VAULT_METHOD_KINDS, compileIntoVault } from '@/lib/vault/install'
import { sameMcpHost } from '@/lib/vault/mcp-target'
import { vaultServerName } from '@/lib/vault/server-name'
import { assertCanAdd, assertCanChangeItem, assertManagesCoworker, readItem, recordVaultAdded, requireManageShared, rethrowConflict, vaultContext } from './vault.service'
import { catalogRows, type CatalogRow } from './catalog-rows.service'
import { hiddenSlugsOf } from './service-editions.service'
import { loadManifest, loadWorkspaceManifest, toAuthMethodSummaries } from './services.service'
import { assertSignInConfigured } from './vault-sign-in.service'
import { composioProjectOf } from '@/lib/composio/project'
import { type Edition, manifestForEdition, workspaceEdition } from '@/lib/services/editions'
import { assertAppActivated, lockedSlugs } from '@/lib/services/team-activation'
import { refuseMaskedKey, testConnection } from './connection-test.service'
import { readAgentVariables } from '@/lib/services/agent-variables.server'
import type { EngineConnection } from '@/lib/engine/types'
import { supportsVaultApi, supportsVaultFromAgentKeys, supportsVaultKeepScheme, supportsVaultOAuthClient } from '@/lib/engine/client'
import { AppError } from '@/lib/i18n/action-error'

export type AddVaultServiceInput = {
    slug: string
    values?: Record<string, string>
    authMethodId?: string
    // The hub's ids of the coworkers to attach it to; none leaves it in the Vault for later.
    agentIds?: string[]
}

function resultOf(item: VaultItemSummary, manifestMethods: AuthMethodSummary[], test: ConnectionTest | null = null): VaultAddResult {
    if (item.status === 'needs_config') return { status: 'needs_config', item, authMethods: manifestMethods, authMethodId: item.authMethodId ?? '' }
    if (item.status === 'needs_auth' && item.oauth) return { status: 'needs_auth', item, oauth: item.oauth }
    if (item.status === 'needs_auth' && item.managed) return { status: 'needs_auth', item, managed: { provider: item.managed.provider, serverName: item.managed.serverName } }
    if (item.status === 'needs_auth' && item.composio) return { status: 'needs_auth', item, composio: { toolkit: item.composio.toolkit, serverName: item.composio.serverName } }
    return { status: 'installed', item, ...(test ? { test } : {}) }
}

const typedKey = (method: AuthMethod, values: Record<string, string>) => method.kind === 'key' && method.inputs.some(input => input.secret && values[input.key]?.trim())

// The key just stored in an entry, dialed with the entry's own variables before any coworker draws
// on it. `undo` takes back what the call stored when the app refuses it.
async function testVaultEntry(conn: EngineConnection, name: string, item: VaultItemSummary, custom: boolean, { undo, waitForSignIn }: Pick<Parameters<typeof testConnection>[0], 'undo' | 'waitForSignIn'>): Promise<ConnectionTest | null> {
    const servers = item.mcpServers.filter(server => server.url).map(server => ({ name: server.name, url: server.url }))
    return testConnection({
        name,
        custom,
        servers,
        waitForSignIn,
        probe: () =>
            getVaultItemMcpStatuses(
                conn,
                item.id,
                servers.map(server => server.name),
            ),
        undo,
    })
}

// A catalog app added from the Vault itself: compiled once, signed in once, then attached to the
// coworkers picked. A second account of an app that takes several gets its own instance, so both can
// sit on one coworker; any other app can be added twice, for different coworkers.
export async function addVaultService(input: AddVaultServiceInput, actor?: Actor): Promise<VaultAddResult> {
    const ctx = await vaultContext(actor)
    await assertCanAdd(ctx.actor)
    const coworkers = await Promise.all((input.agentIds ?? []).map(id => assertManagesCoworker(ctx, id)))
    const manifest = await loadWorkspaceManifest(input.slug, ctx.actor.workspaceId)
    if (!manifest) throw new Error(`Service not found: ${input.slug}`)
    await assertAppActivated(ctx.actor.workspaceId, manifest.slug)
    const method = getMethod(manifest, input.authMethodId)
    if (!VAULT_METHOD_KINDS.has(method.kind)) throw new AccessDeniedError('vaultMethodUnsupported')
    assertSignInConfigured(manifest, method, await composioProjectOf(ctx.actor.workspaceId))

    const sameApp = (await listVaultItems(ctx.conn)).filter(item => item.slug === manifest.slug)
    const instance = sameApp.length > 0 ? nextServiceInstance(manifest, sameApp) : null
    const createdBy = signerIdOf(ctx.actor)
    const values = input.values ?? {}

    let item: VaultItemSummary
    let test: ConnectionTest | null = null
    if (method.kind === 'key') refuseMaskedKey(manifest.name, method.inputs.filter(input => input.secret).map(input => values[input.key]))
    if (missingRequiredInputs(method, values).length > 0) {
        item = await createVaultItem(ctx.conn, {
            kind: 'service',
            slug: manifest.slug,
            name: manifest.name,
            status: 'needs_config',
            authMethodId: method.id,
            ...(instance ? { instanceId: instance.instanceId, label: instance.label } : {}),
            createdBy,
        })
    } else {
        const checked = await checkFileCredentials(manifest, method, await checkShopifyCredentials(manifest.slug, method.id, values), async () => ctx.conn)
        const compiled = (await rethrowConflict(ctx, () => compileIntoVault({ conn: ctx.conn, manifest, values: checked, authMethodId: method.id, instance: instance ?? undefined, createdBy }))).item
        item = compiled
        if (typedKey(method, checked))
            test = await testVaultEntry(ctx.conn, manifest.name, compiled, false, {
                undo: async () => {
                    await deleteVaultItem(ctx.conn, compiled.id)
                },
            })
    }
    for (const coworker of coworkers) item = await rethrowConflict(ctx, () => attachVaultItem(ctx.conn, item.id, coworker.engineAgentId))
    recordVaultAdded(ctx, item)
    return resultOf(item, toAuthMethodSummaries(manifest), test)
}

// The apps picked at the phone's onboarding, filed in the Vault "to connect": added without a key nor a
// sign-in, held by no coworker, waiting for one to need them. An app the Vault already holds is left as
// it is; one that cannot be added (gone from the catalog, a sign-in this install lacks) is skipped.
export async function addPickedAppsToVault(slugs: readonly string[], actor?: Actor): Promise<string[]> {
    if (slugs.length === 0) return []
    const ctx = await vaultContext(actor)
    const held = new Set((await listVaultItems(ctx.conn)).flatMap(item => (item.slug ? [item.slug] : [])))
    const added: string[] = []
    for (const slug of new Set(slugs)) {
        if (held.has(slug)) continue
        try {
            await addVaultService({ slug }, ctx.actor)
            added.push(slug)
        } catch (err) {
            console.error(`[vault] ${slug} picked at the onboarding was not filed in the Vault`, err instanceof Error ? err.message : err)
        }
    }
    return added
}

// The install form of an entry submitted again: new values, another sign-in method. It changes the
// entry for every coworker using it.
export async function reconfigureVaultService(itemId: string, values: Record<string, string>, authMethodId: string | undefined, actor?: Actor): Promise<VaultAddResult> {
    const ctx = await vaultContext(actor)
    const current = await readItem(ctx, itemId)
    await assertCanChangeItem(ctx.actor, current, ctx)
    if (!current.slug) throw new Error('Only a catalog app is configured through its install form')
    const manifest = await loadManifest(current.slug)
    if (!manifest) throw new Error(`Service not found: ${current.slug}`)
    await assertAppActivated(ctx.actor.workspaceId, manifest.slug)
    const method = getMethod(manifest, authMethodId ?? current.authMethodId)
    if (!VAULT_METHOD_KINDS.has(method.kind)) throw new AccessDeniedError('vaultMethodUnsupported')
    if (missingRequiredInputs(method, values).length > 0) return { status: 'needs_config', item: current, authMethods: toAuthMethodSummaries(manifest), authMethodId: method.id }
    if (method.kind === 'key') refuseMaskedKey(manifest.name, method.inputs.filter(input => input.secret).map(input => values[input.key]))
    const checked = await checkFileCredentials(manifest, method, await checkShopifyCredentials(manifest.slug, method.id, values), async () => ctx.conn)
    const instance = current.instanceId ? { key: `${current.slug}@${current.instanceId}`, instanceId: current.instanceId, label: current.label } : undefined
    const { item } = await rethrowConflict(ctx, () => compileIntoVault({ conn: ctx.conn, manifest, values: checked, authMethodId: method.id, instance, itemId }))
    const test = typedKey(method, checked) ? await testVaultEntry(ctx.conn, manifest.name, item, false, { undo: async () => { await emptyVaultEntry(ctx.conn, item) } }) : null
    return resultOf(item, toAuthMethodSummaries(manifest), test)
}

// The catalog as the Vault offers it: no coworker to read installs from, and only the sign-in methods
// the Vault holds, plus the paid apps the plan sells.
function toVaultCatalogApps(rows: CatalogRow[], paidApps: Set<AppSlug>, edition: Edition, locked: ReadonlySet<string>): VaultCatalogApp[] {
    return rows.flatMap((row): VaultCatalogApp[] => {
        const manifest = row.manifest && manifestForEdition(row.manifest, edition)
        if (!manifest) return []
        const app = { slug: row.slug, name: row.name, icon: row.icon, category: row.category, summary: row.summary, multiInstance: takesSeveralAccounts(manifest), thirdParty: goesThroughThirdParty(manifest.authMethods) }
        const paidApp = manifest.authMethods.map(method => appTarget(method)?.appSlug).find(isAppSlug)
        if (paidApp) return paidApps.has(paidApp) ? [{ ...app, authMethods: [], paidApp }] : []
        const authMethods = toAuthMethodSummaries(manifest).filter(method => VAULT_METHOD_KINDS.has(method.kind))
        if (authMethods.length === 0) return []
        const usagePrice = catalogUsagePrice(manifest)
        return [{ ...app, authMethods, ...(usagePrice ? { usagePrice } : {}), ...(locked.has(row.slug) ? { needsTeamActivation: true } : {}) }]
    })
}

// `connects`: the paid apps the caller has a screen for, all of them on the web. One it cannot connect
// is left out, and the app it replaced is offered in its place.
export async function vaultCatalog(workspaceId: number, { query, connects = () => true }: { query?: string; connects?: (app: AppSlug) => boolean } = {}): Promise<VaultCatalogApp[]> {
    const text = sanitizeIlike(query ?? '').toLowerCase()
    const connectsService = (slug: string) => {
        const app = appOfService(slug)
        return !isAppSlug(app) || connects(app)
    }
    const [catalog, flags, hidden, edition, locked] = await Promise.all([catalogRows(), paidAppFlags(), hiddenSlugsOf(workspaceId, replacement => !connectsService(replacement)), workspaceEdition(workspaceId), lockedSlugs(workspaceId)])
    const rows = catalog.filter(row => !hidden.includes(row.slug))
    const paidApps = APP_SLUGS.filter(slug => flags[slug] && connects(slug))
    if (text) return toVaultCatalogApps(rows.filter(row => row.name.toLowerCase().includes(text) || row.slug.includes(text)), new Set(paidApps), edition, locked)
    // Browsed without a query, the paid apps come first, ahead of the catalog by name.
    const pinned = new Set<string>(paidApps.map(slug => appInfo(slug).serviceSlug))
    return toVaultCatalogApps([...rows.filter(row => pinned.has(row.slug)), ...rows.filter(row => !pinned.has(row.slug))], new Set(paidApps), edition, locked)
}

// The apps of the catalog sold per call on the Rerun credit (X), listed beside the paid apps. None
// where nothing is sold, or where the organization closed the credit.
export async function creditSoldApps(workspaceId: number): Promise<VaultCatalogApp[]> {
    const slugs = creditSoldServiceSlugs()
    if (slugs.length === 0) return []
    const [rows, edition, closed, locked] = await Promise.all([catalogRows(), workspaceEdition(workspaceId), closedCreditApps(workspaceId), lockedSlugs(workspaceId)])
    if (closed.length > 0) return []
    return toVaultCatalogApps(rows.filter(row => slugs.includes(row.slug)), new Set(), edition, locked).filter(app => app.usagePrice)
}

export type AddVaultSecretInput = { name: string; key: string; value: string; agentIds?: string[] }

// A free secret: one variable, read by the attached coworkers in their shell. Its value is never
// shown again.
export async function addVaultSecret(input: AddVaultSecretInput, actor?: Actor): Promise<VaultItemSummary> {
    return addVaultSecrets({ name: input.name, env: { [input.key.trim()]: input.value }, agentIds: input.agentIds }, actor)
}

async function addVaultSecrets(input: { name: string; env: Record<string, string>; agentIds?: string[]; sharedWithAll?: boolean }, actor?: Actor): Promise<VaultItemSummary> {
    const ctx = await vaultContext(actor)
    await assertCanAdd(ctx.actor)
    if (input.sharedWithAll) requireManageShared(ctx.actor)
    const coworkers = await Promise.all((input.agentIds ?? []).map(id => assertManagesCoworker(ctx, id)))
    const createdBy = signerIdOf(ctx.actor)
    const item = await rethrowConflict(ctx, () =>
        createVaultItem(ctx.conn, {
            kind: 'secret',
            name: input.name,
            env: input.env,
            agentIds: coworkers.map(c => c.engineAgentId),
            ...(input.sharedWithAll ? { sharedWithAll: true } : {}),
            createdBy,
        }),
    )
    recordVaultAdded(ctx, item)
    return item
}

// The first `VAULT_<NAME>` no entry of the Vault holds a variable under, so two APIs of one name never
// clash on a coworker holding both.
function freeVariablePrefix(name: string, taken: Set<string>): string {
    const base = trimEndMatching(entryVariable(name, ''), /_/).slice(0, 100)
    for (let n = 1; ; n++) {
        const prefix = n === 1 ? base : `${base}_${n}`
        if (![...taken].some(key => key.startsWith(`${prefix}_`))) return prefix
    }
}

function apiAuthOf(auth: AddVaultApiInputView['auth'], prefix: string): { auth: VaultApiAuth; env: Record<string, string> } {
    if (auth.mode === 'basic') {
        // Only what was typed: a key given as the username alone leaves no empty password behind.
        const env = Object.fromEntries([[`${prefix}_USERNAME`, auth.username], [`${prefix}_PASSWORD`, auth.password]].filter(([, value]) => value !== ''))
        return { auth: { scheme: 'basic', usernameVar: `${prefix}_USERNAME`, passwordVar: `${prefix}_PASSWORD` }, env }
    }
    if (auth.mode === 'bearer') return { auth: { scheme: 'bearer', tokenVar: `${prefix}_TOKEN` }, env: { [`${prefix}_TOKEN`]: auth.token } }
    return { auth: { scheme: 'none' }, env: {} }
}

// An API the attached coworkers call with `api_request`: the box adds its credentials to each request
// and never hands them to a shell. A box without `vault.api` would drop the API and put them there.
export async function addVaultApi(input: AddVaultApiInputView, actor?: Actor): Promise<VaultItemSummary> {
    const ctx = await vaultContext(actor)
    await assertCanAdd(ctx.actor)
    if (!(await supportsVaultApi(ctx.conn))) throw new AppError('vaultApiUnsupported')
    const coworkers = await Promise.all((input.agentIds ?? []).map(id => assertManagesCoworker(ctx, id)))
    const taken = new Set((await listVaultItems(ctx.conn)).flatMap(item => item.envKeys))
    const { auth, env } = apiAuthOf(input.auth, freeVariablePrefix(input.name, taken))
    const item = await rethrowConflict(ctx, () =>
        createVaultItem(ctx.conn, {
            kind: 'secret',
            name: input.name,
            env,
            api: { baseUrl: input.baseUrl, methods: input.methods, auth },
            agentIds: coworkers.map(c => c.engineAgentId),
            createdBy: signerIdOf(ctx.actor),
        }),
    )
    recordVaultAdded(ctx, item)
    return item
}

// A secret's new values from its page (RER-1640): only the variables it already holds, never another
// kind of entry. A secret has no server, so its values are kept as typed.
export async function replaceSecretValues(entryId: string, values: Record<string, string>, actor?: Actor): Promise<VaultItemSummary> {
    const ctx = await vaultContext(actor)
    const current = await getVaultItem(ctx.conn, entryId)
    await assertCanChangeItem(ctx.actor, current, ctx)
    if (current.kind !== 'secret' || !Object.keys(values).every(key => current.envKeys.includes(key))) throw new AccessDeniedError('vaultKeysUnknown')
    await rethrowConflict(ctx, () => updateVaultItemEnv(ctx.conn, entryId, { set: values }))
    return getVaultItem(ctx.conn, entryId)
}

// The model never reads the names of an entry's variables, so a key it asks to replace is matched by
// name when the entry has it, or taken as the one key of an entry that holds a single one. A custom
// server started by command whose keys were given as named (none of them behind a ${VAR} of its
// server) takes each variable under its name, the one its package reads (RER-1191).
async function replaceVaultKeys(entryId: string, values: Record<string, string>, actor: Actor): Promise<VaultItemSummary> {
    const ctx = await vaultContext(actor)
    const current = await readItem(ctx, entryId)
    await assertCanChangeItem(ctx.actor, current, ctx)
    if (current.kind === 'service') throw new AccessDeniedError('vaultKeysUnknown')
    const keys = Object.keys(values)
    const byCommand = current.kind === 'mcp' && current.mcpServers.some(server => server.command)
    const asNamed = byCommand && !current.mcpServers.flatMap(referencedVariables).some(key => current.envKeys.includes(key))
    const known = asNamed || keys.every(key => current.envKeys.includes(key))
    const single = !known && keys.length === 1 && current.envKeys.length === 1
    if (!known && !single) throw new AccessDeniedError('vaultKeysUnknown')
    const set = single ? { [current.envKeys[0]]: values[keys[0]] } : values
    const inAddress = new Set(current.mcpServers.flatMap(server => (server.url ? mcpPlaceholderNames(server.url) : [])))
    const wholeAuthorization = current.mcpServers.flatMap(wholeAuthorizationVariables).filter(key => key in set)
    const keepScheme = wholeAuthorization.length > 0 && (await supportsVaultKeepScheme(ctx.conn))
    const stored = (key: string, value: string) => (inAddress.has(key) ? encodeURIComponent(value) : !wholeAuthorization.includes(key) ? value : keepScheme ? value.trim() : withAuthScheme(value))
    const env = Object.fromEntries(Object.entries(set).map(([key, value]) => [key, stored(key, value)]))
    await rethrowConflict(ctx, () => updateVaultItemEnv(ctx.conn, entryId, { set: env, ...(keepScheme ? { keepScheme: wholeAuthorization } : {}) }))
    return getVaultItem(ctx.conn, entryId)
}

// An `Authorization: ${VAR}` header keeps its scheme inside the variable (`Bearer tk_…`, `Token tk_…`,
// or none for a server that reads a bare key), and the hub never reads it back: the box puts the old
// scheme on a key pasted bare. An older box gets `Bearer ` from the hub instead, wrong only for a
// server that reads a bare key, whose header is then edited on the Vault page.
function wholeAuthorizationVariables(server: { headers: Record<string, string> }): string[] {
    return Object.entries(server.headers).flatMap(([name, value]) => {
        const [variable] = mcpPlaceholderNames(value)
        return name.toLowerCase() === 'authorization' && variable && value === `\${${variable}}` ? [variable] : []
    })
}

function withAuthScheme(value: string): string {
    const key = value.trim()
    return /^\S+$/.test(key) ? `Bearer ${key}` : key
}

// What the Chief of Staff's form typed, sent where it asked, with the rights of the person who typed
// it: the keys of an entry replaced, a custom MCP server whose headers or address they fill, or a new
// secret.
// The share goes in with the creation, never after it: a refusal leaves the form answerable, so an
// entry already kept would come back as a duplicate on the next try.
export async function saveSecretsToVault(target: SecretVaultTarget, values: Record<string, string>, actor: Actor): Promise<VaultItemSummary> {
    if (target.entryId) return replaceVaultKeys(target.entryId, values, actor)
    const { agentIds, sharedWithAll, mcpServer: server } = target
    const filled = server ? [...server.headers, ...(server.params ?? [])].map(place => place.key) : []
    if (server && (filled.some(key => !values[key]) || Object.keys(values).some(key => !filled.includes(key)))) throw new AccessDeniedError('vaultHeaderValueMissing')
    if (!server) return addVaultSecrets({ name: target.name ?? Object.keys(values).join(', '), env: values, agentIds, sharedWithAll }, actor)
    const headers = server.headers.map(({ header, key, prefix }) => ({ name: header, value: prefix ? `${prefix.trim()} ${values[key]}` : values[key] }))
    const query = (server.params ?? []).map(({ param, key }) => ({ name: param, value: values[key] }))
    return addVaultMcp({ name: target.name ?? 'MCP server', url: server.url, headers, query, agentIds, sharedWithAll }, actor)
}

export type MoveVariablesToVaultInput = { keys: string[]; fromAgentId?: string; name: string; agentIds?: string[]; sharedWithAll?: boolean }

// A key already given to one coworker, the Chief of Staff by default, becomes a secret of the Vault the
// coworkers named draw on. The box moves the value itself: the hub only ever names the variables. It
// leaves the coworker it came from, which takes the right to change that coworker's variables, as on the
// web, on top of the right to lend to the ones it goes to.
export async function moveVariablesToVault(input: MoveVariablesToVaultInput, actor?: Actor): Promise<VaultItemSummary> {
    const ctx = await vaultContext(actor)
    await assertCanAdd(ctx.actor)
    if (input.sharedWithAll) requireManageShared(ctx.actor)
    const source = await assertManagesCoworker(ctx, input.fromAgentId ?? FOREMAN_AGENT_ID)
    if (source.id !== FOREMAN_AGENT_ID) await assertPermissionOnAgent(source.id, 'coworkers.edit', ctx.actor)
    const coworkers = await Promise.all((input.agentIds ?? []).map(id => assertManagesCoworker(ctx, id)))
    if (!(await supportsVaultFromAgentKeys(ctx.conn))) throw new AppError('dataNeedsEngineUpdate')
    await refuseVariablesStillRead(ctx.conn, source, input.keys)
    const item = await rethrowConflict(ctx, () =>
        moveAgentKeysToVault(ctx.conn, {
            agentId: source.engineAgentId,
            keys: input.keys,
            name: input.name,
            agentIds: coworkers.map(c => c.engineAgentId),
            ...(input.sharedWithAll ? { sharedWithAll: true } : {}),
            createdBy: signerIdOf(ctx.actor),
        }),
    )
    recordVaultAdded(ctx, item)
    return item
}

// An app or an MCP server of the coworker's own reads its keys only from the coworker's own variables,
// never from the Vault: a key one of them reads stays where it is, or it would cut them off.
async function refuseVariablesStillRead(conn: EngineConnection, source: { engineAgentId: string; name: string }, keys: string[]): Promise<void> {
    const read = (await readAgentVariables(conn, source.engineAgentId)).filter(variable => keys.includes(variable.name) && variable.usedBy.length > 0)
    if (read.length === 0) return
    const readers = read.map(variable => `${variable.name} is read by ${variable.usedBy.join(', ')}`).join('; ')
    throw new Error(`${readers}, on ${source.name}, which reads only its own variables, never the Vault: moving it would cut them off. Leave it where it is and tell the user why.`)
}

function entryVariable(server: string, key: string): string {
    return `VAULT_${server}_${key}`.toUpperCase().replace(/[^A-Z0-9_]/g, '_').slice(0, 120)
}

// Appended as text: `URL.searchParams` would encode the `${…}` the engine resolves.
function withQueryRefs(url: string, refs: Record<string, string>): string {
    const pairs = Object.entries(refs).map(([name, ref]) => `${encodeURIComponent(name)}=${ref}`)
    if (pairs.length === 0) return url
    const hash = url.indexOf('#')
    const [base, fragment] = hash === -1 ? [url, ''] : [url.slice(0, hash), url.slice(hash)]
    return `${base}${base.includes('?') ? (base.endsWith('?') || base.endsWith('&') ? '' : '&') : '?'}${pairs.join('&')}${fragment}`
}

// A server that carries its own key, in a header or in its address, is never offered a browser
// sign-in: a 401 from it is that key refused.
function signInUrlOf(url: string | undefined, headers: Record<string, string>): string | null {
    if (!url || Object.keys(headers).length > 0 || mcpPlaceholderNames(url).length > 0) return null
    return url
}

// A custom MCP server: its secret headers go to the entry's `.env`, and a remote one with no key of
// its own is offered a browser sign-in. One that turns a call without a token away starts signed out,
// so the Vault asks for that sign-in instead of calling it connected.
export async function addVaultMcp(input: AddVaultMcpInput, actor?: Actor): Promise<VaultItemSummary> {
    return (await addTestedVaultMcp(input, actor)).item
}

// A remote server is dialed once created, unless it waits on a browser sign-in: an address nobody
// answers at or a header it refuses takes the entry back, so nothing broken looks connected.
export async function addTestedVaultMcp(input: AddVaultMcpInput, actor?: Actor): Promise<{ item: VaultItemSummary; test: ConnectionTest | null }> {
    const ctx = await vaultContext(actor)
    await assertCanAdd(ctx.actor)
    if (input.sharedWithAll) requireManageShared(ctx.actor)
    const coworkers = await Promise.all((input.agentIds ?? []).map(id => assertManagesCoworker(ctx, id)))
    const url = input.url?.trim()
    const command = input.command?.trim()
    if (!url === !command) throw new AccessDeniedError('vaultMcpTarget')
    const serverName = vaultServerName(input.name)
    const env: Record<string, string> = {}
    const toVariables = (pairs: Array<{ name: string; value: string }> = []) => {
        const refs: Record<string, string> = {}
        for (const { name, value } of pairs) {
            if (!name.trim() || !value) continue
            const variable = entryVariable(serverName, name)
            env[variable] = value
            refs[name.trim()] = `\${${variable}}`
        }
        return refs
    }
    const headers = toVariables(input.headers)
    const serverEnv = toVariables(input.env)
    // The engine puts a variable into the address as it is: a key of the address is kept encoded.
    const address = url ? withQueryRefs(url, toVariables((input.query ?? []).map(({ name, value }) => ({ name, value: encodeURIComponent(value) })))) : undefined
    const server = { name: serverName, ...(address ? { url: address, ...(input.transport ? { transport: input.transport } : {}) } : { command, args: input.args ?? [], ...(input.runsOn ? { runsOn: input.runsOn } : {}) }), headers, ...(Object.keys(serverEnv).length > 0 ? { env: serverEnv } : {}) }
    // Only a header has to fit what fetch can send; a variable of a command may hold any character.
    if (url) refuseMaskedKey(input.name, [...(input.headers ?? []), ...(input.query ?? [])].map(pair => pair.value))
    const signInUrl = signInUrlOf(address, headers)
    const oauthClient = signInUrl ? await ownOAuthClient(ctx.conn, serverName, input.oauthClient, env) : undefined
    const signInFirst = oauthClient ? true : signInUrl ? await asksForSignIn(signInUrl) : false
    const createdBy = signerIdOf(ctx.actor)
    let item = await rethrowConflict(ctx, () =>
        createVaultItem(ctx.conn, {
            kind: 'mcp',
            name: input.name,
            mcpServers: [server],
            ...(signInUrl ? { oauth: { serverName, url: signInUrl, ...(oauthClient ? { client: oauthClient } : {}) } } : {}),
            ...(signInFirst ? { status: 'needs_auth' as const } : {}),
            env,
            agentIds: coworkers.map(c => c.engineAgentId),
            ...(input.sharedWithAll ? { sharedWithAll: true } : {}),
            createdBy,
        }),
    )
    // A server the test turns away is taken back and throws: only one kept is logged.
    const created = item
    const test =
        !url || signInFirst
            ? null
            : await testVaultEntry(ctx.conn, input.name, item, true, {
                  undo: async () => {
                      await deleteVaultItem(ctx.conn, created.id)
                  },
                  // Called without a key, the server wants one: it waits on the sign-in offered.
                  ...(signInUrl ? { waitForSignIn: async () => void (item = await patchVaultItem(ctx.conn, created.id, { status: 'needs_auth' })) } : {}),
              })
    recordVaultAdded(ctx, item)
    return { item, test }
}

// The person's own OAuth app, its secret written among the entry's variables. Only a box that keeps it:
// an older one would drop it from `item.json` and the sign-in would fall back on registering a client.
async function ownOAuthClient(conn: EngineConnection, serverName: string, client: AddVaultMcpInput['oauthClient'], env: Record<string, string>) {
    const clientId = client?.clientId.trim()
    if (!client || !clientId) return undefined
    if (!(await supportsVaultOAuthClient(conn))) throw new AppError('vaultOAuthClientUnsupported')
    const clientSecret = client.clientSecret?.trim()
    if (!clientSecret) return { clientId, tokenAuthMethod: client.tokenAuthMethod }
    const secretVar = entryVariable(serverName, 'OAUTH_CLIENT_SECRET')
    env[secretVar] = clientSecret
    return { clientId, tokenAuthMethod: client.tokenAuthMethod, secretVar }
}

type McpServerOf = VaultItemSummary['mcpServers'][number]

const referencedVariables = (server: Pick<McpServerOf, 'headers' | 'env' | 'url'>) => [...(server.url ? [server.url] : []), ...Object.values(server.headers), ...Object.values(server.env)].flatMap(mcpPlaceholderNames)

function freeVariable(base: string, taken: Set<string>): string {
    if (!taken.has(base)) return base
    for (let n = 2; ; n++) if (!taken.has(`${base}_${n}`)) return `${base}_${n}`
}

// As written: `${file:VAR}` is another reading of VAR than `${VAR}`.
const placeholdersOf = (value = ''): string[] => value.match(MCP_PLACEHOLDER) ?? []

const sameRecord = (a: Record<string, string>, b: Record<string, string>) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort())

// The custom MCP server of an entry changed in place: its coworkers stay, and so does its server name,
// so their tools keep theirs. A value left empty keeps the one stored, a new one goes to a variable of
// its own until the change holds. What the entry holds was typed for its host: at another one, every
// value is typed again, and an address reads no stored variable it did not already read. A new address
// never gets the old sign-in's token, and a change the test turns away gives the entry back as it was,
// signed out if that token is gone.
export async function editVaultMcp(itemId: string, input: EditVaultMcpInput, actor?: Actor): Promise<{ item: VaultItemSummary; test: ConnectionTest | null }> {
    const ctx = await vaultContext(actor)
    const current = await readItem(ctx, itemId)
    await assertCanChangeItem(ctx.actor, current, ctx)
    const [server] = current.mcpServers
    if (current.kind !== 'mcp' || current.mcpServers.length !== 1) throw new Error('Only the server of a custom MCP entry is edited')
    const name = input.name.trim()
    if (!name) throw new Error('An MCP server needs a name')
    if (name.length > VAULT_ENTRY_NAME_MAX) throw new Error(`An entry name holds at most ${VAULT_ENTRY_NAME_MAX} characters`)
    const url = input.url?.trim()
    const command = input.command?.trim()
    if (!url === !command) throw new AccessDeniedError('vaultMcpTarget')
    if (url) refuseMaskedKey(name, (input.headers ?? []).map(pair => pair.value))
    const args = input.args ?? []
    const moved = !sameMcpHost(url, server.url)
    const namesStored = (value: string) => mcpPlaceholderNames(value).some(variable => current.envKeys.includes(variable))
    if (moved ? [url ?? '', command ?? '', ...args].some(namesStored) : placeholdersOf(url).some(ref => namesStored(ref) && !placeholdersOf(server.url).includes(ref))) throw new AccessDeniedError('vaultHeaderValueMissing')

    const taken = new Set([...current.envKeys, ...mcpPlaceholderNames(url ?? '')])
    const written: Record<string, string> = {}
    const toRefs = (pairs: Array<{ name: string; value: string }> = [], stored: Record<string, string>) => {
        const refs: Record<string, string> = {}
        for (const pair of pairs) {
            const key = pair.name.trim()
            if (!key) continue
            if (!pair.value) {
                if (stored[key] === undefined) continue
                if (moved) throw new AccessDeniedError('vaultHeaderValueMissing')
                refs[key] = stored[key]
                continue
            }
            const variable = freeVariable(entryVariable(server.name, key), taken)
            taken.add(variable)
            written[variable] = pair.value
            refs[key] = `\${${variable}}`
        }
        return refs
    }
    const headers = toRefs(input.headers, server.headers)
    const env = toRefs(input.env, server.env)
    const runsOn = url ? undefined : input.runsOn === undefined ? server.runsOn : (input.runsOn ?? undefined)
    const sameTarget = url ? url === server.url : command === server.command && JSON.stringify(args) === JSON.stringify(server.args) && runsOn === server.runsOn
    const transport = input.transport ?? (url === server.url ? server.transport : undefined)
    const next = { name: server.name, ...(url ? { url, ...(transport ? { transport } : {}), args: [] } : { command, args, ...(runsOn ? { runsOn } : {}) }), headers, env, ...(server.askBeforeWriting === undefined ? {} : { askBeforeWriting: server.askBeforeWriting }) }

    if (sameTarget && sameRecord(headers, server.headers) && sameRecord(env, server.env)) return { item: await patchVaultItem(ctx.conn, itemId, { name }), test: null }

    const signInUrl = signInUrlOf(url, headers)
    const keepsToken = !!signInUrl && signInUrl === current.oauth?.url
    const signInFirst = signInUrl && !keepsToken ? await asksForSignIn(signInUrl) : false
    const dropsToken = !keepsToken && current.tokens.includes(server.name)
    if (dropsToken) await deleteVaultToken(ctx.conn, itemId, server.name)
    // A command starts with every variable of its entry: those of the address go before it is written,
    // even if the box then refuses it and they have to be typed again.
    const former = moved && !url ? current.envKeys : []
    if (Object.keys(written).length > 0 || former.length > 0) await updateVaultItemEnv(ctx.conn, itemId, { set: written, ...(former.length > 0 ? { remove: former } : {}) })
    // The person's own OAuth app stays with the entry on its host: the edit form does not show it.
    const oauth = signInUrl ? (keepsToken ? current.oauth : { serverName: server.name, url: signInUrl, ...(current.oauth?.client && !moved ? { client: current.oauth.client } : {}) }) : null
    const status = keepsToken ? current.status : signInFirst ? 'needs_auth' : 'active'
    // The entry as it was, its last verdict included: the patch to `active` cleared it. A token
    // already forgot leaves it signed out, lost from the moment the box recorded.
    const restore = async () => {
        await patchVaultItem(ctx.conn, itemId, { name: current.name, mcpServers: current.mcpServers, oauth: current.oauth ?? null, status: dropsToken ? 'needs_auth' : current.status })
        if (Object.keys(written).length > 0) await updateVaultItemEnv(ctx.conn, itemId, { remove: Object.keys(written) })
        if (current.health) {
            const { testedAt, passedAt, toolCount, tools, problem, error, host, lostAt } = current.health
            await putVaultItemHealth(ctx.conn, itemId, { testedAt, passedAt, toolCount, tools: tools ?? null, problem, error: error ?? null, host, ...(dropsToken ? {} : { lostAt }) })
        }
    }
    const item = await rethrowConflict(ctx, () => patchVaultItem(ctx.conn, itemId, { name, mcpServers: [next], oauth, status })).catch(err => {
        bestEffort(restore(), 'vault: restore an MCP edit', { itemId })
        throw err
    })

    let edited = item
    const test =
        !url || signInFirst
            ? null
            : await testVaultEntry(ctx.conn, name, item, true, {
                  undo: restore,
                  ...(signInUrl && !keepsToken ? { waitForSignIn: async () => void (edited = await patchVaultItem(ctx.conn, itemId, { status: 'needs_auth' })) } : {}),
              })
    const stillUsed = new Set(referencedVariables({ url, headers, env }))
    // The secret of the person's own OAuth app goes with the sign-in it was for.
    const ownClientSecret = oauth ? undefined : current.oauth?.client?.secretVar
    const unused = moved ? (url ? current.envKeys : []) : [...referencedVariables(server).filter(variable => !stillUsed.has(variable)), ...(ownClientSecret ? [ownClientSecret] : [])]
    if (unused.length > 0) await updateVaultItemEnv(ctx.conn, itemId, { remove: unused })
    return { item: edited, test }
}
