import 'server-only'

import { organizationModelTiersSchema, updateOrganizationModelsSchema, type OrganizationModels, type OrganizationModelTiers, type RerunTier, type UpdateOrganizationModels } from '@rerun/contracts'

import type { Database } from '@/app/api/database.types'
import { AuthorizationError } from '@/app/api/_auth/errors'
import { MICROS_PER_USD } from '@/ee/lib/billing/plans'
import { createSealer } from '@/lib/crypto/seal'
import { AppError } from '@/lib/i18n/action-error'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectAll, selectMaybeSingle } from '@/supabase/supabase-helpers'

import type { OrganizationContext } from './organization-context.service'

// Opened by the hub alone, each time it calls a model for one of the organization's workspaces.
export const organizationModelKeySealer = createSealer({ info: 'rerun organization model key', keyEnv: 'ORGANIZATION_MODEL_KEY_SEAL_KEY' })

const OPENROUTER_KEY_URL = 'https://openrouter.ai/api/v1/key'

const MODEL_COLUMNS = ['model_source', 'model_key_hint', 'model_key_error', 'model_tiers', 'model_monthly_cap_micros'] as const

type ModelRow = Pick<Database['public']['Tables']['organizations']['Row'], (typeof MODEL_COLUMNS)[number]>

function tiersOf(value: unknown): OrganizationModelTiers {
    const parsed = organizationModelTiersSchema.safeParse(value ?? {})
    return parsed.success ? parsed.data : {}
}

function modelsOf(row: ModelRow): OrganizationModels {
    return {
        source: row.model_source === 'own_key' ? 'own_key' : 'rerun_credit',
        keyHint: row.model_key_hint,
        keyError: row.model_key_error,
        tiers: tiersOf(row.model_tiers),
        monthlyCapUsd: row.model_monthly_cap_micros === null ? null : row.model_monthly_cap_micros / MICROS_PER_USD,
    }
}

export async function loadOrganizationModels(ctx: OrganizationContext): Promise<OrganizationModels> {
    const { data, error } = await selectMaybeSingle(ctx.supabase, 'organizations', MODEL_COLUMNS, { id: ctx.organization.id })
    if (error || !data) throw new Error(error?.message ?? 'organization not found')
    return modelsOf(data)
}

// OpenRouter answers its own key endpoint only for a key that works.
async function assertKeyWorks(key: string): Promise<void> {
    const res = await fetch(OPENROUTER_KEY_URL, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(15_000) }).catch(() => null)
    if (!res?.ok) throw new AppError('organizationModelKeyRefused')
}

// A key, its source, its tiers and its cap: owners only, since it spends the organization's money.
export async function saveOrganizationModels(ctx: OrganizationContext, input: UpdateOrganizationModels): Promise<OrganizationModels> {
    if (ctx.role !== 'owner') throw new AuthorizationError('organizationOwnerOnly')
    if (ctx.organization.status !== 'active') throw new AuthorizationError('organizationSuspended')
    const change = updateOrganizationModelsSchema.parse(input)
    const current = await loadOrganizationModels(ctx)
    const update: Database['public']['Tables']['organizations']['Update'] = {}

    if (change.key === null) Object.assign(update, { model_key_sealed: null, model_key_hint: null, model_key_error: null, model_source: 'rerun_credit' })
    else if (change.key !== undefined) {
        await assertKeyWorks(change.key)
        Object.assign(update, { model_key_sealed: organizationModelKeySealer.seal(change.key), model_key_hint: change.key.slice(-4), model_key_error: null })
    }
    const hasKey = change.key === undefined ? current.keyHint !== null : change.key !== null
    if (change.source) {
        if (change.source === 'own_key' && !hasKey) throw new AppError('organizationModelKeyMissing')
        update.model_source = change.source
    }
    if (change.tiers) update.model_tiers = Object.fromEntries(Object.entries(change.tiers).filter(([, model]) => model))
    if (change.monthlyCapUsd !== undefined) update.model_monthly_cap_micros = change.monthlyCapUsd === null ? null : Math.round(change.monthlyCapUsd * MICROS_PER_USD)

    const { error } = await ctx.supabase.from('organizations').update<Database['public']['Tables']['organizations']['Update']>(update).eq('id', ctx.organization.id)
    if (error) throw new Error(error.message)
    return loadOrganizationModels(ctx)
}

// What the hub calls the models of one workspace with, when its organization pays with its own key.
export type WorkspaceModelKey = { organizationId: string; key: string; tiers: OrganizationModelTiers; monthlyCapMicros: number | null }

export async function organizationModelKeyOf(workspaceId: number): Promise<WorkspaceModelKey | null> {
    const supabase = createServiceRoleClient()
    const { data: workspace } = await selectMaybeSingle(supabase, 'workspaces', ['organization_id'] as const, { id: workspaceId })
    if (!workspace?.organization_id) return null
    const { data: organization } = await selectMaybeSingle(supabase, 'organizations', ['model_source', 'model_key_sealed', 'model_tiers', 'model_monthly_cap_micros'] as const, { id: workspace.organization_id })
    if (organization?.model_source !== 'own_key' || !organization.model_key_sealed) return null
    return { organizationId: workspace.organization_id, key: organizationModelKeySealer.open(organization.model_key_sealed), tiers: tiersOf(organization.model_tiers), monthlyCapMicros: organization.model_monthly_cap_micros }
}

export function organizationModelOf(key: WorkspaceModelKey, tier: RerunTier, rerunModel: string): string {
    return key.tiers[tier] ?? rerunModel
}

// What one workspace spent of its organization's key since the calendar month began (UTC).
export async function organizationKeySpentThisMonth(workspaceId: number, now = new Date()): Promise<number> {
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString()
    const { data } = await selectAll(createServiceRoleClient(), 'rerun_usage_events', ['cost_micros'] as const, { workspace_id: workspaceId, paid_by: 'organization', created_at: { gte: monthStart } })
    return (data ?? []).reduce((sum, row) => sum + row.cost_micros, 0)
}

// OpenRouter refused the key (revoked, out of funds): the console says so until a call works again.
export async function markOrganizationModelKey(organizationId: string, error: string | null): Promise<void> {
    await createServiceRoleClient().from('organizations').update<Database['public']['Tables']['organizations']['Update']>({ model_key_error: error }).eq('id', organizationId)
}
