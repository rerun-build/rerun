import 'server-only'

import { effectiveCatalog, modelKeyErrorOf, RERUN_CONNECTION_ID, readWorkspaceModelSettings, updateWorkspaceModelsSchema, withOrganizationSetting, workspaceModelSettingsSchema, type CatalogEntry, type ConnectionsList, type UpdateWorkspaceModels, type WorkspaceModels, type WorkspaceModelSettings } from '@rerun/contracts'

import type { Database, Json } from '@/app/api/database.types'
import { AuthorizationError } from '@/app/api/_auth/errors'
import { findWorkspaceEngine } from '@/app/api/_services/workspace-engine.service'
import { MICROS_PER_USD } from '@/ee/lib/billing/plans'
import { allowedEntries, defaultEntry, isModelAllowed, type ModelKeyHolder, type WorkspaceModelPlan } from '@/ee/lib/llm/workspace-model-route'
import { assertKeyReachesRegion } from '@/lib/ai/region-models'
import { rerunCreditOf, type RerunCredit } from '@/lib/engine/ai-sources'
import { listConnections, setBoxDefault } from '@/lib/engine/client'
import { AppError } from '@/lib/i18n/action-error'
import { workspaceAiRegion } from '@/lib/workspace/ai-data.server'
import { workspaceFeaturesOf } from '@/lib/workspace/features.server'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectAll, selectMaybeSingle } from '@/supabase/supabase-helpers'

import { requireOrganizationWorkspace, type OrganizationContext } from './organization-context.service'
import { assertKeyWorks, catalogOfRow, organizationModelKeySealer } from './organization-models.service'

const WORKSPACE_MODEL_COLUMNS = ['organization_id', 'organization_settings', 'model_key_sealed', 'model_key_hint', 'model_key_error'] as const
const ORGANIZATION_MODEL_COLUMNS = ['model_source', 'model_key_sealed', 'model_key_error', 'model_catalog', 'model_tiers', 'model_monthly_cap_micros'] as const

type WorkspaceModelRow = Pick<Database['public']['Tables']['workspaces']['Row'], (typeof WORKSPACE_MODEL_COLUMNS)[number]>
type OrganizationModelRow = Pick<Database['public']['Tables']['organizations']['Row'], (typeof ORGANIZATION_MODEL_COLUMNS)[number]>

function planOf(workspaceId: number, workspace: WorkspaceModelRow & { organization_id: string }, organization: OrganizationModelRow): WorkspaceModelPlan {
    const settings = readWorkspaceModelSettings(workspace.organization_settings)
    const organizationKey = organizationOnKey(organization) && organization.model_key_sealed ? { sealed: organization.model_key_sealed, error: organization.model_key_error, owner: { holder: 'organization', organizationId: workspace.organization_id } as ModelKeyHolder } : null
    const workspaceKey = workspace.model_key_sealed ? { sealed: workspace.model_key_sealed, error: workspace.model_key_error, owner: { holder: 'workspace', workspaceId } as ModelKeyHolder } : null
    const key = workspaceKey ?? organizationKey
    const capMicros = settings ? (settings.monthlyCapUsd === null ? null : Math.round(settings.monthlyCapUsd * MICROS_PER_USD)) : organization.model_monthly_cap_micros
    return { organizationId: workspace.organization_id, catalog: effectiveCatalog(catalogOfRow(organization), key !== null), settings, key, capMicros }
}

// What the hub serves one workspace of an organization, null for a workspace no organization runs.
export async function workspaceModelPlanOf(workspaceId: number): Promise<WorkspaceModelPlan | null> {
    const supabase = createServiceRoleClient()
    const { data: workspace } = await selectMaybeSingle(supabase, 'workspaces', WORKSPACE_MODEL_COLUMNS, { id: workspaceId })
    if (!workspace?.organization_id) return null
    const { data: organization } = await selectMaybeSingle(supabase, 'organizations', ORGANIZATION_MODEL_COLUMNS, { id: workspace.organization_id })
    if (!organization) return null
    return planOf(workspaceId, { ...workspace, organization_id: workspace.organization_id }, organization)
}

export function openModelKey(key: NonNullable<WorkspaceModelPlan['key']>): string {
    return organizationModelKeySealer.open(key.sealed)
}

// The credit of such a workspace pays for no model: the app must not gate its models on it.
export async function runsOnOrganizationKey(workspace: { id: number; organization_id?: string | null }): Promise<boolean> {
    if (!workspace.organization_id) return false
    return (await workspaceModelPlanOf(workspace.id))?.key != null
}

// The credit of a workspace as its app shows it, with what its organization set for it.
export async function workspaceCreditOf(workspace: NonNullable<Parameters<typeof rerunCreditOf>[0]> & { id: number }): Promise<RerunCredit> {
    const [modelsOnOrganizationKey, { credits }] = await Promise.all([runsOnOrganizationKey(workspace), workspaceFeaturesOf(workspace.id)])
    return rerunCreditOf(workspace, { modelsOnOrganizationKey, closed: !credits })
}

// With the credits closed and no key of the organization, nothing pays for an included model: a call on one is refused.
export async function includedModelsClosed(workspaceId: number): Promise<boolean> {
    if ((await workspaceFeaturesOf(workspaceId)).credits) return false
    return (await workspaceModelPlanOf(workspaceId))?.key == null
}

// Summing the month before every call would cost more as the month goes: the sum is read at most once a
// minute per workspace, and each call this hub settles in between is added to it.
const SPENT_READ_EVERY_MS = 60_000
const spentByWorkspace = new Map<number, { monthStart: string; micros: number; readAt: number }>()

// What one workspace spent on models paid by a key (its own or its organization's) since the calendar
// month began (UTC). The credit has its own limit.
export async function workspaceKeySpentThisMonth(workspaceId: number, now = new Date()): Promise<number> {
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString()
    const known = spentByWorkspace.get(workspaceId)
    if (known && known.monthStart === monthStart && now.getTime() - known.readAt < SPENT_READ_EVERY_MS) return known.micros
    const { data, error } = await selectAll(createServiceRoleClient(), 'rerun_usage_events', ['cost_micros'] as const, { workspace_id: workspaceId, paid_by: 'organization', created_at: { gte: monthStart } })
    const micros = (data ?? []).reduce((sum, row) => sum + row.cost_micros, 0)
    // A read that failed is asked again by the next call, never kept for a minute as nothing spent.
    if (!error) spentByWorkspace.set(workspaceId, { monthStart, micros, readAt: now.getTime() })
    return micros
}

export function addWorkspaceKeySpend(workspaceId: number, micros: number): void {
    const known = spentByWorkspace.get(workspaceId)
    if (known) known.micros += micros
}

// OpenRouter refused a key (revoked, out of funds): the console says so on the page of whoever holds
// it, until a call works again.
export async function markModelKey(owner: ModelKeyHolder, error: string | null): Promise<void> {
    const supabase = createServiceRoleClient()
    if (owner.holder === 'workspace') await supabase.from('workspaces').update<Database['public']['Tables']['workspaces']['Update']>({ model_key_error: error }).eq('id', owner.workspaceId)
    else await supabase.from('organizations').update<Database['public']['Tables']['organizations']['Update']>({ model_key_error: error }).eq('id', owner.organizationId)
}

// What the console shows of one workspace: its settings, its key, and what it may pick from.
export type WorkspaceModelsView = WorkspaceModels & {
    catalog: CatalogEntry[]
    // The organization's cap, what the workspace gets while it follows the organization.
    defaultCapUsd: number | null
    // Whether its models spend a key, its own or the organization's: the cap only holds them then.
    onKey: boolean
}

async function readRows(ctx: OrganizationContext, workspaceId: number) {
    await requireOrganizationWorkspace(ctx, workspaceId)
    const [{ data: workspace, error }, { data: organization, error: organizationError }] = await Promise.all([
        selectMaybeSingle(ctx.supabase, 'workspaces', WORKSPACE_MODEL_COLUMNS, { id: workspaceId, organization_id: ctx.organization.id }),
        selectMaybeSingle(ctx.supabase, 'organizations', ORGANIZATION_MODEL_COLUMNS, { id: ctx.organization.id }),
    ])
    if (error || organizationError || !workspace || !organization) throw new Error(error?.message ?? organizationError?.message ?? 'workspace not found')
    return { workspace, organization }
}

export async function loadWorkspaceModels(ctx: OrganizationContext, workspaceId: number): Promise<WorkspaceModelsView> {
    const { workspace, organization } = await readRows(ctx, workspaceId)
    const plan = planOf(workspaceId, { ...workspace, organization_id: ctx.organization.id }, organization)
    return {
        settings: plan.settings,
        keyHint: workspace.model_key_hint,
        keyError: modelKeyErrorOf(workspace.model_key_error),
        spentThisMonthUsd: (await workspaceKeySpentThisMonth(workspaceId)) / MICROS_PER_USD,
        catalog: plan.catalog,
        defaultCapUsd: organization.model_monthly_cap_micros === null ? null : organization.model_monthly_cap_micros / MICROS_PER_USD,
        onKey: plan.key !== null,
    }
}

// Only entries the catalogue still holds, the default among them, and every entry back to null so the
// models the organization adds later reach the workspace too.
function settingsWithin(settings: WorkspaceModelSettings, catalog: CatalogEntry[]): WorkspaceModelSettings {
    const ids = catalog.map(entry => entry.id)
    const allowed = settings.allowed?.filter(id => ids.includes(id)) ?? ids
    if (!allowed.length) throw new AppError('workspaceModelsNoneAllowed')
    const defaultModel = settings.defaultModel && allowed.includes(settings.defaultModel) ? settings.defaultModel : null
    return { allowed: allowed.length === ids.length ? null : allowed, defaultModel, monthlyCapUsd: settings.monthlyCapUsd }
}

// The model new coworkers of the workspace start on, set as its machine's default while that default
// is a Rerun one: a client who picked a provider of its own keeps it. A workspace with no machine yet
// gets it once one is claimed (`applyWorkspaceDefaultModel`). A machine that does not answer throws.
async function applyDefaultModel(workspaceId: number, model: string): Promise<void> {
    const engine = await findWorkspaceEngine(workspaceId)
    if (!engine) return
    const { default: current } = await listConnections(engine.conn)
    if (current && current.connectionId !== RERUN_CONNECTION_ID) return
    if (current?.model === model) return
    await setBoxDefault(engine.conn, { connectionId: RERUN_CONNECTION_ID, model })
}

// Called once a machine is claimed: a workspace given models of its own before it had one starts on
// its default. Never throws, the claim goes on whatever happens here.
export async function applyWorkspaceDefaultModel(workspaceId: number): Promise<void> {
    try {
        const plan = await workspaceModelPlanOf(workspaceId)
        const model = plan?.settings ? defaultEntry(plan)?.id : null
        if (model) await applyDefaultModel(workspaceId, model)
    } catch (error) {
        console.error('[organization] could not set the default model of a new machine', workspaceId, error)
    }
}

function assertOwnerOfActive(ctx: OrganizationContext): void {
    if (ctx.role !== 'owner') throw new AuthorizationError('organizationOwnerOnly')
    if (ctx.organization.status !== 'active') throw new AuthorizationError('organizationSuspended')
}

const organizationOnKey = (organization: Pick<OrganizationModelRow, 'model_source' | 'model_key_sealed'>) => organization.model_source === 'own_key' && !!organization.model_key_sealed

// The settings a workspace about to be created would get, checked before anything is made.
export async function checkWorkspaceModelSettings(ctx: OrganizationContext, settings: WorkspaceModelSettings): Promise<WorkspaceModelSettings> {
    assertOwnerOfActive(ctx)
    const { data: organization, error } = await selectMaybeSingle(ctx.supabase, 'organizations', ORGANIZATION_MODEL_COLUMNS, { id: ctx.organization.id })
    if (error || !organization) throw new Error(error?.message ?? 'organization not found')
    return settingsWithin(workspaceModelSettingsSchema.parse(settings), effectiveCatalog(catalogOfRow(organization), organizationOnKey(organization)))
}

// Its models, cap and key spend the organization's money: owners only.
export async function saveWorkspaceModels(ctx: OrganizationContext, workspaceId: number, input: UpdateWorkspaceModels): Promise<WorkspaceModelsView> {
    assertOwnerOfActive(ctx)
    const change = updateWorkspaceModelsSchema.parse(input)
    const { workspace, organization } = await readRows(ctx, workspaceId)
    const update: Database['public']['Tables']['workspaces']['Update'] = {}

    if (change.key === null) Object.assign(update, { model_key_sealed: null, model_key_hint: null, model_key_error: null })
    else if (change.key !== undefined) {
        await assertKeyWorks(change.key)
        await assertKeyReachesRegion(await workspaceAiRegion(workspaceId), change.key)
        Object.assign(update, { model_key_sealed: organizationModelKeySealer.seal(change.key), model_key_hint: change.key.slice(-4), model_key_error: null })
    }
    if (change.settings !== undefined) {
        const onKey = (change.key === undefined ? !!workspace.model_key_sealed : change.key !== null) || organizationOnKey(organization)
        const catalog = effectiveCatalog(catalogOfRow(organization), onKey)
        const settings = change.settings === null ? null : settingsWithin(change.settings, catalog)
        update.organization_settings = withOrganizationSetting(workspace.organization_settings, 'models', settings) as Json | null
        // Set on the machine before anything is saved, and only when it changes: the console never says
        // "Default" of a model the machine does not run.
        const previous = readWorkspaceModelSettings(workspace.organization_settings)
        const defaultModel = settings ? (defaultEntry({ catalog, settings })?.id ?? null) : null
        if (defaultModel && (!previous || defaultEntry({ catalog, settings: previous })?.id !== defaultModel)) {
            try {
                await applyDefaultModel(workspaceId, defaultModel)
            } catch (error) {
                console.error('[organization] could not set the default model of a workspace', workspaceId, error)
                throw new AppError('workspaceMachineNotAnswering')
            }
        }
    }

    if (Object.keys(update).length) {
        const { error } = await ctx.supabase.from('workspaces').update<Database['public']['Tables']['workspaces']['Update']>(update).eq('id', workspaceId).eq('organization_id', ctx.organization.id)
        if (error) throw new Error(error.message)
    }
    return loadWorkspaceModels(ctx, workspaceId)
}

// A pin on a model the workspace's organization does not offer it is refused where it is set, as the
// hub would refuse every call of it.
export async function assertModelOffered(workspaceId: number | null | undefined, pick: { connectionId?: string | null; provider?: string | null; model?: string | null }): Promise<void> {
    if (!workspaceId || !pick.model || (pick.connectionId ?? pick.provider) !== RERUN_CONNECTION_ID) return
    const plan = await planOrNothing(workspaceId)
    if (plan && !isModelAllowed(plan, pick.model)) throw new AppError('modelNotAllowed')
}

// A picker or a pin does not wait on a read that failed: the hub still refuses, call by call, what the
// workspace may not run.
async function planOrNothing(workspaceId: number): Promise<WorkspaceModelPlan | null> {
    try {
        return await workspaceModelPlanOf(workspaceId)
    } catch (error) {
        console.error('[organization] could not read the models of a workspace', workspaceId, error)
        return null
    }
}

// The Rerun connection of an organization's workspace names the models its pickers offer: the allowed
// entries of the catalogue, as the organization named them. The engine's own list stays as it is.
export async function withOrganizationCatalog(list: ConnectionsList, workspaceId: number | undefined): Promise<ConnectionsList> {
    if (!workspaceId) return list
    const plan = await planOrNothing(workspaceId)
    if (!plan) return list
    // The model new coworkers start on heads the list.
    const first = defaultEntry(plan)
    const entries = allowedEntries(plan)
    const organizationCatalog = (first ? [first, ...entries.filter(entry => entry !== first)] : entries).map(entry => ({ id: entry.id, label: entry.name, description: entry.description }))
    return { ...list, connections: list.connections.map(connection => (connection.id === RERUN_CONNECTION_ID ? { ...connection, organizationCatalog } : connection)) }
}
