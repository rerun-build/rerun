import 'server-only'

import { ownWorkspaceSettings, sessionReplaysOf, withOrganizationSetting, workspaceSettingsSchema, type WorkspaceSettings } from '@rerun/contracts'

import type { Database, Json } from '@/app/api/database.types'
import { AuthorizationError } from '@/app/api/_auth/errors'
import { assertWritable } from '@/ee/lib/organizations/writable'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

import { assignAccessProfile, defaultAccessProfile, listAccessProfiles, updateAccessProfile } from './organization-access-profiles.service'
import { requireOrganizationWorkspace, type OrganizationContext } from './organization-context.service'

// What a workspace of the organization lets its client do: its own settings, or the ones of the access
// profile it is on (`profile`). `followsDefaults`: that profile is the default one.
export type WorkspaceAccess = { followsDefaults: boolean; profile: { id: string; name: string } | null; settings: WorkspaceSettings }

export async function loadOrganizationDefaults(ctx: OrganizationContext): Promise<WorkspaceSettings> {
    return (await defaultAccessProfile(ctx)).settings
}

export async function saveOrganizationDefaults(ctx: OrganizationContext, settings: WorkspaceSettings): Promise<WorkspaceSettings> {
    return (await updateAccessProfile(ctx, (await defaultAccessProfile(ctx)).id, { settings })).settings
}

async function storedOrganizationSettings(ctx: OrganizationContext, workspaceId: number): Promise<unknown> {
    const { data, error } = await selectMaybeSingle(ctx.supabase, 'workspaces', ['organization_settings'] as const, { id: workspaceId })
    if (error) throw new Error(error.message)
    return data?.organization_settings
}

export async function loadWorkspaceAccess(ctx: OrganizationContext, workspaceId: number): Promise<WorkspaceAccess> {
    await requireOrganizationWorkspace(ctx, workspaceId)
    // Read as the hub reads it (`workspaceFeaturesOf`): the console never shows closed what the hub leaves open.
    const own = ownWorkspaceSettings(await storedOrganizationSettings(ctx, workspaceId))
    if (own) return { followsDefaults: false, profile: null, settings: own }
    const profile = (await listAccessProfiles(ctx)).find(candidate => candidate.workspaceIds.includes(workspaceId))
    if (!profile) throw new AuthorizationError('workspaceNotFound')
    return { followsDefaults: profile.isDefault, profile: { id: profile.id, name: profile.name }, settings: profile.settings }
}

// `null` puts the workspace on the organization's default profile; its models stay as they are.
export async function saveWorkspaceAccess(ctx: OrganizationContext, workspaceId: number, settings: WorkspaceSettings | null): Promise<WorkspaceAccess> {
    assertWritable(ctx)
    await requireOrganizationWorkspace(ctx, workspaceId)
    if (settings === null) {
        await assignAccessProfile(ctx, (await defaultAccessProfile(ctx)).id, [workspaceId])
        return loadWorkspaceAccess(ctx, workspaceId)
    }
    const { error } = await ctx.supabase
        .from('workspaces')
        .update<Database['public']['Tables']['workspaces']['Update']>({ organization_settings: withOrganizationSetting(await storedOrganizationSettings(ctx, workspaceId), 'features', workspaceSettingsSchema.parse(settings).features) as Json | null })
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
