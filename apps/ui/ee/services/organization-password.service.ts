import 'server-only'
import type { SupabaseClient, User } from '@supabase/supabase-js'
import { newPasswordSchema } from '@rerun/contracts'

import type { Database } from '@/app/api/database.types'
import type { OrganizationPassword, PasswordGrant, PasswordSave, PasswordSignIn, PasswordSignInAsk, PasswordWrite } from '@/lib/auth/organization-password'
import { claimPasswordAttempt } from '@/app/api/_services/email-sign-up.service'
import { reachesBeyondOrganization } from '@/ee/services/organization-reach.service'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectAll, selectCount, selectMaybeSingle } from '@/supabase/supabase-helpers'

type Client = SupabaseClient<Database>

// A password of an organization's client opens their account anywhere Supabase answers, so it is kept
// to the accounts that work in that organization alone, while it allows passwords. `password_sign_in`
// is what keeps it once the address is proven again (`drop_password_on_proven_address`).

export async function passwordSignInAllowed(organizationId: string): Promise<boolean> {
    const { data, error } = await selectMaybeSingle(createServiceRoleClient(), 'organizations', ['password_sign_in', 'status'] as const, { id: organizationId })
    if (error) throw new Error(`Could not read organization ${organizationId}: ${error.message}`)
    return data?.password_sign_in === true && data.status !== 'suspended'
}

// Null where this account may not hold a password of this organization's.
export async function passwordOfAccount(user: User, organizationId: string): Promise<OrganizationPassword | null> {
    if (!(await mayHoldPassword(createServiceRoleClient(), user, organizationId))) return null
    const own = user.app_metadata?.password_organization_id === organizationId
    const setAt = own && typeof user.app_metadata?.password_set_at === 'string' ? user.app_metadata.password_set_at : null
    return { setAt }
}

// `user` comes from a settled session: its address is proven and its second step, if any, is done. The
// flags go first: one without its password opens nothing, where a password without them would escape
// every erasure. A write Supabase refuses puts back the flags it found.
export async function setOrganizationPassword(user: User, organizationId: string, password: string, write: PasswordWrite): Promise<PasswordSave> {
    if (!newPasswordSchema.safeParse(password).success) return 'invalid'
    const supabase = createServiceRoleClient()
    if (!(await mayHoldPassword(supabase, user, organizationId))) return 'unavailable'
    await writeFlags(supabase, user.id, { password_sign_in: true, password_organization_id: organizationId, password_set_at: new Date().toISOString() })
    const refusal = await write(password).catch(async (error: unknown) => {
        await writeFlags(supabase, user.id, flagsBefore(user, organizationId))
        throw error
    })
    if (!refusal) return 'saved'
    await writeFlags(supabase, user.id, flagsBefore(user, organizationId))
    return refusal
}

type PasswordFlags = { password_sign_in: boolean; password_organization_id: string | null; password_set_at: string | null }

// The password already set by this organization keeps its own; anything else had none of its.
function flagsBefore(user: User, organizationId: string): PasswordFlags {
    const metadata = user.app_metadata ?? {}
    if (metadata.password_organization_id === organizationId) return { password_sign_in: true, password_organization_id: organizationId, password_set_at: typeof metadata.password_set_at === 'string' ? metadata.password_set_at : null }
    return { password_sign_in: metadata.password_sign_in === true, password_organization_id: null, password_set_at: null }
}

async function writeFlags(supabase: Client, userId: string, flags: PasswordFlags): Promise<void> {
    const { error } = await supabase.auth.admin.updateUserById(userId, { app_metadata: flags })
    if (error) throw new Error(error.message)
}

// The way in by password on an organization's address, on the web and in the app. `grant` asks
// Supabase with the caller's own client, which keeps the session it opens. A session the rules no
// longer allow is closed at once and its password erased: the person signs in by code again.
export async function signInWithOrganizationPassword(ask: PasswordSignInAsk, grant: () => Promise<PasswordGrant>): Promise<PasswordSignIn> {
    if (!(await claimPasswordAttempt(ask.ip, ask.organizationId, ask.email))) return 'too_many'
    const granted = await grant()
    if (granted === 'throttled') return 'too_many'
    if (!granted) return 'wrong'
    const supabase = createServiceRoleClient()
    const own = granted.user.app_metadata?.password_organization_id === ask.organizationId
    if (own && (await mayHoldPassword(supabase, granted.user, ask.organizationId))) return 'signed_in'

    await supabase.auth.admin.signOut(granted.accessToken, 'local')
    if (own) await erasePassword(supabase, ask.organizationId, granted.user.id)
    return 'wrong'
}

async function erasePassword(supabase: Client, organizationId: string, userId: string): Promise<void> {
    const { error } = await supabase.rpc('erase_organization_passwords', { p_organization_id: organizationId, p_user_id: userId })
    if (error) throw new Error(error.message)
}

async function mayHoldPassword(supabase: Client, user: User, organizationId: string): Promise<boolean> {
    if (user.is_anonymous || !user.email) return false
    if (!(await passwordSignInAllowed(organizationId))) return false
    if (!(await belongsToOrganization(supabase, user.id, organizationId))) return false
    return !(await reachesBeyondOrganization(user.id, organizationId))
}

// In its team, or a member of one of its workspaces.
async function belongsToOrganization(supabase: Client, userId: string, organizationId: string): Promise<boolean> {
    const { data: team, error: teamError } = await selectCount(supabase, 'organization_members', { organization_id: organizationId, user_id: userId })
    if (teamError) throw new Error(teamError.message)
    if (team) return true

    const { data: memberships, error } = await selectAll(supabase, 'workspace_members', ['workspace_id'] as const, { user_id: userId })
    if (error) throw new Error(error.message)
    if (memberships.length === 0) return false
    const { data: workspaces, error: workspacesError } = await selectCount(supabase, 'workspaces', { id: memberships.map(row => row.workspace_id), organization_id: organizationId })
    if (workspacesError) throw new Error(workspacesError.message)
    return (workspaces ?? 0) > 0
}
