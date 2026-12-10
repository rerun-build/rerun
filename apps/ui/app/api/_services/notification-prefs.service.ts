import 'server-only'

import type { Database } from '@/app/api/database.types'
import type { RoutedMember } from '@/lib/notifications/routing'
import { mergeNotificationPrefs, normalizeNotificationPrefs, prefsInWorkspace, type EmailPrefs, type NotificationPrefs, type NotificationPrefsPatch } from '@/lib/notifications/prefs'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectAll, selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'
import { toJson } from '@rerun/db/json'
import type { SupabaseClient } from '@supabase/supabase-js'

type UserUpdate = Database['public']['Tables']['users']['Update']
type MemberUpdate = Database['public']['Tables']['workspace_members']['Update']
type Client = SupabaseClient<Database>

// A failed read throws: answering the defaults would let the write that follows overwrite the settings.
async function readAccountPrefs(supabase: Client, userId: string) {
    const { data, error } = await selectMaybeSingle(supabase, 'users', ['email_notification_prefs'] as const, { id: userId })
    if (error) throw new Error(error.message)
    return data?.email_notification_prefs ?? null
}

async function readStoredPrefs(supabase: Client, userId: string, workspaceId: number) {
    const [account, { data: member, error }] = await Promise.all([
        readAccountPrefs(supabase, userId),
        selectMaybeSingle(supabase, 'workspace_members', ['notification_prefs'] as const, { user_id: userId, workspace_id: workspaceId }),
    ])
    if (error) throw new Error(error.message)
    return { account, member: member?.notification_prefs ?? null }
}

async function writeAccountPrefs(supabase: Client, userId: string, prefs: NotificationPrefs): Promise<void> {
    const { error } = await supabase
        .from('users')
        .update<UserUpdate>({ email_notification_prefs: toJson(prefs) })
        .eq('id', userId)
    if (error) throw new Error(error.message)
}

export async function writeNotificationPrefs(userId: string, workspaceId: number, prefs: NotificationPrefs, supabase: Client = createServiceRoleClient()): Promise<void> {
    const { error } = await supabase
        .from('workspace_members')
        .update<MemberUpdate>({ notification_prefs: toJson(prefs) })
        .eq('user_id', userId)
        .eq('workspace_id', workspaceId)
    if (error) throw new Error(error.message)
}

export async function readNotificationPrefs(userId: string, workspaceId: number): Promise<NotificationPrefs> {
    const { account, member } = await readStoredPrefs(createServiceRoleClient(), userId, workspaceId)
    return prefsInWorkspace(account, member)
}

// The account emails are the account's; the rest is set workspace by workspace.
function splitPatch(patch: NotificationPrefsPatch) {
    const { categories, ...inWorkspace } = patch
    return { categories, inWorkspace: Object.keys(inWorkspace).length > 0 ? inWorkspace : null }
}

// The settings each of these members has in the workspace, for the notifications it sends.
export async function readMembersNotificationPrefs(supabase: Client, workspaceId: number, userIds: string[]): Promise<RoutedMember[]> {
    if (userIds.length === 0) return []
    const [{ data: users, error: usersError }, { data: members, error: membersError }] = await Promise.all([
        selectMany(supabase, 'users', ['id', 'email_notification_prefs'] as const, { id: userIds }),
        selectMany(supabase, 'workspace_members', ['user_id', 'notification_prefs'] as const, { workspace_id: workspaceId, user_id: userIds }),
    ])
    const error = usersError ?? membersError
    if (error) throw new Error(error.message)
    const memberPrefs = new Map((members ?? []).map(member => [member.user_id, member.notification_prefs]))
    return (users ?? []).map(user => ({ id: user.id, prefs: prefsInWorkspace(user.email_notification_prefs, memberPrefs.get(user.id)) }))
}

// The account emails go to the account; everything else to the member's settings in this workspace,
// starting from the account's the first time. Reading first (rather than trusting the client to send
// every key) keeps a surface that only toggles one field from clobbering the rest.
export async function patchNotificationPrefs(userId: string, workspaceId: number, patch: NotificationPrefsPatch): Promise<NotificationPrefs> {
    const supabase = createServiceRoleClient()
    const stored = await readStoredPrefs(supabase, userId, workspaceId)
    const { categories, inWorkspace } = splitPatch(patch)
    let account: unknown = stored.account
    if (categories) {
        const merged = mergeNotificationPrefs(normalizeNotificationPrefs(stored.account), { categories })
        await writeAccountPrefs(supabase, userId, merged)
        account = merged
    }
    let member: unknown = stored.member
    if (inWorkspace) {
        const merged = mergeNotificationPrefs(prefsInWorkspace(stored.account, stored.member), inWorkspace)
        await writeNotificationPrefs(userId, workspaceId, merged, supabase)
        member = merged
    }
    return prefsInWorkspace(account, member)
}

async function readOwnWorkspacePrefs(supabase: Client, userId: string) {
    const { data, error } = await selectAll(supabase, 'workspace_members', ['workspace_id', 'notification_prefs'] as const, { user_id: userId }, { column: 'workspace_id' })
    if (error) throw new Error(error.message)
    return data ?? []
}

// An unsubscribe link names no workspace: what it changes, it changes on the account and in every
// workspace the member set apart.
export async function patchNotificationPrefsEverywhere(userId: string, patch: NotificationPrefsPatch): Promise<void> {
    const supabase = createServiceRoleClient()
    const [stored, members] = await Promise.all([readAccountPrefs(supabase, userId), readOwnWorkspacePrefs(supabase, userId)])
    await writeAccountPrefs(supabase, userId, mergeNotificationPrefs(normalizeNotificationPrefs(stored), patch))
    const { inWorkspace } = splitPatch(patch)
    if (!inWorkspace) return
    for (const member of members) {
        if (member.notification_prefs == null) continue
        await writeNotificationPrefs(userId, member.workspace_id, mergeNotificationPrefs(normalizeNotificationPrefs(member.notification_prefs), inWorkspace), supabase)
    }
}

// What the unsubscribe page shows: the run email is on while any workspace still sends it.
export async function readEmailPrefsEverywhere(userId: string): Promise<EmailPrefs> {
    const supabase = createServiceRoleClient()
    const [stored, members] = await Promise.all([readAccountPrefs(supabase, userId), readOwnWorkspacePrefs(supabase, userId)])
    const account = normalizeNotificationPrefs(stored)
    const email = members.length === 0 ? account.email : members.some(member => prefsInWorkspace(stored, member.notification_prefs).email)
    return { email, categories: account.categories }
}
