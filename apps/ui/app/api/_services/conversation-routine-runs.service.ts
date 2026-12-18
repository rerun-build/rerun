import 'server-only'
import { assertSessionInWorkspace } from '@/app/api/_auth/access'
import { resolveAgentTarget } from '@/app/api/_services/chat.service'
import { listRuns, listSchedules } from '@/lib/engine/client'
import type { EngineRun } from '@/lib/engine/types'
import { nextRunAt } from '@/lib/schedules/cron'
import type { ConversationRoutineRun, ConversationRoutineRuns } from '@rerun/contracts'

// Enough for a day of checks every ten minutes: older ones are far above what the chat has loaded.
const RUNS_READ = 150

function routineRunOf(run: EngineRun): ConversationRoutineRun | null {
    if (run.status === 'error') return { id: run.id, at: run.startedAt, outcome: 'failed', error: run.error }
    if (run.status !== 'done') return null
    return { id: run.id, at: run.startedAt, outcome: run.outcome === 'nothing_new' ? 'nothing_new' : 'wrote', error: null }
}

// The routines created in this conversation that carry on there (RER-1186), with their runs oldest first.
export async function listConversationRoutineRuns(sessionId: string): Promise<ConversationRoutineRuns> {
    const session = await assertSessionInWorkspace(sessionId)
    if (!session.engine_session_id) return { routines: [] }
    const { conn, engineAgentId } = await resolveAgentTarget(session.agent_id)
    const schedules = (await listSchedules(conn, engineAgentId)).filter(schedule => schedule.conversationId === session.engine_session_id)
    if (!schedules.length) return { routines: [] }
    const runs = (await listRuns(conn, engineAgentId, { sessionId: session.engine_session_id, limit: RUNS_READ })).filter(run => run.sessionId === session.engine_session_id && run.triggerSource === 'schedule')
    const now = new Date()
    return {
        routines: schedules.map(schedule => ({
            slug: schedule.slug,
            name: schedule.name,
            // A one-off is switched off as it fires (`markFired`): only a routine someone switched off is paused.
            enabled: schedule.enabled || (schedule.runAt !== null && schedule.lastRunAt !== null),
            nextRunAt: nextRunAt(schedule, now),
            runs: runs
                .filter(run => run.triggerSlug === schedule.slug)
                .flatMap(run => routineRunOf(run) ?? [])
                .sort((a, b) => Date.parse(a.at) - Date.parse(b.at)),
        })),
    }
}
