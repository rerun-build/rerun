import 'server-only'

import { DEFAULT_WORKSPACE_SETTINGS, ownWorkspaceSettings, readWorkspaceSettings, withOrganizationSetting, WORKSPACE_ACCESS_PRESETS, workspaceSettingsSchema, type AccessProfile, type WorkspaceFeatures, type WorkspaceSettings } from '@rerun/contracts'

import { AuthorizationError } from '@/app/api/_auth/errors'
import type { Database, Json } from '@/app/api/database.types'
import { cleanName } from '@/ee/lib/organizations/names'
import { assertWritable } from '@/ee/lib/organizations/writable'
import { AppError } from '@/lib/i18n/action-error'
import { UNIQUE_VIOLATION } from '@/supabase/error-codes'
import { selectAll, selectMaybeSingle } from '@/supabase/supabase-helpers'

import type { OrganizationContext } from './organization-context.service'

// What the clients of an organization may use, written once under a name and given to as many of them as
// it likes. A client is on one profile, the default while it was given none, or on settings of its own.

type ProfileRow = Pick<Database['public']['Tables']['organization_access_profiles']['Row'], 'id' | 'name' | 'settings' | 'is_default' | 'created_at'>
type ProfileInsert = Database['public']['Tables']['organization_access_profiles']['Insert']
type ProfileUpdate = Database['public']['Tables']['organization_access_profiles']['Update']
type WorkspaceUpdate = Database['public']['Tables']['workspaces']['Update']

const COLUMNS = ['id', 'name', 'settings', 'is_default', 'created_at'] as const

const withoutChiefOfStaff = (features: WorkspaceFeatures): WorkspaceSettings => ({ features: { ...features, chiefOfStaff: false } })

// Stored as they are written: an agency renames them like any other.
const FIRST_NAME = 'Most clients'
const STARTERS: { name: string; settings: WorkspaceSettings }[] = [
    { name: 'Hands-on clients', settings: withoutChiefOfStaff({ ...WORKSPACE_ACCESS_PRESETS.full, billing: false }) },
    { name: 'Light-touch clients', settings: withoutChiefOfStaff(WORKSPACE_ACCESS_PRESETS.useOnly) },
]

async function readProfiles(ctx: OrganizationContext): Promise<ProfileRow[]> {
    const { data, error } = await selectAll(ctx.supabase, 'organization_access_profiles', COLUMNS, { organization_id: ctx.organization.id })
    if (error) throw new Error(error.message)
    return (data ?? []).sort((a, b) => Number(b.is_default) - Number(a.is_default) || a.created_at.localeCompare(b.created_at))
}

type ClientRow = { id: number; organization_settings: unknown; access_profile_id: string | null }

async function readClients(ctx: OrganizationContext): Promise<ClientRow[]> {
    const { data, error } = await selectAll(ctx.supabase, 'workspaces', ['id', 'organization_settings', 'access_profile_id'] as const, { organization_id: ctx.organization.id })
    if (error) throw new Error(error.message)
    return data ?? []
}

// The first profile of an organization is what it gave its clients until then. One that has set nothing
// and has no client yet also gets two more to start from.
async function ensureProfiles(ctx: OrganizationContext, clients: ClientRow[]): Promise<ProfileRow[]> {
    const existing = await readProfiles(ctx)
    if (existing.length > 0) return existing
    const { data: organization, error: readError } = await selectMaybeSingle(ctx.supabase, 'organizations', ['workspace_defaults'] as const, { id: ctx.organization.id })
    if (readError) throw new Error(readError.message)
    const untouched = !organization?.workspace_defaults && clients.length === 0
    const first = { name: FIRST_NAME, settings: organization?.workspace_defaults ? readWorkspaceSettings(organization.workspace_defaults) : DEFAULT_WORKSPACE_SETTINGS }
    // One insert gives every row the same date, and the list is ordered by it.
    const now = Date.now()
    const rows: ProfileInsert[] = [first, ...(untouched ? STARTERS : [])].map(({ name, settings }, index) => ({ organization_id: ctx.organization.id, name, settings, is_default: index === 0, created_at: new Date(now + index).toISOString() }))
    const { error } = await ctx.supabase.from('organization_access_profiles').insert<ProfileInsert>(rows)
    if (error && error.code !== UNIQUE_VIOLATION) throw new Error(error.message)
    return readProfiles(ctx)
}

const profileOf = (row: ProfileRow, clients: ClientRow[]): AccessProfile => ({
    id: row.id,
    name: row.name,
    isDefault: row.is_default,
    settings: readWorkspaceSettings(row.settings),
    workspaceIds: clients.filter(client => !ownWorkspaceSettings(client.organization_settings) && (client.access_profile_id === row.id || (row.is_default && !client.access_profile_id))).map(client => client.id),
})

export async function listAccessProfiles(ctx: OrganizationContext): Promise<AccessProfile[]> {
    const clients = await readClients(ctx)
    return (await ensureProfiles(ctx, clients)).map(row => profileOf(row, clients))
}

// The clients on settings of their own, which no profile reaches until they are put on one.
type CustomAccess = { workspaceId: number; features: WorkspaceFeatures }
export type ConsoleAccess = { profiles: AccessProfile[]; custom: CustomAccess[] }

export async function listConsoleAccess(ctx: OrganizationContext): Promise<ConsoleAccess> {
    const clients = await readClients(ctx)
    const custom = clients.flatMap(client => {
        const own = ownWorkspaceSettings(client.organization_settings)
        return own ? [{ workspaceId: client.id, features: own.features }] : []
    })
    return { profiles: (await ensureProfiles(ctx, clients)).map(row => profileOf(row, clients)), custom }
}

// Another organization's profile answers like one that does not exist.
export async function requireAccessProfile(ctx: OrganizationContext, profileId: string): Promise<AccessProfile> {
    const profile = (await listAccessProfiles(ctx)).find(candidate => candidate.id === profileId)
    if (!profile) throw new AuthorizationError('accessProfileNotFound')
    return profile
}

export async function defaultAccessProfile(ctx: OrganizationContext): Promise<AccessProfile> {
    const profile = (await listAccessProfiles(ctx)).find(candidate => candidate.isDefault)
    if (!profile) throw new Error(`Organization ${ctx.organization.id} has no default access profile`)
    return profile
}

function throwWriteError(error: { code?: string; message: string }): never {
    if (error.code === UNIQUE_VIOLATION) throw new AppError('accessProfileNameTaken')
    throw new Error(error.message)
}

export async function createAccessProfile(ctx: OrganizationContext, input: { name: string; settings: WorkspaceSettings }): Promise<AccessProfile> {
    assertWritable(ctx)
    await ensureProfiles(ctx, await readClients(ctx))
    const { data, error } = await ctx.supabase
        .from('organization_access_profiles')
        .insert<ProfileInsert>({ organization_id: ctx.organization.id, name: cleanName(input.name), settings: workspaceSettingsSchema.parse(input.settings) })
        .select('id')
        .single()
    if (error) throwWriteError(error)
    return requireAccessProfile(ctx, data.id)
}

export type AccessProfileChange = { name?: string; settings?: WorkspaceSettings; isDefault?: true }

// Every client on it takes the change at once.
export async function updateAccessProfile(ctx: OrganizationContext, profileId: string, { name, settings, isDefault }: AccessProfileChange): Promise<AccessProfile> {
    assertWritable(ctx)
    await requireAccessProfile(ctx, profileId)
    if (name !== undefined || settings !== undefined) {
        const change: ProfileUpdate = { ...(name !== undefined && { name: cleanName(name) }), ...(settings !== undefined && { settings: workspaceSettingsSchema.parse(settings) }), updated_at: new Date().toISOString() }
        const { error } = await ctx.supabase.from('organization_access_profiles').update<ProfileUpdate>(change).eq('id', profileId).eq('organization_id', ctx.organization.id)
        if (error) throwWriteError(error)
    }
    if (isDefault) {
        const { error } = await ctx.supabase.rpc('make_access_profile_default', { p_organization_id: ctx.organization.id, p_profile_id: profileId })
        if (error) throw new Error(error.message)
    }
    return requireAccessProfile(ctx, profileId)
}

export async function deleteAccessProfile(ctx: OrganizationContext, profileId: string): Promise<void> {
    assertWritable(ctx)
    const profile = await requireAccessProfile(ctx, profileId)
    if (profile.isDefault) throw new AppError('accessProfileDefault')
    if (profile.workspaceIds.length > 0) throw new AppError('accessProfileInUse')
    const { error } = await ctx.supabase.from('organization_access_profiles').delete().eq('id', profileId).eq('organization_id', ctx.organization.id)
    if (error) throw new Error(error.message)
}

// A client leaves the profile it was on, or the settings of its own. Its models stay as they are.
export async function assignAccessProfile(ctx: OrganizationContext, profileId: string, workspaceIds: number[]): Promise<AccessProfile> {
    assertWritable(ctx)
    await requireAccessProfile(ctx, profileId)
    const clients = new Map((await readClients(ctx)).map(client => [client.id, client]))
    const moving = [...new Set(workspaceIds)].map(id => {
        const client = clients.get(id)
        if (!client) throw new AuthorizationError('workspaceNotFound')
        return client
    })
    for (const client of moving) {
        const own = ownWorkspaceSettings(client.organization_settings) ? { organization_settings: withOrganizationSetting(client.organization_settings, 'features', null) as Json | null } : {}
        const { error } = await ctx.supabase.from('workspaces').update<WorkspaceUpdate>({ access_profile_id: profileId, ...own }).eq('id', client.id).eq('organization_id', ctx.organization.id)
        if (error) throw new Error(error.message)
    }
    return requireAccessProfile(ctx, profileId)
}
