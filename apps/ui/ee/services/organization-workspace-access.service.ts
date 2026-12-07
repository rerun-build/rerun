import 'server-only'

import { ownWorkspaceSettings, readWorkspaceSettings, withOrganizationSetting, workspaceSettingsSchema, type WorkspaceSettings } from '@rerun/contracts'

import type { Database, Json } from '@/app/api/database.types'
import { AuthorizationError } from '@/app/api/_auth/errors'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

import { requireOrganizationWorkspace, type OrganizationContext } from './organization-context.service'

// What a workspace of the organization lets its client do: its own settings, or the organization's
// defaults while it has none (`followsDefaults`).
export type WorkspaceAccess = { followsDefaults: boolean; settings: WorkspaceSettings }

export async function loadOrganizationDefaults(ctx: OrganizationContext): Promise<WorkspaceSettings> {
    const { data, error } = await selectMaybeSingle(ctx.supabase, 'organizations', ['workspace_defaults'] as const, { id: ctx.organization.id })
    if (error) throw new Error(error.message)
    return readWorkspaceSettings(data?.workspace_defaults)
}

function assertWritable(ctx: OrganizationContext): void {
    if (ctx.organization.status !== 'active') throw new AuthorizationError('organizationSuspended')
}

// The workspaces that follow the defaults take the change at once; the ones with settings of their own keep them.
export async function saveOrganizationDefaults(ctx: OrganizationContext, settings: WorkspaceSettings): Promise<WorkspaceSettings> {
    assertWritable(ctx)
    const parsed = workspaceSettingsSchema.parse(settings)
    const { error } = await ctx.supabase
        .from('organizations')
        .update<Database['public']['Tables']['organizations']['Update']>({ workspace_defaults: parsed })
        .eq('id', ctx.organization.id)
    if (error) throw new Error(error.message)
    return parsed
}

export async function loadWorkspaceAccess(ctx: OrganizationContext, workspaceId: number): Promise<WorkspaceAccess> {
    await requireOrganizationWorkspace(ctx, workspaceId)
    const [{ data, error }, defaults] = await Promise.all([selectMaybeSingle(ctx.supabase, 'workspaces', ['organization_settings'] as const, { id: workspaceId }), loadOrganizationDefaults(ctx)])
    if (error) throw new Error(error.message)
    // Read as the hub reads it (`workspaceFeaturesOf`): the console never shows closed what the hub leaves open.
    const own = ownWorkspaceSettings(data?.organization_settings)
    return own ? { followsDefaults: false, settings: own } : { followsDefaults: true, settings: defaults }
}

// `null` puts the workspace's access back on the organization's defaults; its models stay as they are.
export async function saveWorkspaceAccess(ctx: OrganizationContext, workspaceId: number, settings: WorkspaceSettings | null): Promise<WorkspaceAccess> {
    assertWritable(ctx)
    await requireOrganizationWorkspace(ctx, workspaceId)
    const parsed = settings === null ? null : workspaceSettingsSchema.parse(settings)
    const { data, error: readError } = await selectMaybeSingle(ctx.supabase, 'workspaces', ['organization_settings'] as const, { id: workspaceId })
    if (readError) throw new Error(readError.message)
    const { error } = await ctx.supabase
        .from('workspaces')
        .update<Database['public']['Tables']['workspaces']['Update']>({ organization_settings: withOrganizationSetting(data?.organization_settings, 'features', parsed?.features ?? null) as Json | null })
        .eq('id', workspaceId)
        .eq('organization_id', ctx.organization.id)
    if (error) throw new Error(error.message)
    return loadWorkspaceAccess(ctx, workspaceId)
}
