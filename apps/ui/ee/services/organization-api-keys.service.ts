import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ORGANIZATION_API_KEY_PREFIX, type OrganizationApiAccess } from '@rerun/contracts'

import type { Database } from '@/app/api/database.types'
import { resolveMemberIdentities } from '@/app/api/_services/members.service'
import { readOrganization, toOrganizationRole, type OrganizationContext } from '@/ee/services/organization-context.service'
import { AppError } from '@/lib/i18n/action-error'
import { apiKeyPrefix, generateApiKey, hashApiKey, MAX_ACTIVE_KEYS, MAX_KEY_NAME_LENGTH } from '@/lib/mcp/api-keys'
import { shouldStamp } from '@/lib/server/stamp-memory'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectAll, selectMaybeSingle } from '@/supabase/supabase-helpers'
import { ORGANIZATIONS_ENABLED } from '@rerun/cloud/organizations'
import type { OrganizationApiKeyEntry, OrganizationApiKeyOrigin } from '@rerun/cloud/organizations.server'

type Client = SupabaseClient<Database>
type KeyInsert = Database['public']['Tables']['organization_api_keys']['Insert']
type KeyUpdate = Database['public']['Tables']['organization_api_keys']['Update']

const LAST_USED_STAMP_INTERVAL_MS = 5 * 60_000
const MAX_LIFETIME_DAYS = 365

const KEY_LIST_COLUMNS = ['id', 'name', 'key_prefix', 'access', 'origin', 'client_name', 'created_by', 'created_at', 'expires_at', 'last_used_at'] as const
const KEY_AUTH_COLUMNS = ['id', 'organization_id', 'access', 'created_by', 'expires_at', 'revoked_at'] as const

export type { OrganizationApiKeyEntry }

function toAccess(value: string): OrganizationApiAccess | null {
    return value === 'read' || value === 'write' ? value : null
}

function toOrigin(value: string | null): OrganizationApiKeyOrigin | null {
    return value === 'console' || value === 'mcp' || value === 'agent_setup' ? value : null
}

const isExpired = (expiresAt: string | null, now: number) => expiresAt !== null && Date.parse(expiresAt) <= now

// The keys still in use, newest first. Revoked and expired ones are gone from the console.
export async function listOrganizationApiKeys({ supabase, organization }: OrganizationContext): Promise<OrganizationApiKeyEntry[]> {
    const { data, error } = await selectAll(supabase, 'organization_api_keys', KEY_LIST_COLUMNS, { organization_id: organization.id, revoked_at: { isNull: true } }, { column: 'created_at', ascending: false })
    if (error) throw new Error(error.message)
    const now = Date.now()
    const rows = (data ?? []).filter(row => !isExpired(row.expires_at, now))
    const authors = await resolveMemberIdentities(supabase, [...new Set(rows.flatMap(row => (row.created_by ? [row.created_by] : [])))])
    return rows.flatMap(row => {
        const access = toAccess(row.access)
        if (!access) return []
        return [
            {
                id: row.id,
                name: row.name,
                prefix: row.key_prefix,
                access,
                origin: toOrigin(row.origin),
                clientName: row.client_name,
                createdBy: row.created_by ? { userId: row.created_by, email: authors.get(row.created_by)?.email ?? null, name: authors.get(row.created_by)?.name ?? null } : null,
                createdAt: row.created_at,
                expiresAt: row.expires_at,
                lastUsedAt: row.last_used_at,
            },
        ]
    })
}

export type OrganizationApiKeySource = { origin?: OrganizationApiKeyOrigin; clientName?: string; pendingUntil?: Date }

export type NewOrganizationApiKey = { name: string; access: OrganizationApiAccess; expiresInDays: number | null }

// The whole key exists here and in the answer, never again: the table only keeps its hash. An owner's
// to create, and it carries its author's rights for as long as they stay on the team. `pendingUntil`:
// a key granted by OAuth, which lasts only once its client collects it (lib/mcp/oauth-server.ts).
export async function createOrganizationApiKey(ctx: OrganizationContext, input: NewOrganizationApiKey, { origin = 'console', clientName, pendingUntil }: OrganizationApiKeySource = {}): Promise<{ key: string; id: string }> {
    if (ctx.role !== 'owner') throw new AppError('organizationOwnerOnly')
    const name = input.name.trim()
    if (!name) throw new AppError('keyNameRequired')
    if (name.length > MAX_KEY_NAME_LENGTH) throw new AppError('nameTooLongDot', { max: MAX_KEY_NAME_LENGTH })
    if (input.expiresInDays !== null && !(Number.isInteger(input.expiresInDays) && input.expiresInDays >= 1 && input.expiresInDays <= MAX_LIFETIME_DAYS)) throw new AppError('invalidRequest')

    // An expired key no longer counts: the console no longer lists it, so nobody could revoke it.
    const { data: unrevoked, error: countError } = await selectAll(ctx.supabase, 'organization_api_keys', ['expires_at'] as const, { organization_id: ctx.organization.id, revoked_at: { isNull: true } })
    if (countError) throw new Error(countError.message)
    const now = Date.now()
    if ((unrevoked ?? []).filter(row => !isExpired(row.expires_at, now)).length >= MAX_ACTIVE_KEYS) throw new AppError('tooManyOrganizationKeys', { max: MAX_ACTIVE_KEYS })

    const key = generateApiKey(ORGANIZATION_API_KEY_PREFIX)
    const { data, error } = await ctx.supabase
        .from('organization_api_keys')
        .insert<KeyInsert>({
            organization_id: ctx.organization.id,
            name,
            key_prefix: apiKeyPrefix(key),
            key_hash: hashApiKey(key),
            access: input.access,
            origin,
            client_name: clientName?.trim().slice(0, MAX_KEY_NAME_LENGTH) || null,
            created_by: ctx.userId,
            ...(pendingUntil ? { expires_at: pendingUntil.toISOString() } : input.expiresInDays ? { expires_at: new Date(Date.now() + input.expiresInDays * 86_400_000).toISOString() } : {}),
        })
        .select('id')
        .single()
    if (error || !data) throw new Error(error?.message ?? 'Could not create the key')
    return { key, id: data.id }
}

export async function revokeOrganizationApiKey(ctx: OrganizationContext, keyId: string): Promise<void> {
    if (ctx.role !== 'owner') throw new AppError('organizationOwnerOnly')
    const { data, error } = await ctx.supabase
        .from('organization_api_keys')
        .update<KeyUpdate>({ revoked_at: new Date().toISOString() })
        .eq('id', keyId)
        .eq('organization_id', ctx.organization.id)
        .is('revoked_at', null)
        .select('id')
    if (error) throw new Error(error.message)
    if ((data ?? []).length === 0) throw new AppError('keyNotFound')
}

// Someone off the team takes the rights their keys carried with them.
export async function revokeOrganizationApiKeysOf(supabase: Client, organizationId: string, userId: string): Promise<void> {
    const { error } = await supabase
        .from('organization_api_keys')
        .update<KeyUpdate>({ revoked_at: new Date().toISOString() })
        .eq('organization_id', organizationId)
        .eq('created_by', userId)
        .is('revoked_at', null)
    if (error) throw new Error(error.message)
}

export type OrganizationApiKey = { id: string; access: OrganizationApiAccess }

export type AuthenticatedOrganizationKey = { key: OrganizationApiKey; ctx: OrganizationContext }

// The organization a key opens, with the rights of its author as they stand now: an owner demoted to
// admin, their key is an admin's. Null for anything that does not open it, the same for every reason.
export async function authenticateOrganizationApiKey(token: string): Promise<AuthenticatedOrganizationKey | null> {
    if (!ORGANIZATIONS_ENABLED || !token.startsWith(ORGANIZATION_API_KEY_PREFIX)) return null
    const supabase = createServiceRoleClient()
    const { data: row, error } = await selectMaybeSingle(supabase, 'organization_api_keys', KEY_AUTH_COLUMNS, { key_hash: hashApiKey(token) })
    if (error || !row || row.revoked_at || isExpired(row.expires_at, Date.now()) || !row.created_by) return null
    const access = toAccess(row.access)
    if (!access) return null

    const [{ data: membership }, { data: organization }] = await Promise.all([
        selectMaybeSingle(supabase, 'organization_members', ['role'] as const, { organization_id: row.organization_id, user_id: row.created_by }),
        readOrganization(supabase, row.organization_id),
    ])
    if (!membership || !organization) return null

    if (shouldStamp(`organization-api-key:${row.id}`, LAST_USED_STAMP_INTERVAL_MS)) {
        supabase
            .from('organization_api_keys')
            .update<KeyUpdate>({ last_used_at: new Date().toISOString() })
            .eq('id', row.id)
            .then(
                () => undefined,
                () => undefined,
            )
    }

    return {
        key: { id: row.id, access },
        ctx: { organization, role: toOrganizationRole(membership.role), userId: row.created_by, userEmail: null, supabase },
    }
}
