import 'server-only'

import { normalizeCatalog, organizationModelTiersSchema, readCatalog, readLevels, readWorkspaceModelSettings, runnableLevels, tiersOfCatalog, type AiLevel, type CatalogEntry, type OrganizationModelTiers } from '@rerun/contracts'
import { toJson } from '@rerun/db/json'
import type { SupabaseClient } from '@supabase/supabase-js'

import type { Database } from '@/app/api/database.types'
import { UNIQUE_VIOLATION } from '@/supabase/error-codes'
import { selectAll, selectMaybeSingle } from '@/supabase/supabase-helpers'

import type { OrganizationContext } from './organization-context.service'

// What the clients of an organization run on, as the database holds it: its AI profiles and its OpenRouter keys,
// or, until it has any, the columns of `organizations` that came before them.

type Tables = Database['public']['Tables']
type ProfileInsert = Tables['organization_ai_profiles']['Insert']
type KeyInsert = Tables['organization_model_keys']['Insert']
type OrganizationUpdate = Tables['organizations']['Update']

export type AiProfileRow = Pick<Tables['organization_ai_profiles']['Row'], 'id' | 'name' | 'levels' | 'is_default' | 'created_at'>
export type ModelKeyRow = Pick<Tables['organization_model_keys']['Row'], 'id' | 'name' | 'key_sealed' | 'key_hint' | 'key_error' | 'created_at'>

const PROFILE_COLUMNS = ['id', 'name', 'levels', 'is_default', 'created_at'] as const
const KEY_COLUMNS = ['id', 'name', 'key_sealed', 'key_hint', 'key_error', 'created_at'] as const
export const LEGACY_COLUMNS = ['model_source', 'model_key_sealed', 'model_key_hint', 'model_key_error', 'model_tiers', 'model_catalog', 'model_monthly_cap_micros'] as const
export type LegacyRow = Pick<Tables['organizations']['Row'], (typeof LEGACY_COLUMNS)[number]>

// The key of the old columns, under an id no row can have.
export const LEGACY_KEY_ID = 'organization'

// Stored as they are written: an agency renames them like any other.
const FIRST_PROFILE_NAME = 'Standard'
export const FIRST_KEY_NAME = 'Main key'

function tiersOf(value: unknown): OrganizationModelTiers {
    const parsed = organizationModelTiersSchema.safeParse(value ?? {})
    return parsed.success ? parsed.data : {}
}

// The catalogue as stored, or, for an organization that never saved one, its three tiers as `model_tiers` sets them.
function legacyCatalog(row: Pick<LegacyRow, 'model_catalog' | 'model_tiers'>): CatalogEntry[] {
    return readCatalog(row.model_catalog, tiersOf(row.model_tiers))
}

const legacyKeyPays = (row: Pick<LegacyRow, 'model_source' | 'model_key_sealed'>) => row.model_source === 'own_key' && !!row.model_key_sealed

export function legacyLevels(row: LegacyRow, keyId: string = LEGACY_KEY_ID): AiLevel[] {
    const pays = legacyKeyPays(row)
    return legacyCatalog(row).map(entry => ({ ...entry, keyId: pays ? keyId : null }))
}

export type AiState = { organization: LegacyRow; profiles: AiProfileRow[]; keys: ModelKeyRow[] }

async function readProfileRows(ctx: OrganizationContext): Promise<AiProfileRow[]> {
    const { data, error } = await selectAll(ctx.supabase, 'organization_ai_profiles', PROFILE_COLUMNS, { organization_id: ctx.organization.id })
    if (error) throw new Error(error.message)
    return (data ?? []).sort((a, b) => Number(b.is_default) - Number(a.is_default) || a.created_at.localeCompare(b.created_at))
}

export async function readKeyRows(supabase: SupabaseClient<Database>, organizationId: string): Promise<ModelKeyRow[]> {
    const { data, error } = await selectAll(supabase, 'organization_model_keys', KEY_COLUMNS, { organization_id: organizationId })
    if (error) throw new Error(error.message)
    return (data ?? []).sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
}

async function readOrganizationRow(ctx: OrganizationContext): Promise<LegacyRow> {
    const { data, error } = await selectMaybeSingle(ctx.supabase, 'organizations', LEGACY_COLUMNS, { id: ctx.organization.id })
    if (error || !data) throw new Error(error?.message ?? 'organization not found')
    return data
}

export async function readAiState(ctx: OrganizationContext): Promise<AiState> {
    const [organization, profiles, keys] = await Promise.all([readOrganizationRow(ctx), readProfileRows(ctx), readKeyRows(ctx.supabase, ctx.organization.id)])
    return { organization, profiles, keys }
}

// The first key and the first profile of an organization are what its clients ran on until then, written the first
// time its models are opened. Two requests at once write them once: the unique names hold the second one back.
export async function ensureAiState(ctx: OrganizationContext): Promise<AiState> {
    const state = await readAiState(ctx)
    if (state.profiles.length > 0) return state
    const { organization } = state
    let { keys } = state
    if (organization.model_key_sealed && !keys.length) {
        const { error } = await ctx.supabase
            .from('organization_model_keys')
            .insert<KeyInsert>({ organization_id: ctx.organization.id, name: FIRST_KEY_NAME, key_sealed: organization.model_key_sealed, key_hint: organization.model_key_hint ?? '', key_error: organization.model_key_error })
        if (error && error.code !== UNIQUE_VIOLATION) throw new Error(error.message)
        keys = await readKeyRows(ctx.supabase, ctx.organization.id)
    }
    const { error } = await ctx.supabase.from('organization_ai_profiles').insert<ProfileInsert>({ organization_id: ctx.organization.id, name: FIRST_PROFILE_NAME, levels: toJson(legacyLevels(organization, keys[0]?.id)), is_default: true })
    if (error && error.code !== UNIQUE_VIOLATION) throw new Error(error.message)
    return { organization, keys, profiles: await readProfileRows(ctx) }
}

const keyIdsOf = (keys: readonly { id: string }[]): ReadonlySet<string> => new Set(keys.map(key => key.id))

// The levels a profile runs, and the ids of the keys that pay for them.
export const levelsOfRow = (row: Pick<AiProfileRow, 'levels'>, keys: readonly { id: string }[]): AiLevel[] => runnableLevels(readLevels(row.levels), keyIdsOf(keys))
export const payingKeyIds = (levels: readonly AiLevel[]): string[] => [...new Set(levels.flatMap(level => (level.keyId ? [level.keyId] : [])))]

// The one key `GET /models` speaks of: the first that pays for the default profile, else the oldest.
export function primaryKeyOf({ profiles, keys }: Pick<AiState, 'profiles' | 'keys'>): ModelKeyRow | null {
    const fallback = profiles.find(profile => profile.is_default)
    const [paying] = fallback ? payingKeyIds(levelsOfRow(fallback, keys)) : []
    return keys.find(key => key.id === paying) ?? keys[0] ?? null
}

// The columns a hub of the version before reads: the default profile on one key, or on the credit as soon as one
// of its levels is.
export async function mirrorDefaultProfile(ctx: OrganizationContext): Promise<void> {
    const [profiles, keys] = await Promise.all([readProfileRows(ctx), readKeyRows(ctx.supabase, ctx.organization.id)])
    const fallback = profiles.find(profile => profile.is_default)
    if (!fallback) return
    const key = primaryKeyOf({ profiles, keys })
    const catalog = normalizeCatalog(readLevels(fallback.levels).map(({ keyId: _keyId, ...entry }) => entry))
    const update: OrganizationUpdate = {
        model_source: levelsOfRow(fallback, keys).every(level => level.keyId) ? 'own_key' : 'rerun_credit',
        model_key_sealed: key?.key_sealed ?? null,
        model_key_hint: key?.key_hint ?? null,
        model_key_error: key?.key_error ?? null,
        model_catalog: toJson(catalog),
        model_tiers: tiersOfCatalog(catalog),
    }
    const { error } = await ctx.supabase.from('organizations').update<OrganizationUpdate>(update).eq('id', ctx.organization.id)
    if (error) throw new Error(error.message)
}

export type ClientRow = Pick<Tables['workspaces']['Row'], 'id' | 'name' | 'organization_settings' | 'ai_profile_id' | 'model_key_sealed' | 'model_key_error' | 'ai_data'>

export async function readClientRows(ctx: OrganizationContext): Promise<ClientRow[]> {
    const { data, error } = await selectAll(ctx.supabase, 'workspaces', ['id', 'name', 'organization_settings', 'ai_profile_id', 'model_key_sealed', 'model_key_error', 'ai_data'] as const, { organization_id: ctx.organization.id })
    if (error) throw new Error(error.message)
    return data ?? []
}

// A client with models or a key of its own is on no profile: the console reads it "Custom".
export const isCustomClient = (client: Pick<ClientRow, 'organization_settings' | 'model_key_sealed'>): boolean => !!client.model_key_sealed || readWorkspaceModelSettings(client.organization_settings) !== null

// The clients whose coworkers run the levels of a profile, the ones with settings of their own included.
export const clientsServedBy = (profile: Pick<AiProfileRow, 'id' | 'is_default'>, clients: readonly ClientRow[]): ClientRow[] =>
    clients.filter(client => client.ai_profile_id === profile.id || (profile.is_default && !client.ai_profile_id))
