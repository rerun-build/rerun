import 'server-only'

import type { SessionStatus } from '@rerun/contracts'

import type { Database } from '@/app/api/database.types'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { inBatches, selectAll, selectInBatches, selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'

type SessionUpdate = Database['public']['Tables']['sessions']['Update']
type ServiceRoleClient = ReturnType<typeof createServiceRoleClient>

const REPLACED_BY_NEXT_RUN = new Set<SessionStatus>(['awaiting_question', 'awaiting_connector'])

// The status is the guard: a conversation answered since it was read belongs to its run.
async function setAside(supabase: ServiceRoleClient, sessionIds: string[], waitingAs: SessionStatus): Promise<string[]> {
    const released: string[] = []
    for (const batch of inBatches(sessionIds)) {
        const { data, error } = await supabase.from('sessions').update<SessionUpdate>({ status: 'idle' }).in('id', batch).eq('status', waitingAs).select('id')
        if (error) throw error
        released.push(...(data ?? []).map(row => row.id))
    }
    return released
}

// A routine opens a conversation per run, so one that asks and is not answered would ask again in a new
// one at every run (RER-1899). Its newest request stands for the earlier ones, whatever their words. A
// conversation someone wrote in is theirs and keeps its own. Answers the conversations it put to rest.
export async function setAsideEarlierRequests(supabase: ServiceRoleClient, sessionId: string, status: SessionStatus, exceptRoutine?: string): Promise<string[]> {
    if (!REPLACED_BY_NEXT_RUN.has(status)) return []
    const { data: asking, error } = await selectMaybeSingle(supabase, 'sessions', ['agent_id', 'owner_user_id', 'source', 'automation_name', 'created_at'] as const, { id: sessionId })
    if (error) throw error
    if (asking?.source !== 'schedule' || !asking.automation_name || asking.automation_name === exceptRoutine) return []

    // Only the conversations opened before this one: a notification the engine delivers late must not
    // put the newest request to rest.
    const { data: earlier, error: earlierError } = await selectAll(supabase, 'sessions', ['id'] as const, {
        agent_id: asking.agent_id,
        owner_user_id: asking.owner_user_id ?? { isNull: true },
        source: 'schedule',
        automation_name: asking.automation_name,
        status,
        created_at: { lt: asking.created_at },
        archived_at: { isNull: true },
    })
    if (earlierError) throw earlierError
    if (!earlier?.length) return []

    const { data: written, error: writtenError } = await selectInBatches(earlier.map(session => session.id), batch => selectMany(supabase, 'session_participants', ['session_id'] as const, { session_id: batch }))
    if (writtenError) throw writtenError
    const taken = new Set(written?.map(row => row.session_id))
    return setAside(supabase, earlier.map(session => session.id).filter(id => !taken.has(id)), status)
}
