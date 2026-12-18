import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/app/api/database.types'
import { isSubscriptionEntitled } from '@rerun/cloud/billing'
import { selectAll, selectMany } from '@/supabase/supabase-helpers'
import { toBoxScope } from '@/app/api/_auth/box-scope'
import type { WorkspaceSummary } from '@rerun/contracts'

type Client = SupabaseClient<Database>

// The workspaces the caller can switch to, as the web switcher lists them: every membership, the
// oldest first. Read with the caller's own client, so RLS scopes it.
export async function listUserWorkspaces(supabase: Client, userId: string): Promise<WorkspaceSummary[]> {
    const { data: memberships, error: membershipsError } = await selectMany(supabase, 'workspace_members', ['workspace_id', 'role', 'box_scope'] as const, { user_id: userId })
    if (membershipsError) throw membershipsError
    const roles = new Map((memberships ?? []).map(m => [m.workspace_id, m.role]))
    const scopes = new Map((memberships ?? []).map(m => [m.workspace_id, toBoxScope(m.box_scope)]))
    const ids = [...roles.keys()]
    if (ids.length === 0) return []

    const [{ data: workspaces, error }, { data: coworkers, error: coworkersError }] = await Promise.all([
        selectMany(supabase, 'workspaces', ['id', 'name', 'icon_url', 'plan', 'subscription_status'] as const, { id: ids }),
        selectAll(supabase, 'agents', ['workspace_id'] as const, { workspace_id: ids, kind: 'coworker' }),
    ])
    if (error) throw error
    if (coworkersError) throw coworkersError
    // The coworkers the caller sees in each, RLS leaving out the Boxes not open to them.
    const coworkerCounts = new Map<number, number>()
    for (const coworker of coworkers ?? []) coworkerCounts.set(coworker.workspace_id, (coworkerCounts.get(coworker.workspace_id) ?? 0) + 1)
    return (workspaces ?? [])
        .sort((a, b) => a.id - b.id)
        .map(w => ({ id: w.id, name: w.name, iconUrl: w.icon_url, plan: w.plan, subscribed: isSubscriptionEntitled(w.subscription_status), role: roles.get(w.id) ?? 'member', boxScope: scopes.get(w.id) ?? 'all', coworkerCount: coworkerCounts.get(w.id) ?? 0 }))
}
