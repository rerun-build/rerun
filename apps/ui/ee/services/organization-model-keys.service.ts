import 'server-only'

import { createModelKeySchema, effectiveAiData, modelKeyErrorOf, openRouterApiBase, readOrganizationAiData, updateModelKeySchema, type CreateModelKey, type OrganizationModelKey, type UpdateModelKey } from '@rerun/contracts'

import type { Database } from '@/app/api/database.types'
import { AuthorizationError } from '@/app/api/_auth/errors'
import { assertKeyReachesRegion } from '@/lib/ai/region-models'
import { createSealer } from '@/lib/crypto/seal'
import { AppError } from '@/lib/i18n/action-error'
import { UNIQUE_VIOLATION } from '@/supabase/error-codes'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

import { clientsServedBy, ensureAiState, levelsOfRow, mirrorDefaultProfile, payingKeyIds, readClientRows, type AiState, type ClientRow, type ModelKeyRow } from './organization-ai-state.service'
import type { OrganizationContext } from './organization-context.service'

// The OpenRouter keys an organization pays its clients' models with, each under a name.

type KeyInsert = Database['public']['Tables']['organization_model_keys']['Insert']
type KeyUpdate = Database['public']['Tables']['organization_model_keys']['Update']

// Opened by the hub alone, each time it calls a model for one of the organization's workspaces. A
// workspace's own key is sealed the same way.
export const organizationModelKeySealer = createSealer({ info: 'rerun organization model key', keyEnv: 'ORGANIZATION_MODEL_KEY_SEAL_KEY' })

const OPENROUTER_KEY_URL = `${openRouterApiBase()}/key`

// A key and what it pays for spend the organization's money: owners only.
export function assertModelsWritable(ctx: OrganizationContext): void {
    if (ctx.role !== 'owner') throw new AuthorizationError('organizationOwnerOnly')
    if (ctx.organization.status !== 'active') throw new AuthorizationError('organizationSuspended')
}

// OpenRouter answers its own key endpoint only for a key that works.
export async function assertKeyWorks(key: string): Promise<void> {
    const res = await fetch(OPENROUTER_KEY_URL, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(15_000) }).catch(() => null)
    if (!res?.ok) throw new AppError('organizationModelKeyRefused')
}

// A key must reach the regional route of every client it would pay for, and the default route when it pays for
// the default profile: only the keys of an OpenRouter Business account do. A client with a key of its own
// spends none of these.
export async function assertKeysReachClients(ctx: OrganizationContext, keys: readonly string[], { clients, defaultRoute }: { clients: readonly ClientRow[]; defaultRoute: boolean }): Promise<void> {
    if (!keys.length) return
    const { data: organization, error } = await selectMaybeSingle(ctx.supabase, 'organizations', ['ai_data'] as const, { id: ctx.organization.id })
    if (error) throw new Error(error.message)
    const paid = clients.filter(client => !client.model_key_sealed).map(client => effectiveAiData(client.ai_data, organization?.ai_data).region)
    for (const region of new Set([...(defaultRoute ? [readOrganizationAiData(organization?.ai_data).region] : []), ...paid])) for (const key of keys) await assertKeyReachesRegion(region, key)
}

export const sealedKeyFields = (key: string) => ({ key_sealed: organizationModelKeySealer.seal(key), key_hint: key.slice(-4), key_error: null })

const profilesPaidBy = ({ profiles, keys }: Pick<AiState, 'profiles' | 'keys'>, keyId: string) => profiles.filter(profile => payingKeyIds(levelsOfRow(profile, keys)).includes(keyId))

const keyView = (key: ModelKeyRow, state: Pick<AiState, 'profiles' | 'keys'>): OrganizationModelKey => ({
    id: key.id,
    name: key.name,
    hint: key.key_hint,
    error: modelKeyErrorOf(key.key_error),
    profileIds: profilesPaidBy(state, key.id).map(profile => profile.id),
})

export async function listModelKeys(ctx: OrganizationContext): Promise<OrganizationModelKey[]> {
    const state = await ensureAiState(ctx)
    return state.keys.map(key => keyView(key, state))
}

// Another organization's key answers like one that does not exist.
async function requireKey(ctx: OrganizationContext, keyId: string): Promise<{ state: AiState; key: ModelKeyRow }> {
    const state = await ensureAiState(ctx)
    const key = state.keys.find(candidate => candidate.id === keyId)
    if (!key) throw new AuthorizationError('organizationModelKeyNotFound')
    return { state, key }
}

async function readKey(ctx: OrganizationContext, keyId: string): Promise<OrganizationModelKey> {
    const { state, key } = await requireKey(ctx, keyId)
    return keyView(key, state)
}

function throwWriteError(error: { code?: string; message: string }): never {
    if (error.code === UNIQUE_VIOLATION) throw new AppError('organizationModelKeyNameTaken')
    throw new Error(error.message)
}

export async function createModelKey(ctx: OrganizationContext, input: CreateModelKey): Promise<OrganizationModelKey> {
    assertModelsWritable(ctx)
    const { name, key } = createModelKeySchema.parse(input)
    await ensureAiState(ctx)
    await assertKeyWorks(key)
    const { data, error } = await ctx.supabase
        .from('organization_model_keys')
        .insert<KeyInsert>({ organization_id: ctx.organization.id, name, ...sealedKeyFields(key) })
        .select('id')
        .single()
    if (error) throwWriteError(error)
    return readKey(ctx, data.id)
}

export async function updateModelKey(ctx: OrganizationContext, keyId: string, input: UpdateModelKey): Promise<OrganizationModelKey> {
    assertModelsWritable(ctx)
    const { name, key } = updateModelKeySchema.parse(input)
    const { state } = await requireKey(ctx, keyId)
    if (key !== undefined) {
        await assertKeyWorks(key)
        const paid = profilesPaidBy(state, keyId)
        const clients = await readClientRows(ctx)
        await assertKeysReachClients(ctx, [key], { clients: paid.flatMap(profile => clientsServedBy(profile, clients)), defaultRoute: paid.some(profile => profile.is_default) })
    }
    if (name === undefined && key === undefined) return readKey(ctx, keyId)
    const change: KeyUpdate = { ...(name !== undefined && { name }), ...(key !== undefined && sealedKeyFields(key)), updated_at: new Date().toISOString() }
    const { error } = await ctx.supabase.from('organization_model_keys').update<KeyUpdate>(change).eq('id', keyId).eq('organization_id', ctx.organization.id)
    if (error) throwWriteError(error)
    await mirrorDefaultProfile(ctx)
    return readKey(ctx, keyId)
}

export async function deleteModelKey(ctx: OrganizationContext, keyId: string): Promise<void> {
    assertModelsWritable(ctx)
    const { state } = await requireKey(ctx, keyId)
    if (profilesPaidBy(state, keyId).length > 0) throw new AppError('organizationModelKeyInUse')
    const { error } = await ctx.supabase.from('organization_model_keys').delete().eq('id', keyId).eq('organization_id', ctx.organization.id)
    if (error) throw new Error(error.message)
    await mirrorDefaultProfile(ctx)
}

// What pays for the models of a new client, on the default profile, and of these ones: the organization's keys, and
// the Rerun credits as soon as one level is on them. A client with a key of its own spends neither.
export async function organizationModelPayers(ctx: OrganizationContext, clients: readonly ClientRow[] = []): Promise<{ keys: string[]; credit: boolean }> {
    const { profiles, keys } = await ensureAiState(ctx)
    const levels = profiles.filter(profile => profile.is_default || clientsServedBy(profile, clients).some(client => !client.model_key_sealed)).flatMap(profile => levelsOfRow(profile, keys))
    const paying = payingKeyIds(levels)
    return { keys: keys.filter(key => paying.includes(key.id)).map(key => organizationModelKeySealer.open(key.key_sealed)), credit: levels.some(level => !level.keyId) }
}
