import 'server-only'

import { catalogEntryOfInput, normalizeCatalog, normalizeLevels, readLevels, tiersOfCatalog, updateOrganizationModelsSchema, type AiLevel, type CatalogEntry, type OrganizationModels, type UpdateOrganizationModels } from '@rerun/contracts'
import { toJson } from '@rerun/db/json'

import type { Database } from '@/app/api/database.types'
import { MICROS_PER_USD } from '@/ee/lib/billing/plans'
import { AppError } from '@/lib/i18n/action-error'

import { withContextWindows } from './openrouter-catalog.service'
import { clientsServedBy, ensureAiState, FIRST_KEY_NAME, legacyLevels, levelsOfRow, mirrorDefaultProfile, payingKeyIds, primaryKeyOf, readAiState, readClientRows, type AiState, type ModelKeyRow } from './organization-ai-state.service'
import type { OrganizationContext } from './organization-context.service'
import { assertKeysReachClients, assertKeyWorks, assertModelsWritable, organizationModelKeySealer, sealedKeyFields } from './organization-model-keys.service'

// The models of an organization as they were before the AI profiles: one source, one key, one catalogue. The
// organization API still speaks of them: they read and write the default profile, and the key that pays for it.

type KeyInsert = Database['public']['Tables']['organization_model_keys']['Insert']
type KeyUpdate = Database['public']['Tables']['organization_model_keys']['Update']
type ProfileUpdate = Database['public']['Tables']['organization_ai_profiles']['Update']
type OrganizationUpdate = Database['public']['Tables']['organizations']['Update']

const catalogOfLevels = (levels: readonly AiLevel[]): CatalogEntry[] => normalizeCatalog(levels.map(({ keyId: _keyId, ...entry }) => entry))

function modelsOf(state: AiState): OrganizationModels {
    const { organization } = state
    const fallback = state.profiles.find(profile => profile.is_default)
    const key = primaryKeyOf(state)
    const levels = fallback ? readLevels(fallback.levels) : legacyLevels(organization)
    const onKey = (fallback ? levelsOfRow(fallback, state.keys) : levels).every(level => level.keyId)
    const catalog = catalogOfLevels(levels)
    return {
        source: onKey ? 'own_key' : 'rerun_credit',
        keyHint: fallback ? (key?.key_hint ?? null) : organization.model_key_hint,
        keyError: fallback ? (key?.key_error ?? null) : organization.model_key_error,
        tiers: tiersOfCatalog(catalog),
        catalog,
        monthlyCapUsd: organization.model_monthly_cap_micros === null ? null : organization.model_monthly_cap_micros / MICROS_PER_USD,
    }
}

export async function loadOrganizationModels(ctx: OrganizationContext): Promise<OrganizationModels> {
    return modelsOf(await readAiState(ctx))
}

// The levels a new catalogue, or new models for the tiers, leads to. A level keeps what pays for it, a new one
// takes `payer`. A tier the profile left out only comes back once the catalogue says something of it.
function nextLevels(current: AiLevel[], change: UpdateOrganizationModels, payer: string | null): AiLevel[] {
    if (change.catalog) {
        const payers = new Map(current.map(level => [level.id, level.keyId]))
        const entries = normalizeCatalog(change.catalog.map(catalogEntryOfInput)).filter(entry => !entry.tier || entry.model || entry.name || entry.description || payers.has(entry.id))
        return normalizeLevels(entries.map(entry => ({ ...entry, keyId: payers.has(entry.id) ? (payers.get(entry.id) ?? null) : payer })))
    }
    const { tiers } = change
    if (!tiers) return current
    return current.map(level => (level.tier && level.tier in tiers ? { ...level, model: tiers[level.tier] ?? null } : level))
}

// What pays for the levels after the change: the key for the ones on the credit, or the credit for all of them.
function withSource(levels: AiLevel[], source: OrganizationModels['source'] | undefined, keyId: string | null): AiLevel[] {
    if (source === 'rerun_credit') return levels.map(level => ({ ...level, keyId: null }))
    if (source === 'own_key') return levels.map(level => ({ ...level, keyId: level.keyId ?? keyId }))
    return levels
}

async function replaceKey(ctx: OrganizationContext, primary: ModelKeyRow | null, key: string): Promise<ModelKeyRow> {
    await assertKeyWorks(key)
    await assertKeysReachClients(ctx, [key], { clients: await readClientRows(ctx), defaultRoute: true })
    const fields = sealedKeyFields(key)
    if (primary) {
        const { error } = await ctx.supabase.from('organization_model_keys').update<KeyUpdate>({ ...fields, updated_at: new Date().toISOString() }).eq('id', primary.id).eq('organization_id', ctx.organization.id)
        if (error) throw new Error(error.message)
        return { ...primary, ...fields }
    }
    const { data, error } = await ctx.supabase.from('organization_model_keys').insert<KeyInsert>({ organization_id: ctx.organization.id, name: FIRST_KEY_NAME, ...fields }).select('id, created_at').single()
    if (error) throw new Error(error.message)
    return { id: data.id, name: FIRST_KEY_NAME, created_at: data.created_at, ...fields }
}

// A key, its source, its catalogue and its cap: owners only, since it spends the organization's money.
export async function saveOrganizationModels(ctx: OrganizationContext, input: UpdateOrganizationModels): Promise<OrganizationModels> {
    assertModelsWritable(ctx)
    const change = updateOrganizationModelsSchema.parse(input)
    const state = await ensureAiState(ctx)
    const fallback = state.profiles.find(profile => profile.is_default)
    if (!fallback) throw new Error(`Organization ${ctx.organization.id} has no default AI profile`)
    const current = readLevels(fallback.levels)
    const primary = primaryKeyOf(state)

    if (change.key === null && primary && state.profiles.some(profile => !profile.is_default && payingKeyIds(levelsOfRow(profile, state.keys)).includes(primary.id))) throw new AppError('organizationModelKeyInUse')
    if (change.source === 'own_key' && !change.key && (change.key === null || !primary)) throw new AppError('organizationModelKeyMissing')

    // Checked before anything is written: a key that starts to pay reaches its clients' routes, and a model
    // OpenRouter does not list changes nothing at all.
    const onKey = levelsOfRow(fallback, state.keys).every(level => level.keyId)
    if (change.source === 'own_key' && !change.key && primary && !onKey) await assertKeysReachClients(ctx, [organizationModelKeySealer.open(primary.key_sealed)], { clients: clientsServedBy(fallback, await readClientRows(ctx)), defaultRoute: true })
    const priced = await withContextWindows(nextLevels(current, change, onKey ? (primary?.id ?? null) : null), current)
    const key = change.key ? await replaceKey(ctx, primary, change.key) : primary
    const unpaid = change.key === null ? priced.map(level => (level.keyId === primary?.id ? { ...level, keyId: null } : level)) : priced
    const levels = withSource(unpaid, change.source, key?.id ?? null)

    if (change.key !== undefined || change.source || change.catalog || change.tiers) {
        const { error } = await ctx.supabase.from('organization_ai_profiles').update<ProfileUpdate>({ levels: toJson(levels), updated_at: new Date().toISOString() }).eq('id', fallback.id).eq('organization_id', ctx.organization.id)
        if (error) throw new Error(error.message)
        if (change.key === null && primary) {
            const { error: deleteError } = await ctx.supabase.from('organization_model_keys').delete().eq('id', primary.id).eq('organization_id', ctx.organization.id)
            if (deleteError) throw new Error(deleteError.message)
        }
        await mirrorDefaultProfile(ctx)
    }
    if (change.monthlyCapUsd !== undefined) {
        const cap: OrganizationUpdate = { model_monthly_cap_micros: change.monthlyCapUsd === null ? null : Math.round(change.monthlyCapUsd * MICROS_PER_USD) }
        const { error } = await ctx.supabase.from('organizations').update<OrganizationUpdate>(cap).eq('id', ctx.organization.id)
        if (error) throw new Error(error.message)
    }
    return loadOrganizationModels(ctx)
}
