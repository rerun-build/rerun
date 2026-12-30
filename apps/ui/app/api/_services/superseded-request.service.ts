import 'server-only'

import { agentKindPolicy, hitlInputIsUsable, isRecord, parseHitlReply, pendingQuestions, type SessionStatus } from '@rerun/contracts'

import type { Database } from '@/app/api/database.types'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { inBatches, selectAll, selectInBatches, selectMany, selectMaybeSingle, selectMaybeSingleWithJoins } from '@/supabase/supabase-helpers'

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

const normalized = (text: string) => text.trim().replace(/\s+/g, ' ').toLowerCase()

// Every question of the card, not the summary the notification shows ("… (+2 more)"): two cards that
// open on the same question may go on differently.
function questionKeyOf(metadata: unknown): string | null {
    const input = isRecord(metadata) && isRecord(metadata.input) ? metadata.input : null
    if (!input || !hitlInputIsUsable('question', input)) return null
    return JSON.stringify(pendingQuestions(input).map(item => normalized(item.question)))
}

// The question each conversation asked last, by engine session.
async function lastQuestionsOf(supabase: ServiceRoleClient, agentId: string, engineSessionIds: string[]): Promise<Map<string, string | null>> {
    const { data, error } = await selectInBatches(engineSessionIds, batch =>
        selectMany(supabase, 'notifications', ['engine_session_id', 'metadata'] as const, { agent_id: agentId, kind: 'question', engine_session_id: batch }, { column: 'notified_at', ascending: false }),
    )
    if (error) throw error
    const questions = new Map<string, string | null>()
    for (const row of data ?? []) {
        if (row.engine_session_id && !questions.has(row.engine_session_id)) questions.set(row.engine_session_id, questionKeyOf(row.metadata))
    }
    return questions
}

// A card sent back with every question skipped has answered nothing.
export function answersQuestion(text: string): boolean {
    const reply = parseHitlReply(text)
    return reply?.kind === 'question' && reply.answers.some(({ answers, attachments }) => answers.length > 0 || !!attachments?.length)
}

// A coworker that asked the very same thing in several conversations has its answer once one of them is
// answered. The conversations of the Chief of Staff are each member's own: nobody answers for another.
export async function setAsideSameQuestion(sessionId: string): Promise<void> {
    const supabase = createServiceRoleClient()
    const { data: answered, error } = await selectMaybeSingleWithJoins(supabase, 'sessions', ['agent_id', 'engine_session_id'] as const, { agent: { table: 'agents', foreignKey: 'agent_id', columns: ['kind'] } } as const, { id: sessionId })
    if (error) throw error
    if (!answered || agentKindPolicy(answered.agent.kind).conversations !== 'shared') return

    const { data: waiting, error: waitingError } = await selectAll(supabase, 'sessions', ['id', 'engine_session_id'] as const, { agent_id: answered.agent_id, status: 'awaiting_question', id: { neq: sessionId }, archived_at: { isNull: true } })
    if (waitingError) throw waitingError
    if (!waiting?.length) return

    const questions = await lastQuestionsOf(supabase, answered.agent_id, [answered.engine_session_id, ...waiting.map(session => session.engine_session_id)])
    const question = questions.get(answered.engine_session_id)
    if (!question) return
    await setAside(supabase, waiting.filter(session => questions.get(session.engine_session_id) === question).map(session => session.id), 'awaiting_question')
}
