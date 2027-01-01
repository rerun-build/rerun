import 'server-only'

import { modelKeyErrorOf, readLevels, RERUN_CONNECTION_ID, RERUN_LEVELS, readWorkspaceModelSettings, runnableLevels, updateWorkspaceModelsSchema, withOrganizationSetting, workspaceModelSettingsSchema, type AiLevel, type CatalogEntry, type ConnectionsList, type UpdateWorkspaceModels, type WorkspaceModels, type WorkspaceModelSettings } from '@rerun/contracts'

import type { Database, Json } from '@/app/api/database.types'
import { findWorkspaceEngine } from '@/app/api/_services/workspace-engine.service'
import { MICROS_PER_USD } from '@/ee/lib/billing/plans'
import { allowedEntries, defaultEntry, everyLevelOnKey, isModelAllowed, someLevelOnKey, withoutCreditLevels, type ModelKeyHolder, type PlanKey, type WorkspaceModelPlan } from '@/ee/lib/llm/workspace-model-route'
import { assertKeyReachesRegion } from '@/lib/ai/region-models'
import { rerunCreditOf, type RerunCredit } from '@/lib/engine/ai-sources'
import { listConnections, setBoxDefault } from '@/lib/engine/client'
import { AppError } from '@/lib/i18n/action-error'
import { workspaceAiRegion } from '@/lib/workspace/ai-data.server'
import { workspaceFeaturesOf } from '@/lib/workspace/features.server'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectAll, selectMaybeSingle } from '@/supabase/supabase-helpers'
import type { SupabaseClient } from '@supabase/supabase-js'

import { LEGACY_COLUMNS, LEGACY_KEY_ID, legacyLevels, readKeyRows, type LegacyRow, type ModelKeyRow } from './organization-ai-state.service'
import { requireOrganizationWorkspace, type OrganizationContext } from './organization-context.service'
import { assertKeyWorks, assertModelsWritable, organizationModelKeySealer } from './organization-model-keys.service'

const WORKSPACE_MODEL_COLUMNS = ['organization_id', 'organization_settings', 'ai_profile_id', 'model_key_sealed', 'model_key_hint', 'model_key_error'] as const

type WorkspaceModelRow = Pick<Database['public']['Tables']['workspaces']['Row'], (typeof WORKSPACE_MODEL_COLUMNS)[number]>

// What the key of the workspace goes by among the keys of its plan.
const WORKSPACE_KEY_ID = 'workspace'

type LevelsAndKeys = Pick<WorkspaceModelPlan, 'catalog' | 'keys'>

const organizationKeys = (organizationId: string, rows: readonly ModelKeyRow[]): Record<string, PlanKey> =>
    Object.fromEntries(rows.map((row): [string, PlanKey] => [row.id, { sealed: row.key_sealed, error: row.key_error, owner: { holder: 'organization', organizationId, keyId: row.id } }]))

async function readProfileLevels(supabase: SupabaseClient<Database>, filters: { id: string; organization_id: string } | { organization_id: string; is_default: true }): Promise<AiLevel[] | null> {
    const { data, error } = await selectMaybeSingle(supabase, 'organization_ai_profiles', ['levels'] as const, filters)
    // Never taken for "no profile": the models and the payer of the columns before may be others by now.
    if (error) throw new Error(error.message)
    if (!data) return null
    const levels = readLevels(data.levels)
    return levels.length ? levels : RERUN_LEVELS
}

// The levels of the profile a workspace is on, the default one without, as the organization wrote them. Null for
// an organization that never opened its AI profiles.
async function storedLevels(supabase: SupabaseClient<Database>, organizationId: string, profileId: string | null): Promise<LevelsAndKeys | null> {
    const [assigned, fallback, rows] = await Promise.all([
        profileId ? readProfileLevels(supabase, { id: profileId, organization_id: organizationId }) : null,
        readProfileLevels(supabase, { organization_id: organizationId, is_default: true }),
        readKeyRows(supabase, organizationId),
    ])
    const catalog = assigned ?? fallback
    return catalog && { catalog, keys: organizationKeys(organizationId, rows) }
}

// The columns that came before the profiles, for the same organization.
function levelsOfColumns(organizationId: string, organization: LegacyRow): LevelsAndKeys {
    const keys: Record<string, PlanKey> = organization.model_key_sealed ? { [LEGACY_KEY_ID]: { sealed: organization.model_key_sealed, error: organization.model_key_error, owner: { holder: 'organization', organizationId, keyId: null } } } : {}
    return { catalog: legacyLevels(organization), keys }
}

// A key of the workspace pays for every level, the organization's own models included. Without one each level is on
// what its profile says, and the credits run Rerun's tiers alone.
function levelsOnPayer({ catalog, keys }: LevelsAndKeys, own: PlanKey | null): LevelsAndKeys {
    if (own) return { catalog: catalog.map(level => ({ ...level, keyId: WORKSPACE_KEY_ID })), keys: { [WORKSPACE_KEY_ID]: own } }
    return { catalog: runnableLevels(catalog, new Set(Object.keys(keys))), keys }
}

function planOf(workspaceId: number, workspace: WorkspaceModelRow & { organization_id: string }, organization: LegacyRow, stored: LevelsAndKeys | null): WorkspaceModelPlan {
    const settings = readWorkspaceModelSettings(workspace.organization_settings)
    const own: PlanKey | null = workspace.model_key_sealed ? { sealed: workspace.model_key_sealed, error: workspace.model_key_error, owner: { holder: 'workspace', workspaceId } } : null
    const capMicros = settings ? (settings.monthlyCapUsd === null ? null : Math.round(settings.monthlyCapUsd * MICROS_PER_USD)) : organization.model_monthly_cap_micros
    return { organizationId: workspace.organization_id, ...levelsOnPayer(stored ?? levelsOfColumns(workspace.organization_id, organization), own), settings, capMicros }
}

// What the hub serves one workspace of an organization, null for a workspace no organization runs.
export async function workspaceModelPlanOf(workspaceId: number): Promise<WorkspaceModelPlan | null> {
    const supabase = createServiceRoleClient()
    const { data: workspace, error } = await selectMaybeSingle(supabase, 'workspaces', WORKSPACE_MODEL_COLUMNS, { id: workspaceId })
    if (error) throw new Error(error.message)
    if (!workspace?.organization_id) return null
    const [{ data: organization, error: organizationError }, stored] = await Promise.all([selectMaybeSingle(supabase, 'organizations', LEGACY_COLUMNS, { id: workspace.organization_id }), storedLevels(supabase, workspace.organization_id, workspace.ai_profile_id)])
    if (organizationError) throw new Error(organizationError.message)
    if (!organization) return null
    const plan = planOf(workspaceId, { ...workspace, organization_id: workspace.organization_id }, organization, stored)
    // Only a profile that spends both asks whether its credits are open.
    if (everyLevelOnKey(plan) || !someLevelOnKey(plan) || (await workspaceFeaturesOf(workspaceId)).credits) return plan
    return withoutCreditLevels(plan)
}

export function openModelKey(key: PlanKey): string {
    return organizationModelKeySealer.open(key.sealed)
}

// The credit of such a workspace pays for no model: the app must not gate its models on it.
export async function runsOnOrganizationKey(workspace: { id: number; organization_id?: string | null }): Promise<boolean> {
    if (workspace.organization_id === null) return false
    const plan = await planOrNothing(workspace.id)
    return !!plan && everyLevelOnKey(plan)
}

// The credit of a workspace as its app shows it, with what its organization set for it.
export async function workspaceCreditOf(workspace: NonNullable<Parameters<typeof rerunCreditOf>[0]> & { id: number }): Promise<RerunCredit> {
    const [modelsOnOrganizationKey, { credits }] = await Promise.all([runsOnOrganizationKey(workspace), workspaceFeaturesOf(workspace.id)])
    return rerunCreditOf(workspace, { modelsOnOrganizationKey, closed: !credits })
}

// With the credits closed and no level on a key, nothing pays for an included model: a call on one is refused.
export async function includedModelsClosed(workspaceId: number): Promise<boolean> {
    if ((await workspaceFeaturesOf(workspaceId)).credits) return false
    const plan = await planOrNothing(workspaceId)
    return !plan || !someLevelOnKey(plan)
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
export async function markModelKey(owner: ModelKeyHolder, keyError: string | null): Promise<void> {
    const { error } = await writeModelKeyError(owner, keyError)
    // The call to the model goes on: only the notice of the console is late.
    if (error) console.error('[organization-models] key state not saved', owner.holder, error.message)
}

function writeModelKeyError(owner: ModelKeyHolder, keyError: string | null) {
    const supabase = createServiceRoleClient()
    if (owner.holder === 'workspace') return supabase.from('workspaces').update<Database['public']['Tables']['workspaces']['Update']>({ model_key_error: keyError }).eq('id', owner.workspaceId)
    if (owner.keyId) return supabase.from('organization_model_keys').update<Database['public']['Tables']['organization_model_keys']['Update']>({ key_error: keyError }).eq('id', owner.keyId).eq('organization_id', owner.organizationId)
    return supabase.from('organizations').update<Database['public']['Tables']['organizations']['Update']>({ model_key_error: keyError }).eq('id', owner.organizationId)
}

// What the console shows of one workspace: its settings, its key, and what it may pick from.
export type WorkspaceModelsView = WorkspaceModels & {
    catalog: CatalogEntry[]
    // The organization's cap, what the workspace gets while it follows the organization.
    defaultCapUsd: number | null
    // Whether some of its models spend a key, its own or the organization's: the cap only holds those.
    onKey: boolean
}

async function readRows(ctx: OrganizationContext, workspaceId: number) {
    await requireOrganizationWorkspace(ctx, workspaceId)
    const [{ data: workspace, error }, { data: organization, error: organizationError }] = await Promise.all([
        selectMaybeSingle(ctx.supabase, 'workspaces', WORKSPACE_MODEL_COLUMNS, { id: workspaceId, organization_id: ctx.organization.id }),
        selectMaybeSingle(ctx.supabase, 'organizations', LEGACY_COLUMNS, { id: ctx.organization.id }),
    ])
    if (error || organizationError || !workspace || !organization) throw new Error(error?.message ?? organizationError?.message ?? 'workspace not found')
    return { workspace, organization, stored: await storedLevels(ctx.supabase, ctx.organization.id, workspace.ai_profile_id) }
}

export async function loadWorkspaceModels(ctx: OrganizationContext, workspaceId: number): Promise<WorkspaceModelsView> {
    const { workspace, organization, stored } = await readRows(ctx, workspaceId)
    const plan = planOf(workspaceId, { ...workspace, organization_id: ctx.organization.id }, organization, stored)
    return {
        settings: plan.settings,
        keyHint: workspace.model_key_hint,
        keyError: modelKeyErrorOf(workspace.model_key_error),
        spentThisMonthUsd: (await workspaceKeySpentThisMonth(workspaceId)) / MICROS_PER_USD,
        catalog: plan.catalog.map(({ keyId: _keyId, ...entry }) => entry),
        defaultCapUsd: organization.model_monthly_cap_micros === null ? null : organization.model_monthly_cap_micros / MICROS_PER_USD,
        onKey: plan.catalog.some(level => level.keyId !== null),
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

// The settings a workspace about to be created would get, checked before anything is made.
export async function checkWorkspaceModelSettings(ctx: OrganizationContext, settings: WorkspaceModelSettings): Promise<WorkspaceModelSettings> {
    assertModelsWritable(ctx)
    const { data: organization, error } = await selectMaybeSingle(ctx.supabase, 'organizations', LEGACY_COLUMNS, { id: ctx.organization.id })
    if (error || !organization) throw new Error(error?.message ?? 'organization not found')
    const { catalog } = levelsOnPayer((await storedLevels(ctx.supabase, ctx.organization.id, null)) ?? levelsOfColumns(ctx.organization.id, organization), null)
    return settingsWithin(workspaceModelSettingsSchema.parse(settings), catalog)
}

// Its models, cap and key spend the organization's money: owners only.
export async function saveWorkspaceModels(ctx: OrganizationContext, workspaceId: number, input: UpdateWorkspaceModels): Promise<WorkspaceModelsView> {
    assertModelsWritable(ctx)
    const change = updateWorkspaceModelsSchema.parse(input)
    const { workspace, organization, stored } = await readRows(ctx, workspaceId)
    const update: Database['public']['Tables']['workspaces']['Update'] = {}

    if (change.key === null) Object.assign(update, { model_key_sealed: null, model_key_hint: null, model_key_error: null })
    else if (change.key !== undefined) {
        await assertKeyWorks(change.key)
        await assertKeyReachesRegion(await workspaceAiRegion(workspaceId), change.key)
        Object.assign(update, { model_key_sealed: organizationModelKeySealer.seal(change.key), model_key_hint: change.key.slice(-4), model_key_error: null })
    }
    if (change.settings !== undefined) {
        // The levels it will pick from once its key has changed with the same call.
        const { catalog } = planOf(workspaceId, { ...workspace, ...update, organization_id: ctx.organization.id }, organization, stored)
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

// A picker, a pin or a page does not wait on a read that failed: the hub still refuses, call by call, what the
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
    // Where the credit pays for some levels only, each picker row says which ones it does not hold back.
    const mixed = someLevelOnKey(plan) && !everyLevelOnKey(plan)
    const organizationCatalog = (first ? [first, ...entries.filter(entry => entry !== first)] : entries).map(entry => ({ id: entry.id, label: entry.name, description: entry.description, ...(mixed && entry.keyId ? { onKey: true } : {}) }))
    return { ...list, connections: list.connections.map(connection => (connection.id === RERUN_CONNECTION_ID ? { ...connection, organizationCatalog } : connection)) }
}
