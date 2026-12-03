import 'server-only'

import { cache } from 'react'
import { FULL_ACCESS, effectiveWorkspaceFeatures, readWorkspaceSettings, type WorkspaceFeature, type WorkspaceFeatures } from '@rerun/contracts'

import { AccessDeniedError, type Actor } from '@/app/api/_auth/access'
import { requireWorkspaceContext, type WorkspaceContext } from '@/app/api/_auth/ownership'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'
import { meetsNeed, toolFeatureNeeds, type FeatureNeed } from './feature-tools'

export class FeatureUnavailableError extends AccessDeniedError {
    constructor() {
        super('featureUnavailable')
        this.name = 'FeatureUnavailableError'
    }
}

// What the client of a workspace may do, as its organization set it. A workspace no organization runs
// has everything. Read with the service role: a member never reads its organization's row.
export const workspaceFeaturesOf = cache(async (workspaceId: number): Promise<WorkspaceFeatures> => {
    const supabase = createServiceRoleClient()
    const { data: workspace } = await selectMaybeSingle(supabase, 'workspaces', ['organization_id', 'organization_settings'] as const, { id: workspaceId })
    if (!workspace?.organization_id) return FULL_ACCESS
    if (workspace.organization_settings) return effectiveWorkspaceFeatures(readWorkspaceSettings(workspace.organization_settings).features)
    const { data: organization } = await selectMaybeSingle(supabase, 'organizations', ['workspace_defaults'] as const, { id: workspace.organization_id })
    return effectiveWorkspaceFeatures(readWorkspaceSettings(organization?.workspace_defaults).features)
})

// The organization's own team sets up what its client does not see: nothing is held back from it.
export function isOrganizationStaff(actor: Pick<Actor, 'kind'> & { organizationStaff?: boolean }): boolean {
    return actor.kind === 'user' && !!actor.organizationStaff
}

export async function featuresForActor(actor: Actor): Promise<WorkspaceFeatures> {
    return isOrganizationStaff(actor) ? FULL_ACCESS : workspaceFeaturesOf(actor.workspaceId)
}

export async function assertActorNeeds(actor: Actor, needs: FeatureNeed[]): Promise<void> {
    if (!needs.length) return
    const features = await featuresForActor(actor)
    if (!needs.every(need => meetsNeed(features, need))) throw new FeatureUnavailableError()
}

export function assertActorFeature(actor: Actor, feature: WorkspaceFeature): Promise<void> {
    return assertActorNeeds(actor, [{ feature }])
}

export function assertActorCoworkerConfig(actor: Actor, level: 'view' | 'edit'): Promise<void> {
    return assertActorNeeds(actor, [{ coworkerConfig: level }])
}

// A tool of the account server, the Chief of Staff or a coworker's hub, with the arguments it came with.
export function assertToolAllowed(actor: Actor, tool: string, args?: Record<string, unknown>): Promise<void> {
    return assertActorNeeds(actor, toolFeatureNeeds(tool, args))
}

// The session's context, once the feature is open to it.
export async function requireFeatureContext(feature: WorkspaceFeature): Promise<WorkspaceContext> {
    const ctx = await requireWorkspaceContext()
    await assertContextNeeds(ctx, [{ feature }])
    return ctx
}

export async function requireCoworkerConfigContext(level: 'view' | 'edit'): Promise<WorkspaceContext> {
    const ctx = await requireWorkspaceContext()
    await assertContextNeeds(ctx, [{ coworkerConfig: level }])
    return ctx
}

export async function assertContextNeeds(ctx: Pick<WorkspaceContext, 'workspace' | 'organizationStaff'>, needs: FeatureNeed[]): Promise<void> {
    if (ctx.organizationStaff || !needs.length) return
    const features = await workspaceFeaturesOf(ctx.workspace.id)
    if (!needs.every(need => meetsNeed(features, need))) throw new FeatureUnavailableError()
}

export function assertContextFeature(ctx: Pick<WorkspaceContext, 'workspace' | 'organizationStaff'>, feature: WorkspaceFeature): Promise<void> {
    return assertContextNeeds(ctx, [{ feature }])
}
