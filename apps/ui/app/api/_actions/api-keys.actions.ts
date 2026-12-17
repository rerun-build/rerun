'use server'

import { brandSignature } from '@/app/api/_auth/signature'
import { accountLabel } from '@/lib/auth/placeholder-email'
import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { requirePermission } from '@/app/api/_auth/permissions'
import type { Database } from '@/app/api/database.types'
import { appOriginOf } from '@/lib/app-origin'
import { isWorkspaceApiEntitled } from '@rerun/cloud/billing'
import { isManagedWorkspace } from '@/lib/workspace/managed'
import { issueApiKey } from '@/lib/mcp/api-keys'
import { mcpAccountUrl } from '@/lib/mcp/connect'
import type { ApiKeyAccess } from '@/lib/mcp/key-access'
import { selectAll, selectMaybeSingle } from '@/supabase/supabase-helpers'

import { AppError, failure, failureOf, type ErrorCode } from '@/lib/i18n/action-error'
import type { ActionResult } from './space.actions'
import { requireFeatureContext } from '@/lib/workspace/features.server'

// A key acts as the whole workspace, so only a role with the developers' permission lists, issues or
// revokes one. The subscription is gated too, trial included: see `isWorkspaceApiEntitled`.

const API_KEYS_ADMIN_ONLY = 'adminOnlyApiKeys' satisfies ErrorCode

// key_hash stays out: nothing on the client has any use for it.
const API_KEY_COLUMNS = ['id', 'name', 'key_prefix', 'created_by', 'last_used_at', 'created_at', 'expires_at', 'scope'] as const

export type ApiKeyType = 'read_only' | 'full' | 'custom' | 'import'

export type ApiKeyView = {
    id: string
    name: string
    keyPrefix: string
    type: ApiKeyType
    createdBy: string | null
    lastUsedAt: string | null
    createdAt: string
}

function typeOfScope(scope: string): ApiKeyType {
    if (scope === 'read_only') return 'read_only'
    if (scope === 'custom') return 'custom'
    if (scope === 'agent_import') return 'import'
    return 'full'
}

// The key id comes from the client, so ownership is proven before anything is written: without
// this check a member could revoke another workspace's key by guessing its uuid.
async function assertKeyInWorkspace(ctx: WorkspaceContext, id: string): Promise<void> {
    const { data: key } = await selectMaybeSingle(ctx.supabase, 'api_keys', ['workspace_id'] as const, { id })
    if (!key || key.workspace_id !== ctx.workspace.id) throw new AppError('keyNotFound')
}

export async function listApiKeysAction(): Promise<ActionResult<{ keys: ApiKeyView[]; mcpUrl: string; entitled: boolean }>> {
    try {
        await requireFeatureContext('apiKeys')
        const ctx = await requirePermission('workspace.developers', API_KEYS_ADMIN_ONLY)
        // A revoked key is dead and cannot come back, so it only adds noise here. The row stays in
        // the database for the admin view, which is where its history is still worth something.
        const { data } = await selectAll(
            ctx.supabase,
            'api_keys',
            API_KEY_COLUMNS,
            { workspace_id: ctx.workspace.id, revoked_at: { isNull: true } },
            { column: 'created_at', ascending: false },
        )

        const now = Date.now()
        const live = (data ?? []).filter(k => !k.expires_at || Date.parse(k.expires_at) > now)
        const keys: ApiKeyView[] = live.map(k => ({
            id: k.id,
            name: k.name,
            keyPrefix: k.key_prefix,
            type: typeOfScope(k.scope),
            createdBy: k.created_by,
            lastUsedAt: k.last_used_at,
            createdAt: k.created_at,
        }))

        // Resolved on the server: in dev each Conductor workspace runs on its own port, so a
        // constant would hand out a command pointing at another app, or at nothing.
        return { ok: true, keys, mcpUrl: mcpAccountUrl(await appOriginOf(ctx.workspace.id)), entitled: isWorkspaceApiEntitled(ctx.workspace) }
    } catch (err) {
        return failureOf(err, 'loadApiKeysFailed')
    }
}

export async function createApiKeyAction(rawName: string, access: ApiKeyAccess): Promise<ActionResult<{ key: string }>> {
    try {
        await requireFeatureContext('apiKeys')
        const ctx = await requirePermission('workspace.developers', API_KEYS_ADMIN_ONLY)
        if (!isWorkspaceApiEntitled(ctx.workspace)) {
            return failure(isManagedWorkspace(ctx.workspace) ? 'managedWorkspacePaused' : 'apiNeedsSubscription')
        }
        const { key } = await issueApiKey({
            workspaceId: ctx.workspace.id,
            userId: ctx.userId,
            createdBy: (await brandSignature(ctx))?.name ?? accountLabel(ctx.authUser.email),
            name: rawName,
            access,
        })
        return { ok: true, key }
    } catch (err) {
        return failureOf(err, 'createKeyFailed')
    }
}

export async function revokeApiKeyAction(id: string): Promise<ActionResult> {
    try {
        await requireFeatureContext('apiKeys')
        const ctx = await requirePermission('workspace.developers', API_KEYS_ADMIN_ONLY)
        await assertKeyInWorkspace(ctx, id)

        const { error } = await ctx.supabase.from('api_keys').update<Database['public']['Tables']['api_keys']['Update']>({ revoked_at: new Date().toISOString() }).eq('id', id)
        if (error) return { ok: false, error: error.message }
        return { ok: true }
    } catch (err) {
        return failureOf(err, 'revokeKeyFailed')
    }
}
