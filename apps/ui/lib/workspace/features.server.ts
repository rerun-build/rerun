import 'server-only'

import { cache } from 'react'
import { FULL_ACCESS, effectiveWorkspaceFeatures, organizationStaffFeatures, ownWorkspaceSettings, readWorkspaceSettings, type WorkspaceFeature, type WorkspaceFeatures } from '@rerun/contracts'

import type { Database } from '@/app/api/database.types'
import { AccessDeniedError, MissingPermissionError, can, type Actor } from '@/app/api/_auth/access'
import { requireWorkspaceContext, type WorkspaceContext } from '@/app/api/_auth/ownership'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { memoizedPerRequest } from '@/lib/server/request-memo'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'
import { meetsNeed, toolFeatureNeeds, toolPermission, type FeatureNeed } from './feature-tools'

export class FeatureUnavailableError extends AccessDeniedError {
    constructor() {
        super('featureUnavailable')
        this.name = 'FeatureUnavailableError'
    }
}

// A read that failed opens nothing: without it, a restricted client would be given everything.
const unreadable = (error: { message: string }) => new Error(`Could not read what this workspace may do: ${error.message}`)

type OrganizationColumns = Pick<Database['public']['Tables']['workspaces']['Row'], 'organization_id' | 'organization_settings' | 'access_profile_id'>

// The same answer as `workspaceFeaturesOf`, for a caller that already holds the workspace row.
export async function featuresOfWorkspaceRow(workspace: OrganizationColumns | null): Promise<WorkspaceFeatures> {
    if (!workspace?.organization_id) return FULL_ACCESS
    const own = ownWorkspaceSettings(workspace.organization_settings)
    if (own) return effectiveWorkspaceFeatures(own.features)
    const supabase = createServiceRoleClient()
    if (workspace.access_profile_id) {
        const { data: profile, error } = await selectMaybeSingle(supabase, 'organization_access_profiles', ['settings'] as const, { id: workspace.access_profile_id, organization_id: workspace.organization_id })
        if (error) throw unreadable(error)
        if (profile) return effectiveWorkspaceFeatures(readWorkspaceSettings(profile.settings).features)
    }
    // The settings of the default profile, which the database keeps there.
    const { data: organization, error } = await selectMaybeSingle(supabase, 'organizations', ['workspace_defaults'] as const, { id: workspace.organization_id })
    if (error) throw unreadable(error)
    return effectiveWorkspaceFeatures(readWorkspaceSettings(organization?.workspace_defaults).features)
}

// What the client of a workspace may do, as its organization set it. A workspace no organization runs
// has everything. Read with the service role: a member never reads its organization's row.
export const workspaceFeaturesOf = memoizedPerRequest(cache(async (workspaceId: number): Promise<WorkspaceFeatures> => {
    const { data: workspace, error } = await selectMaybeSingle(createServiceRoleClient(), 'workspaces', ['organization_id', 'organization_settings', 'access_profile_id'] as const, { id: workspaceId })
    if (error) throw unreadable(error)
    return featuresOfWorkspaceRow(workspace)
}))

// The organization's own team sets up what its client does not see: nothing is held back from it but a
// Chief of Staff the workspace was not given, which would only be refused there.
export async function staffFeaturesOf(workspaceId: number): Promise<WorkspaceFeatures> {
    return organizationStaffFeatures(await workspaceFeaturesOf(workspaceId))
}

function isOrganizationStaff(actor: Pick<Actor, 'kind'> & { organizationStaff?: boolean }): boolean {
    return actor.kind === 'user' && !!actor.organizationStaff
}

export async function featuresForActor(actor: Actor): Promise<WorkspaceFeatures> {
    return isOrganizationStaff(actor) ? staffFeaturesOf(actor.workspaceId) : workspaceFeaturesOf(actor.workspaceId)
}

// What a turn takes of its sender's workspace: a closed model choice runs each coworker on its own
// model, and a hidden make-up has the coworker keep it to itself.
// A caller that already holds the workspace row skips the read when no organization runs it.
export async function turnRulesFor(actor: Actor, workspace?: { organization_id: string | null }): Promise<{ modelChoice: boolean; privateSetup: boolean }> {
    const features = workspace && !workspace.organization_id ? FULL_ACCESS : await featuresForActor(actor)
    return { modelChoice: features.modelPicker, privateSetup: features.coworkerConfig === 'hidden' }
}

async function assertActorNeeds(actor: Actor, needs: FeatureNeed[]): Promise<void> {
    if (!needs.length) return
    const features = await featuresForActor(actor)
    if (!needs.every(need => meetsNeed(features, need))) throw new FeatureUnavailableError()
}

export function assertActorFeature(actor: Actor, feature: WorkspaceFeature): Promise<void> {
    return assertActorNeeds(actor, [{ feature }])
}

// A tool of the account server, the Chief of Staff or a coworker's hub, with the arguments it came with:
// the organization leaves it open and the caller's role holds what it needs.
export async function assertToolAllowed(actor: Actor, tool: string, args?: Record<string, unknown>): Promise<void> {
    await assertActorNeeds(actor, toolFeatureNeeds(tool, args))
    const permission = toolPermission(tool)
    if (permission && !can(actor, permission)) throw new MissingPermissionError(permission)
}

// The session's context, once what the call needs is open to it.
export async function requireContextWith(needs: FeatureNeed[]): Promise<WorkspaceContext> {
    const ctx = await requireWorkspaceContext()
    await assertContextNeeds(ctx, needs)
    return ctx
}

export function requireFeatureContext(feature: WorkspaceFeature): Promise<WorkspaceContext> {
    return requireContextWith([{ feature }])
}

export function requireCoworkerConfigContext(level: 'view' | 'edit'): Promise<WorkspaceContext> {
    return requireContextWith([{ coworkerConfig: level }])
}

export async function assertContextNeeds(ctx: Pick<WorkspaceContext, 'workspace' | 'organizationStaff'>, needs: FeatureNeed[]): Promise<void> {
    if (ctx.organizationStaff || !needs.length) return
    // A workspace no organization runs has everything, and the session already read that.
    const features = ctx.workspace.organization_id ? await workspaceFeaturesOf(ctx.workspace.id) : FULL_ACCESS
    if (!needs.every(need => meetsNeed(features, need))) throw new FeatureUnavailableError()
}

export function assertContextFeature(ctx: Pick<WorkspaceContext, 'workspace' | 'organizationStaff'>, feature: WorkspaceFeature): Promise<void> {
    return assertContextNeeds(ctx, [{ feature }])
}
