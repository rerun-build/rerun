import 'server-only'

import { aiDataSchema, effectiveAiData, organizationAiDataSchema, ownAiData, readOrganizationAiData, withSetBy, type AiDataSettings, type AiRegion, type OrganizationAiData } from '@rerun/contracts'

import type { Database } from '@/app/api/database.types'
import { AuthorizationError } from '@/app/api/_auth/errors'
import { assertHubKeysReach, assertWorkspaceKeysReach } from '@/app/api/_services/ai-data.service'
import { assertKeyReachesRegion } from '@/lib/ai/region-models'
import { forgetWorkspaceAiData } from '@/lib/workspace/ai-data.server'
import { selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'

import { requireOrganizationWorkspace, type OrganizationContext } from './organization-context.service'
import { organizationModelKeySealer } from './organization-models.service'

// What one workspace of the organization runs with: its own choice, or the organization's default while
// it has none (`followsDefaults`).
export type WorkspaceAiDataOfOrganization = { followsDefaults: boolean; settings: AiDataSettings }

function assertWritable(ctx: OrganizationContext): void {
    if (ctx.organization.status !== 'active') throw new AuthorizationError('organizationSuspended')
}

async function storedOrganization(ctx: OrganizationContext) {
    const { data, error } = await selectMaybeSingle(ctx.supabase, 'organizations', ['ai_data', 'model_source', 'model_key_sealed'] as const, { id: ctx.organization.id })
    if (error || !data) throw new Error(error?.message ?? 'organization not found')
    return data
}

// The key that pays for the route: the organization's own when it uses one, Rerun's otherwise. A key
// whose OpenRouter account is not Business is turned away by a regional address.
export async function assertOrganizationKeyReaches(ctx: OrganizationContext, region: AiRegion): Promise<void> {
    if (region === 'global') return
    const stored = await storedOrganization(ctx)
    const ownKey = stored.model_source === 'own_key' && stored.model_key_sealed ? organizationModelKeySealer.open(stored.model_key_sealed) : null
    if (!ownKey) return assertHubKeysReach(region)
    await assertKeyReachesRegion(region, ownKey)
}

export async function loadOrganizationAiData(ctx: OrganizationContext): Promise<OrganizationAiData> {
    return readOrganizationAiData((await storedOrganization(ctx)).ai_data)
}

// The keys a new default route would spend: the organization's (or the hub's), and the own key of
// every workspace that follows the default.
async function assertDefaultKeysReach(ctx: OrganizationContext, defaults: OrganizationAiData): Promise<void> {
    await assertOrganizationKeyReaches(ctx, defaults.region)
    const { data, error } = await selectMany(ctx.supabase, 'workspaces', ['ai_data', 'model_key_sealed'] as const, { organization_id: ctx.organization.id })
    if (error) throw new Error(error.message)
    const following = (data ?? []).filter(workspace => workspace.model_key_sealed && ownAiData(workspace.ai_data, defaults) === null)
    const keys = new Set(following.map(workspace => organizationModelKeySealer.open(workspace.model_key_sealed!)))
    for (const key of keys) await assertKeyReachesRegion(defaults.region, key)
}

// The default of every workspace that has no choice of its own, and whether their admins may change it.
// The keys are checked when more workspaces would take the route: a new route, or a lock that brings
// back the ones their admins had moved.
export async function saveOrganizationAiData(ctx: OrganizationContext, input: OrganizationAiData): Promise<OrganizationAiData> {
    if (ctx.role !== 'owner') throw new AuthorizationError('organizationOwnerOnly')
    assertWritable(ctx)
    const parsed = organizationAiDataSchema.parse(input)
    const stored = readOrganizationAiData((await storedOrganization(ctx)).ai_data)
    const followedBy = parsed.region !== stored.region || (stored.workspacesMayChange && !parsed.workspacesMayChange)
    if (followedBy && parsed.region !== 'global') await assertDefaultKeysReach(ctx, parsed)
    const { error } = await ctx.supabase.from('organizations').update<Database['public']['Tables']['organizations']['Update']>({ ai_data: parsed }).eq('id', ctx.organization.id)
    if (error) throw new Error(error.message)
    forgetWorkspaceAiData()
    return parsed
}

export async function loadWorkspaceAiDataFor(ctx: OrganizationContext, workspaceId: number): Promise<WorkspaceAiDataOfOrganization> {
    await requireOrganizationWorkspace(ctx, workspaceId)
    const [{ data, error }, organization] = await Promise.all([selectMaybeSingle(ctx.supabase, 'workspaces', ['ai_data'] as const, { id: workspaceId }), storedOrganization(ctx)])
    if (error) throw new Error(error.message)
    return { followsDefaults: ownAiData(data?.ai_data, organization.ai_data) === null, settings: effectiveAiData(data?.ai_data, organization.ai_data) }
}

// `null` puts the workspace back on the organization's default.
export async function saveWorkspaceAiDataFor(ctx: OrganizationContext, workspaceId: number, settings: AiDataSettings | null): Promise<WorkspaceAiDataOfOrganization> {
    assertWritable(ctx)
    const parsed = settings === null ? null : aiDataSchema.parse(settings)
    const before = await loadWorkspaceAiDataFor(ctx, workspaceId)
    if (parsed && parsed.region !== before.settings.region) await assertWorkspaceKeysReach(workspaceId, parsed.region)
    const { error } = await ctx.supabase
        .from('workspaces')
        .update<Database['public']['Tables']['workspaces']['Update']>({ ai_data: parsed && withSetBy(parsed, 'organization') })
        .eq('id', workspaceId)
        .eq('organization_id', ctx.organization.id)
    if (error) throw new Error(error.message)
    forgetWorkspaceAiData(workspaceId)
    return loadWorkspaceAiDataFor(ctx, workspaceId)
}
