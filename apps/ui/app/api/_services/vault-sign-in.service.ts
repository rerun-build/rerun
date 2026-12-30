import 'server-only'

import { type VaultItemSummary, type VaultSkill, vaultAccountLabel } from '@rerun/contracts'

import { requireWorkspaceActor } from '@/app/api/_auth/access'
import { ComposioApiError, type ComposioConnectedAccount, type ComposioProject, authConfigIdFor, composioConfigured, initiateConnectedAccount } from '@/lib/composio/client'
import { assertConnectedAccount, connectedAccountName } from '@/lib/composio/connected-account'
import { composioProjectOf, deleteConnectedAccountOf, findConnectedAccount } from '@/lib/composio/project'
import { COMPOSIO_COOKIE_PATH, COMPOSIO_COOKIE_PREFIX, type ComposioOAuthContext, composioCallbackUrl, createComposioState, encodeComposioContext } from '@/lib/composio/oauth'
import { getVaultItem, patchVaultItem, putVaultToken } from '@/lib/engine/vault-client'
import { AppError } from '@/lib/i18n/action-error'
import { MANAGED_COOKIE_PATH, MANAGED_COOKIE_PREFIX, type ManagedOAuthContext, type ManagedToken, buildManagedAuthorizeUrl, encodeManagedContext, managedCallbackUrl, managedTokenBundle } from '@/lib/managed/oauth'
import { createPkce } from '@/lib/oauth/pkce'
import { getManagedProvider } from '@/lib/managed/registry'
import type { ContextCookie } from '@/lib/oauth/context-cookie'
import type { AbandonedComposioAccount, AbandonedVaultAccount } from '@/lib/oauth/pending-grant'
import type { ManagedOAuthConfig } from '@/lib/managed/types'
import type { AuthMethod, ServiceManifest } from '@/lib/services/manifest'
import { signInAccountNames } from '@/lib/vault/account-name'
import { composioVaultUserId, revokeVaultComposioAccount } from '@/lib/vault/composio'
import { assertSignInOffered, type SignIn } from '@/lib/services/editions'
import { loadManifest } from './services.service'
import { accountSkills, assertCanAdd, readItem, recordVaultAdded, vaultContext, type VaultContext } from './vault.service'
import { closeVaultAlert } from './vault-alert.service'
import { findWorkspaceEngine } from './workspace-engine.service'

// The Composio and managed sign-ins of a Vault entry, which no coworker may hold yet. What an entry
// signs in to is read off the entry and the catalog, never off the caller.

export type VaultSignInStart = { url: string; cookie: ContextCookie }

type VaultComposioApp = { name: string; toolkit: string; authConfigId: string | undefined; serverName: string; project: ComposioProject }

async function vaultComposioApp(item: VaultItemSummary, project: ComposioProject): Promise<VaultComposioApp> {
    const manifest = item.slug && item.composio ? await loadManifest(item.slug) : null
    const target = manifest?.authMethods.find(method => method.kind === 'composio' && method.composio)?.composio
    if (!manifest || !target || !item.composio || target.toolkit !== item.composio.toolkit) throw new AppError('noProviderConnectionToSetUp', { key: item.name, provider: 'Composio' })
    return { name: manifest.name, toolkit: target.toolkit, authConfigId: authConfigIdFor(target, project), serverName: item.composio.serverName, project }
}

// A self-hosted install ships the catalog without Rerun Cloud's auth configs: each one is created in
// Composio and its id written on the service before the app can connect.
function configuredAuthConfig({ name, toolkit, authConfigId, project }: Pick<VaultComposioApp, 'name' | 'toolkit' | 'authConfigId' | 'project'>): string {
    if (!composioConfigured(project)) throw new AppError('composioNotConfigured')
    if (!authConfigId) throw new AppError('composioAuthConfigMissing', { name, toolkit })
    return authConfigId
}

function configuredProvider(providerId: string): { oauth: ManagedOAuthConfig; clientId: string } {
    const provider = getManagedProvider(providerId)
    if (!provider) throw new AppError('unknownOAuthProvider', { provider: providerId })
    const clientId = process.env[provider.oauth.clientIdEnv]
    if (!clientId) throw new AppError('providerNotConfigured', { provider: provider.label })
    return { oauth: provider.oauth, clientId }
}

// Refused before an entry is made for an app this install cannot sign in to.
export function assertSignInConfigured(manifest: Pick<ServiceManifest, 'name'>, method: AuthMethod, project: ComposioProject): void {
    if (method.composio) configuredAuthConfig({ name: manifest.name, toolkit: method.composio.toolkit, authConfigId: authConfigIdFor(method.composio, project), project })
    if (method.managed) configuredProvider(method.managed.provider)
}

function vaultSignInOf(item: VaultItemSummary): SignIn | null {
    if (item.composio) return { composio: true, app: item.slug ?? item.name }
    if (item.managed) return { managed: true, provider: getManagedProvider(item.managed.provider)?.label ?? item.managed.provider, app: item.slug ?? item.name }
    return item.oauth ? { mcpUrl: item.oauth.url, ownClient: item.oauth.client !== undefined } : null
}

export async function assertVaultSignInOffered(workspaceId: number, item: VaultItemSummary): Promise<void> {
    const signIn = vaultSignInOf(item)
    if (!signIn) throw new AppError('vaultEntryOtherServer')
    await assertSignInOffered(workspaceId, signIn)
}

export async function beginVaultComposio(req: Request, workspaceId: number, item: VaultItemSummary, mobileGrant?: string): Promise<VaultSignInStart> {
    const app = await vaultComposioApp(item, await composioProjectOf(workspaceId))
    await assertVaultSignInOffered(workspaceId, item)
    const authConfigId = configuredAuthConfig(app)
    const state = createComposioState()
    const userId = await composioVaultUserId(workspaceId, item)
    const { connectedAccountId, redirectUrl } = await initiateConnectedAccount(app.project, userId, authConfigId, composioCallbackUrl(req, state, { workspaceId, userId, authConfigId }))
    const ctx: ComposioOAuthContext = { agentId: '', key: item.id, toolkit: app.toolkit, serverName: app.serverName, connectedAccountId, vault: { itemId: item.id, workspaceId }, ...(mobileGrant ? { mobileGrant } : {}) }
    return { url: redirectUrl, cookie: { name: COMPOSIO_COOKIE_PREFIX + state, value: encodeComposioContext(ctx), path: COMPOSIO_COOKIE_PATH } }
}

export async function beginVaultManaged(req: Request, workspaceId: number, item: VaultItemSummary, mobileGrant?: string): Promise<VaultSignInStart> {
    if (!item.managed) throw new AppError('vaultEntryOtherServer')
    const { provider: providerId, serverName } = item.managed
    await assertVaultSignInOffered(workspaceId, item)
    const { oauth, clientId } = configuredProvider(providerId)
    const { verifier, challenge, state } = createPkce()
    const ctx: ManagedOAuthContext = { verifier, agentId: '', key: item.id, provider: providerId, serverName, redirectUri: managedCallbackUrl(req, providerId), vault: { itemId: item.id, workspaceId }, ...(mobileGrant ? { mobileGrant } : {}) }
    return { url: buildManagedAuthorizeUrl(oauth, clientId, ctx, challenge, state), cookie: { name: MANAGED_COOKIE_PREFIX + state, value: encodeManagedContext(ctx), path: MANAGED_COOKIE_PATH } }
}

// The member whose browser the web callback runs in, in the workspace the sign-in started in and
// still allowed to add to its Vault.
export async function vaultSignInContext(workspaceId: number): Promise<VaultContext> {
    const ctx = await vaultContext(await requireWorkspaceActor(workspaceId))
    await assertCanAdd(ctx.actor)
    return ctx
}

// The project the sign-in made the account in is the one asked: an agency workspace that just joined
// or left its organization still finds the account its sign-in started.
export async function assertVaultComposioAccount(ctx: VaultContext, itemId: string, connectedAccountId: string): Promise<{ item: VaultItemSummary; account: ComposioConnectedAccount; project: ComposioProject }> {
    const item = await readItem(ctx, itemId)
    const { project } = await findConnectedAccount(ctx.actor.workspaceId, connectedAccountId)
    const { authConfigId } = await vaultComposioApp(item, project)
    if (!authConfigId) throw new AppError('connectionMismatch')
    const userId = await composioVaultUserId(ctx.actor.workspaceId, item)
    const account = await assertConnectedAccount(project, connectedAccountId, { userId, authConfigId })
    return { item, account, project }
}

// The names a sign-in leaves on an entry, and its skills again when the name they quote changed.
async function signInNamesPatch(item: VaultItemSummary, reported: string | undefined, former: string | undefined): Promise<{ label?: string | null; customLabel?: null; skills?: VaultSkill[] }> {
    const names = signInAccountNames(item, reported, former)
    const next = { ...item, label: names.label === undefined ? item.label : (names.label ?? undefined), customLabel: names.customLabel === null ? undefined : item.customLabel }
    const renamed = names.customLabel === null || vaultAccountLabel(next) !== vaultAccountLabel(item)
    const skills = renamed && item.skills.length > 0 ? await accountSkills(next) : null
    return { ...names, ...(skills ? { skills } : {}) }
}

// The account it had goes once the new one is in: a tool call names the Composio user alone, and two
// accounts of one user would leave Composio to pick. Returns the name the entry is now known by.
export async function connectVaultComposio(ctx: VaultContext, itemId: string, connectedAccountId: string): Promise<string | undefined> {
    const { item, account, project } = await assertVaultComposioAccount(ctx, itemId, connectedAccountId)
    if (!item.composio) return undefined
    const { toolkit, serverName, userId, connectedAccountId: previous } = item.composio
    const accountLabel = await connectedAccountName(project, account)
    const connected = await patchVaultItem(ctx.conn, item.id, {
        status: 'active',
        composio: { toolkit, serverName, connectedAccountId, ...(userId ? { userId } : {}), ...(accountLabel ? { accountLabel } : {}) },
        ...(await signInNamesPatch(item, accountLabel, item.composio.accountLabel)),
    })
    await closeVaultAlert(ctx.actor.workspaceId, item)
    if (item.status !== 'active') recordVaultAdded(ctx, connected)
    if (previous && previous !== connectedAccountId) {
        await revokeVaultComposioAccount(ctx.actor.workspaceId, item).catch(err => console.warn(`[vault] former Composio account of entry ${item.id} left connected:`, err instanceof Error ? err.message : err))
    }
    return accountLabel
}

// The account a sign-in made and could not record: left there, Composio could pick it over the one the
// entry names. Its id is the hub's own, sealed or parked, never the box's. An entry that names it keeps
// it (a replayed callback), and one that cannot be read does not: it was never recorded, or the next
// tool call finds the entry signed out.
export async function discardVaultComposioAccount({ workspaceId, itemId, connectedAccountId }: AbandonedVaultAccount): Promise<void> {
    try {
        const engine = await findWorkspaceEngine(workspaceId)
        const item = engine && (await getVaultItem(engine.conn, itemId).catch(() => null))
        if (item?.composio?.connectedAccountId === connectedAccountId) return
        await deleteConnectedAccountOf(workspaceId, connectedAccountId)
    } catch (err) {
        if (err instanceof ComposioApiError && err.status === 404) return
        console.warn(`[vault] unfinished Composio account of entry ${itemId} left connected:`, err instanceof Error ? err.message : err)
    }
}

// A sign-in nobody finished: a coworker's account was never recorded, so it goes; a Vault entry's goes
// unless the entry holds it.
export async function discardAbandonedAccount(account: AbandonedComposioAccount): Promise<void> {
    if (account.itemId !== undefined) return discardVaultComposioAccount(account)
    try {
        await deleteConnectedAccountOf(account.workspaceId, account.connectedAccountId)
    } catch (err) {
        if (err instanceof ComposioApiError && err.status === 404) return
        console.warn(`[composio] unfinished account ${account.connectedAccountId} left connected:`, err instanceof Error ? err.message : err)
    }
}

export async function connectVaultManaged(ctx: VaultContext, itemId: string, providerId: string, token: ManagedToken, email?: string): Promise<void> {
    const item = await readItem(ctx, itemId)
    const provider = getManagedProvider(providerId)
    if (!provider || item.managed?.provider !== providerId) throw new AppError('providerMismatch')
    const { serverName } = item.managed
    await putVaultToken(ctx.conn, item.id, serverName, managedTokenBundle(provider, token))
    const connected = await patchVaultItem(ctx.conn, item.id, { status: 'active', managed: { provider: providerId, serverName, ...(email ? { accountEmail: email } : {}) }, ...(await signInNamesPatch(item, email, item.managed.accountEmail)) })
    await closeVaultAlert(ctx.actor.workspaceId, item)
    if (item.status !== 'active') recordVaultAdded(ctx, connected)
}
