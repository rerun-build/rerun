import type { Database } from '@/app/api/database.types'
import { countWorkspaceMembers } from '@/app/api/_auth/workspace-members'
import { createServiceRoleClient } from '@/supabase/serviceRole'

type ActiveDayInsert = Database['public']['Tables']['user_active_days']['Insert']

// What this process already wrote today: a tab beating twice a minute is one write a day. Bounded,
// so a long-lived process does not keep every day it saw.
const written = new Set<string>()
const MAX_REMEMBERED = 50_000

// The day someone had the web app open on a workspace, counted once per person, workspace and day.
// The workspace comes from the tab, so it is only counted for a member of it. Never in the way of
// the heartbeat: a failure costs a line in the log and a second try on the next beat.
export async function recordActiveDay(userId: string, workspaceId: number, now = new Date()): Promise<void> {
    const day = now.toISOString().slice(0, 10)
    const key = `${day}:${workspaceId}:${userId}`
    if (written.has(key)) return
    if (written.size >= MAX_REMEMBERED) written.clear()
    written.add(key)
    try {
        const supabase = createServiceRoleClient()
        const { data: members, error: memberError } = await countWorkspaceMembers(supabase, { user_id: userId, workspace_id: workspaceId })
        if (memberError) throw new Error(memberError.message)
        if (!members) return
        const { error } = await supabase.from('user_active_days').upsert<ActiveDayInsert>({ user_id: userId, workspace_id: workspaceId, day }, { onConflict: 'user_id,workspace_id,day', ignoreDuplicates: true })
        if (error) throw new Error(error.message)
    } catch (err) {
        written.delete(key)
        console.warn('[presence] could not count the active day', err)
    }
}
