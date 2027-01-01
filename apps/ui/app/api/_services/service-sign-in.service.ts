import { reportBestEffortFailure } from '@rerun/contracts'
import { type Actor } from '@/app/api/_auth/access'
import { auditByOfCaller } from '@/app/api/_services/audit.service'
import { resolveAgentTarget } from '@/app/api/_services/chat.service'
import { appConnectNeed } from '@/app/api/_auth/permissions'
import { syncAppConnector } from '@rerun/cloud/apps.server'
import { isAppSlug } from '@rerun/cloud/apps'
import { composioUserForKey, revokeComposioAccount } from '@/lib/vault/composio'
import { assertAppActivated } from '@/lib/services/team-activation'
import { staleAccountLabel } from '@/lib/composio/connected-account'
import { patchVaultItem } from '@/lib/engine/vault-client'
import { deleteConnectorToken } from '@/lib/vault/tokens'
import { readItem, recordVaultAdded, vaultContext } from '@/app/api/_services/vault.service'
import { readRegistry, upsertRegistryEntry } from '@/lib/services/registry'
import type { ResetConnectionResult } from '@/lib/services/types'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { appHolderOf, appNameOf, liveManaged, recordInstalled } from './services.service'

// Flip an OAuth service to active after the user completes the sign-in popup (the callback
// route has already written the token to the engine token store). A managed or Composio sign-in is
// recorded by what checked it, the callback or the claim, never by this flip.
export async function markServiceAuthorized(agentId: string, key: string, actor?: Actor): Promise<void> {
    const { conn, engineAgentId } = await resolveAgentTarget(agentId, appConnectNeed(actor), actor)
    const entry = (await readRegistry(conn, engineAgentId)).services[key]
    if (!entry || entry.managed || entry.composio) return
    await upsertRegistryEntry(conn, engineAgentId, key, { ...entry, status: 'active' })
    if (entry.status !== 'active') void recordSignedIn(agentId, key, entry.vaultItemId, actor)
}

// Flip a managed service to active and record the connected account label, after the managed
// OAuth callback wrote the token to the engine token store.
export async function markManagedAuthorized(agentId: string, key: string, accountEmail?: string, actor?: Actor): Promise<void> {
    const { conn, engineAgentId } = await resolveAgentTarget(agentId, appConnectNeed(actor), actor)
    const entry = (await readRegistry(conn, engineAgentId)).services[key]
    if (!entry) return
    const managed = { provider: entry.managed?.provider ?? '', serverName: entry.managed?.serverName ?? '', ...(accountEmail ? { accountEmail } : {}) }
    await upsertRegistryEntry(conn, engineAgentId, key, { ...entry, status: 'active', managed, ...(accountEmail ? { label: accountEmail } : {}) })
    if (entry.status !== 'active') void recordSignedIn(agentId, key, entry.vaultItemId, actor)
}

// Flip a Composio service to active once its connected account is verified ACTIVE. The
// connectedAccountId is what uninstall/reconnect later delete at Composio to revoke access.
export async function markComposioAuthorized(agentId: string, key: string, connectedAccountId: string, accountLabel?: string, actor?: Actor): Promise<void> {
    const { conn, engineAgentId } = await resolveAgentTarget(agentId, appConnectNeed(actor), actor)
    const entry = (await readRegistry(conn, engineAgentId)).services[key]
    if (!entry) return
    const composio = { toolkit: entry.composio?.toolkit ?? '', serverName: entry.composio?.serverName ?? '', connectedAccountId, ...(accountLabel ? { accountLabel } : {}), ...(entry.composio?.userId ? { userId: entry.composio.userId } : {}) }
    const stale = staleAccountLabel(entry, accountLabel)
    const { label: _former, ...unlabelled } = entry
    await upsertRegistryEntry(conn, engineAgentId, key, { ...(stale ? unlabelled : entry), status: 'active', composio, ...(accountLabel ? { label: accountLabel } : {}) })
    // A lent entry is patched through vaultPatchOf, which never clears a label.
    if (stale && entry.vaultItemId) await patchVaultItem(conn, entry.vaultItemId, { label: null })
    if (entry.status !== 'active') void recordSignedIn(agentId, key, entry.vaultItemId, actor)
}

// Send a connected service back to its sign-in step without tearing down what the install
// compiled: an expired or wrong-account token is the whole problem, so only the token goes and
// the mcp servers / env keys / skills stay. A service with no sign-in (API key, stdio) has no
// token to drop — it keeps working until the user actually submits new values, since
// compileService is idempotent and the submit overwrites in place.
export async function resetServiceConnection(agentId: string, key: string, actor?: Actor): Promise<ResetConnectionResult> {
    const { conn, engineAgentId } = await resolveAgentTarget(agentId, appConnectNeed(actor), actor)
    const entry = (await readRegistry(conn, engineAgentId)).services[key]
    if (!entry) return { mode: 'config' }
    // Before the token goes: an account refused a new sign-in keeps the one it has.
    await assertAppActivated(conn.workspaceId, key)

    // A paid app's account belongs to the workspace, so a reset only sends the coworker back to
    // picking one: the account itself stays connected for the other coworkers. A coworker still
    // bound keeps working while the picker is open, since closing it without a pick changes nothing.
    if (entry.app?.serverName) {
        const app = { appSlug: entry.app.appSlug, serverName: entry.app.serverName }
        const accounts = isAppSlug(app.appSlug) ? await syncAppConnector(createServiceRoleClient(), (await appHolderOf(agentId, actor))?.id ?? agentId, app.appSlug) : 0
        if (accounts === 0) await upsertRegistryEntry(conn, engineAgentId, key, { ...entry, status: 'needs_auth', app })
        return { mode: 'auth', app }
    }

    // A Composio connection has no engine token: resetting means deleting the connected
    // account at Composio (best-effort) and sending the entry back to its sign-in step.
    if (entry.composio?.serverName && entry.composio.toolkit) {
        if (entry.composio.connectedAccountId) {
            const { connectedAccountId } = entry.composio
            await composioUserForKey(conn, conn.workspaceId, engineAgentId, agentId, key)
                .then(expectedUser => revokeComposioAccount(conn.workspaceId, expectedUser, connectedAccountId))
                .catch(err => {
                    console.warn(`[composio] could not delete connected account ${connectedAccountId}:`, err instanceof Error ? err.message : err)
                })
        }
        const composio = { toolkit: entry.composio.toolkit, serverName: entry.composio.serverName, ...(entry.composio.userId ? { userId: entry.composio.userId } : {}) }
        await upsertRegistryEntry(conn, engineAgentId, key, { ...entry, status: 'needs_auth', composio })
        return { mode: 'auth', composio }
    }

    // A legacy entry can carry a half-filled target: without a server name there is no token to
    // clear, and without a url / provider the UI has no sign-in step to render.
    const entryManaged = liveManaged(entry.managed)
    const serverName = entry.oauth?.serverName ?? entryManaged?.serverName
    if (!serverName || !(entry.oauth?.url || entryManaged?.provider)) return { mode: 'config', authMethodId: entry.authMethodId }

    await deleteConnectorToken(conn, engineAgentId, serverName).catch(err => reportBestEffortFailure(err, 'connector token not deleted', { server: serverName }))
    // provider/serverName are what markManagedAuthorized reads back after the new sign-in; only
    // the account label is stale.
    const managed = entryManaged ? { provider: entryManaged.provider, serverName: entryManaged.serverName } : undefined
    await upsertRegistryEntry(conn, engineAgentId, key, { ...entry, status: 'needs_auth', ...(managed ? { managed } : {}) })
    return { mode: 'auth', oauth: entry.oauth, managed }
}

// The first sign-in of an app connected from a coworker's panel: the coworker can use it from now on.
async function recordSignedIn(agentId: string, key: string, vaultItemId: string | undefined, actor: Actor | undefined) {
    try {
        if (!vaultItemId) return recordInstalled(agentId, await appNameOf(key), actor, null, null)
        const ctx = await vaultContext(actor)
        recordVaultAdded(ctx, await readItem(ctx, vaultItemId), auditByOfCaller(actor, { agentId }))
    } catch (err) {
        console.error('[audit] app sign-in not written to the audit log', err)
    }
}
