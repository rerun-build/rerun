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
const OPENROUTER_MODELS_URL = 'https://openrouter.ai/api/v1/models'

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

// A model OpenRouter does not list would fail every call of every workspace, with nothing on the console
// to say why. A suffix after the colon may be a way to route (`:nitro`) that the list does not carry, so
// the name before it is enough. OpenRouter not answering, or answering part of its list, refuses nothing.
async function assertModelsListed(models: string[]): Promise<void> {
    if (!models.length) return
    const res = await fetch(OPENROUTER_MODELS_URL, { signal: AbortSignal.timeout(15_000) }).catch(() => null)
    const list = res?.ok ? ((await res.json().catch(() => null)) as { data?: { id?: unknown }[]; total_count?: unknown } | null) : null
    if (!Array.isArray(list?.data) || (typeof list.total_count === 'number' && list.total_count !== list.data.length)) return
    const listed = new Set(list.data.map(model => model.id))
    const unknown = models.find(model => !listed.has(model) && !listed.has(model.split(':')[0]))
    if (unknown) throw new AppError('organizationModelUnknown', { model: unknown })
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
    if (change.tiers) {
        const named = Object.entries(change.tiers).flatMap(([tier, model]) => (model ? [[tier as RerunTier, model] as const] : []))
        await assertModelsListed(named.flatMap(([tier, model]) => (current.tiers[tier] === model ? [] : [model])))
        update.model_tiers = Object.fromEntries(named)
    }
    if (change.monthlyCapUsd !== undefined) update.model_monthly_cap_micros = change.monthlyCapUsd === null ? null : Math.round(change.monthlyCapUsd * MICROS_PER_USD)

    const { error } = await ctx.supabase.from('organizations').update<Database['public']['Tables']['organizations']['Update']>(update).eq('id', ctx.organization.id)
    if (error) throw new Error(error.message)
    return loadOrganizationModels(ctx)
}

// What the hub calls the models of one workspace with, when its organization pays with its own key.
// `keyError` is what the console says of the key today, so a call only writes it when it changes.
export type WorkspaceModelKey = { organizationId: string; key: string; keyError: string | null; tiers: OrganizationModelTiers; monthlyCapMicros: number | null }

async function ownKeyOf(organizationId: string) {
    const { data: organization } = await selectMaybeSingle(createServiceRoleClient(), 'organizations', ['model_source', 'model_key_sealed', 'model_key_error', 'model_tiers', 'model_monthly_cap_micros'] as const, { id: organizationId })
    if (organization?.model_source !== 'own_key' || !organization.model_key_sealed) return null
    return { organizationId, sealed: organization.model_key_sealed, keyError: organization.model_key_error, tiers: tiersOf(organization.model_tiers), monthlyCapMicros: organization.model_monthly_cap_micros }
}

export async function organizationModelKeyOf(workspaceId: number): Promise<WorkspaceModelKey | null> {
    const { data: workspace } = await selectMaybeSingle(createServiceRoleClient(), 'workspaces', ['organization_id'] as const, { id: workspaceId })
    const own = workspace?.organization_id ? await ownKeyOf(workspace.organization_id) : null
    if (!own) return null
    const { sealed, ...rest } = own
    return { ...rest, key: organizationModelKeySealer.open(sealed) }
}

// The credit of such a workspace pays for no model: the app must not gate its models on it.
export async function runsOnOrganizationKey(workspace: { organization_id?: string | null }): Promise<boolean> {
    return !!workspace.organization_id && (await ownKeyOf(workspace.organization_id)) !== null
}

export function organizationModelOf(key: WorkspaceModelKey, tier: RerunTier, rerunModel: string): string {
    return key.tiers[tier] ?? rerunModel
}

// Summing the month before every call would cost more as the month goes: the sum is read at most once a
// minute per workspace, and each call this hub settles in between is added to it.
const SPENT_READ_EVERY_MS = 60_000
const spentByWorkspace = new Map<number, { monthStart: string; micros: number; readAt: number }>()

// What one workspace spent of its organization's key since the calendar month began (UTC).
export async function organizationKeySpentThisMonth(workspaceId: number, now = new Date()): Promise<number> {
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString()
    const known = spentByWorkspace.get(workspaceId)
    if (known && known.monthStart === monthStart && now.getTime() - known.readAt < SPENT_READ_EVERY_MS) return known.micros
    const { data, error } = await selectAll(createServiceRoleClient(), 'rerun_usage_events', ['cost_micros'] as const, { workspace_id: workspaceId, paid_by: 'organization', created_at: { gte: monthStart } })
    const micros = (data ?? []).reduce((sum, row) => sum + row.cost_micros, 0)
    // A read that failed is asked again by the next call, never kept for a minute as nothing spent.
    if (!error) spentByWorkspace.set(workspaceId, { monthStart, micros, readAt: now.getTime() })
    return micros
}

export function addOrganizationKeySpend(workspaceId: number, micros: number): void {
    const known = spentByWorkspace.get(workspaceId)
    if (known) known.micros += micros
}

// OpenRouter refused the key (revoked, out of funds): the console says so until a call works again.
export async function markOrganizationModelKey(organizationId: string, error: string | null): Promise<void> {
    await createServiceRoleClient().from('organizations').update<Database['public']['Tables']['organizations']['Update']>({ model_key_error: error }).eq('id', organizationId)
}
