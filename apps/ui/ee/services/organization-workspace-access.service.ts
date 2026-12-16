import 'server-only'

import { ownWorkspaceSettings, readWorkspaceSettings, sessionReplaysOf, withOrganizationSetting, workspaceSettingsSchema, type WorkspaceSettings } from '@rerun/contracts'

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

async function storedOrganizationSettings(ctx: OrganizationContext, workspaceId: number): Promise<unknown> {
    const { data, error } = await selectMaybeSingle(ctx.supabase, 'workspaces', ['organization_settings'] as const, { id: workspaceId })
    if (error) throw new Error(error.message)
    return data?.organization_settings
}

export async function loadWorkspaceAccess(ctx: OrganizationContext, workspaceId: number): Promise<WorkspaceAccess> {
    await requireOrganizationWorkspace(ctx, workspaceId)
    const [stored, defaults] = await Promise.all([storedOrganizationSettings(ctx, workspaceId), loadOrganizationDefaults(ctx)])
    // Read as the hub reads it (`workspaceFeaturesOf`): the console never shows closed what the hub leaves open.
    const own = ownWorkspaceSettings(stored)
    return own ? { followsDefaults: false, settings: own } : { followsDefaults: true, settings: defaults }
}

// `null` puts the workspace's access back on the organization's defaults; its models stay as they are.
export async function saveWorkspaceAccess(ctx: OrganizationContext, workspaceId: number, settings: WorkspaceSettings | null): Promise<WorkspaceAccess> {
    assertWritable(ctx)
    await requireOrganizationWorkspace(ctx, workspaceId)
    const parsed = settings === null ? null : workspaceSettingsSchema.parse(settings)
    const stored = await storedOrganizationSettings(ctx, workspaceId)
    const { error } = await ctx.supabase
        .from('workspaces')
        .update<Database['public']['Tables']['workspaces']['Update']>({ organization_settings: withOrganizationSetting(stored, 'features', parsed?.features ?? null) as Json | null })
        .eq('id', workspaceId)
        .eq('organization_id', ctx.organization.id)
    if (error) throw new Error(error.message)
    return loadWorkspaceAccess(ctx, workspaceId)
}

// Whether PostHog records the screen of this workspace. Its events and errors go out either way.
export async function loadWorkspaceReplays(ctx: OrganizationContext, workspaceId: number): Promise<boolean> {
    await requireOrganizationWorkspace(ctx, workspaceId)
    return sessionReplaysOf(await storedOrganizationSettings(ctx, workspaceId))
}

// Takes effect on the next page its people load.
export async function saveWorkspaceReplays(ctx: OrganizationContext, workspaceId: number, on: boolean): Promise<boolean> {
    assertWritable(ctx)
    await requireOrganizationWorkspace(ctx, workspaceId)
    const stored = await storedOrganizationSettings(ctx, workspaceId)
    const { error } = await ctx.supabase
        .from('workspaces')
        .update<Database['public']['Tables']['workspaces']['Update']>({ organization_settings: withOrganizationSetting(stored, 'replays', on ? null : false) as Json | null })
        .eq('id', workspaceId)
        .eq('organization_id', ctx.organization.id)
    if (error) throw new Error(error.message)
    return on
}
