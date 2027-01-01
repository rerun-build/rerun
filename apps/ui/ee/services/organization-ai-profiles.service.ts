import 'server-only'

import { modelKeyErrorOf, normalizeLevels, readLevels, readWorkspaceModelSettings, withOrganizationSetting, type AiDataSettings, type AiLevel, type AiLevelInput, type AiProfile, type ModelKeyError, type OrganizationModelKey } from '@rerun/contracts'
import { toJson } from '@rerun/db/json'

import { AuthorizationError } from '@/app/api/_auth/errors'
import type { Database, Json } from '@/app/api/database.types'
import { MICROS_PER_USD } from '@/ee/lib/billing/plans'
import { cleanName } from '@/ee/lib/organizations/names'
import { AppError } from '@/lib/i18n/action-error'
import { UNIQUE_VIOLATION } from '@/supabase/error-codes'

import { withContextWindows } from './openrouter-catalog.service'
import { clientsServedBy, ensureAiState, isCustomClient, levelsOfRow, mirrorDefaultProfile, payingKeyIds, readClientRows, type AiProfileRow, type AiState, type ClientRow, type ModelKeyRow } from './organization-ai-state.service'
import type { OrganizationContext } from './organization-context.service'
import { assertKeysReachClients, assertModelsWritable, listModelKeys, organizationModelKeySealer } from './organization-model-keys.service'

// What the coworkers of an organization's clients run on, written once under a name and given to as many clients
// as it likes. Each level says its model and what pays for it. A client is on one profile, the default while it
// was given none, or on models or a key of its own.

type ProfileInsert = Database['public']['Tables']['organization_ai_profiles']['Insert']
type ProfileUpdate = Database['public']['Tables']['organization_ai_profiles']['Update']
type WorkspaceUpdate = Database['public']['Tables']['workspaces']['Update']

const profileOf = (row: AiProfileRow, keys: readonly ModelKeyRow[], clients: readonly ClientRow[]): AiProfile => ({
    id: row.id,
    name: row.name,
    isDefault: row.is_default,
    levels: levelsOfRow(row, keys),
    workspaceIds: clientsServedBy(row, clients)
        .filter(client => !isCustomClient(client))
        .map(client => client.id),
})

export async function listAiProfiles(ctx: OrganizationContext): Promise<AiProfile[]> {
    const [{ profiles, keys }, clients] = await Promise.all([ensureAiState(ctx), readClientRows(ctx)])
    return profiles.map(row => profileOf(row, keys, clients))
}

// Another organization's profile answers like one that does not exist.
export async function requireAiProfile(ctx: OrganizationContext, profileId: string): Promise<AiProfile> {
    const profile = (await listAiProfiles(ctx)).find(candidate => candidate.id === profileId)
    if (!profile) throw new AuthorizationError('aiProfileNotFound')
    return profile
}

async function requireRow(ctx: OrganizationContext, profileId: string): Promise<{ state: AiState; row: AiProfileRow }> {
    const state = await ensureAiState(ctx)
    const row = state.profiles.find(candidate => candidate.id === profileId)
    if (!row) throw new AuthorizationError('aiProfileNotFound')
    return { state, row }
}

function throwWriteError(error: { code?: string; message: string }): never {
    if (error.code === UNIQUE_VIOLATION) throw new AppError('aiProfileNameTaken')
    throw new Error(error.message)
}

// The levels to store. On the credits a level is a Rerun tier and runs Rerun's model: nothing else is asked for
// it. What `previous` kept for a client with a key of its own (a model of the organization no key of it pays for)
// is not on the page that sent these, so it stays.
async function levelsToStore(sent: readonly AiLevelInput[], keys: readonly ModelKeyRow[], previous: readonly AiLevel[] = []): Promise<AiLevel[]> {
    const levels = normalizeLevels(sent.map(level => ({ ...level, name: level.name && cleanName(level.name) })))
    if (levels.some(level => level.keyId && !keys.some(key => key.id === level.keyId))) throw new AuthorizationError('organizationModelKeyNotFound')
    if (levels.some(level => !level.keyId && !level.tier)) throw new AppError('aiLevelNeedsKey')
    if (levels.length < sent.length) throw new AppError('aiLevelIncomplete')
    const kept = previous.filter(level => !level.keyId && level.model)
    const onCredits = levels.map(level => {
        if (level.keyId) return level
        const dormant = kept.find(candidate => candidate.id === level.id)
        return { ...level, model: dormant?.model ?? null, contextLength: dormant?.contextLength ?? null }
    })
    const priced = await withContextWindows(onCredits, previous)
    return [...priced, ...kept.filter(level => !level.tier && !levels.some(candidate => candidate.id === level.id))]
}

const openedKeys = (keys: readonly ModelKeyRow[], ids: readonly string[]) => keys.filter(key => ids.includes(key.id)).map(key => organizationModelKeySealer.open(key.key_sealed))

export async function createAiProfile(ctx: OrganizationContext, input: { name: string; levels: AiLevelInput[] }): Promise<AiProfile> {
    assertModelsWritable(ctx)
    const { keys } = await ensureAiState(ctx)
    const levels = await levelsToStore(input.levels, keys)
    const { data, error } = await ctx.supabase
        .from('organization_ai_profiles')
        .insert<ProfileInsert>({ organization_id: ctx.organization.id, name: cleanName(input.name), levels: toJson(levels) })
        .select('id')
        .single()
    if (error) throwWriteError(error)
    return requireAiProfile(ctx, data.id)
}

export type AiProfileChange = { name?: string; levels?: AiLevelInput[]; isDefault?: true }

// Every client on it takes the change at its next call.
export async function updateAiProfile(ctx: OrganizationContext, profileId: string, { name, levels, isDefault }: AiProfileChange): Promise<AiProfile> {
    assertModelsWritable(ctx)
    const { state, row } = await requireRow(ctx, profileId)
    const paid = payingKeyIds(levelsOfRow(row, state.keys))
    const next = levels && (await levelsToStore(levels, state.keys, readLevels(row.levels)))
    const paying = next ? payingKeyIds(next) : paid
    const starting = isDefault && !row.is_default ? paying : paying.filter(id => !paid.includes(id))
    if (starting.length) await assertKeysReachClients(ctx, openedKeys(state.keys, starting), { clients: clientsServedBy(row, await readClientRows(ctx)), defaultRoute: row.is_default || !!isDefault })

    if (name !== undefined || next) {
        const change: ProfileUpdate = { ...(name !== undefined && { name: cleanName(name) }), ...(next && { levels: toJson(next) }), updated_at: new Date().toISOString() }
        const { error } = await ctx.supabase.from('organization_ai_profiles').update<ProfileUpdate>(change).eq('id', profileId).eq('organization_id', ctx.organization.id)
        if (error) throwWriteError(error)
    }
    if (isDefault) {
        const { error } = await ctx.supabase.rpc('make_ai_profile_default', { p_organization_id: ctx.organization.id, p_profile_id: profileId })
        if (error) throw new Error(error.message)
    }
    if (isDefault || row.is_default) await mirrorDefaultProfile(ctx)
    return requireAiProfile(ctx, profileId)
}

// A client with models of its own may still pick them among this profile's levels: it holds the profile too.
export async function deleteAiProfile(ctx: OrganizationContext, profileId: string): Promise<void> {
    assertModelsWritable(ctx)
    const { row } = await requireRow(ctx, profileId)
    if (row.is_default) throw new AppError('aiProfileDefault')
    if (clientsServedBy(row, await readClientRows(ctx)).length > 0) throw new AppError('aiProfileInUse')
    const { error } = await ctx.supabase.from('organization_ai_profiles').delete().eq('id', profileId).eq('organization_id', ctx.organization.id)
    if (error) throw new Error(error.message)
}

// Said before a client exists: the profile picked for it is the organization's, and its keys reach the region it asks for.
export async function assertAiProfileFits(ctx: OrganizationContext, profileId: string, aiData: AiDataSettings | null): Promise<void> {
    const { state, row } = await requireRow(ctx, profileId)
    const client: ClientRow = { id: 0, name: null, organization_settings: null, ai_profile_id: profileId, model_key_sealed: null, model_key_error: null, ai_data: aiData && toJson(aiData) }
    await assertKeysReachClients(ctx, openedKeys(state.keys, payingKeyIds(levelsOfRow(row, state.keys))), { clients: [client], defaultRoute: false })
}

// A client leaves the profile it was on, and what it had of its own: its models, its cap and its key.
export async function assignAiProfile(ctx: OrganizationContext, profileId: string, workspaceIds: number[]): Promise<AiProfile> {
    assertModelsWritable(ctx)
    const { state, row } = await requireRow(ctx, profileId)
    const clients = new Map((await readClientRows(ctx)).map(client => [client.id, client]))
    const moving = [...new Set(workspaceIds)].map(id => {
        const client = clients.get(id)
        if (!client) throw new AuthorizationError('workspaceNotFound')
        return client
    })
    const paying = openedKeys(state.keys, payingKeyIds(levelsOfRow(row, state.keys)))
    await assertKeysReachClients(ctx, paying, { clients: moving.map(client => ({ ...client, model_key_sealed: null })), defaultRoute: false })
    for (const client of moving) {
        const own = readWorkspaceModelSettings(client.organization_settings) ? { organization_settings: withOrganizationSetting(client.organization_settings, 'models', null) as Json | null } : {}
        const { error } = await ctx.supabase
            .from('workspaces')
            .update<WorkspaceUpdate>({ ai_profile_id: profileId, model_key_sealed: null, model_key_hint: null, model_key_error: null, ...own })
            .eq('id', client.id)
            .eq('organization_id', ctx.organization.id)
        if (error) throw new Error(error.message)
    }
    return requireAiProfile(ctx, profileId)
}

// A client the console reads "Custom": the levels it is held to (null for all of them) and its own key.
export type CustomAiClient = { id: number; name: string; allowed: number | null; ownKey: boolean; keyError: ModelKeyError | null }

export type AiModelsPage = { profiles: AiProfile[]; keys: OrganizationModelKey[]; monthlyCapUsd: number | null; customClients: CustomAiClient[] }

export async function loadAiModelsPage(ctx: OrganizationContext): Promise<AiModelsPage> {
    // The profiles first: they write the first key and the first profile of an organization that has none.
    const { profiles, keys, organization } = await ensureAiState(ctx)
    const [clients, modelKeys] = await Promise.all([readClientRows(ctx), listModelKeys(ctx)])
    return {
        profiles: profiles.map(row => profileOf(row, keys, clients)),
        keys: modelKeys,
        monthlyCapUsd: organization.model_monthly_cap_micros === null ? null : organization.model_monthly_cap_micros / MICROS_PER_USD,
        customClients: clients.filter(isCustomClient).map(client => ({
            id: client.id,
            name: client.name ?? '',
            allowed: readWorkspaceModelSettings(client.organization_settings)?.allowed?.length ?? null,
            ownKey: !!client.model_key_sealed,
            keyError: modelKeyErrorOf(client.model_key_error),
        })),
    }
}
