import type { SupabaseClient } from '@supabase/supabase-js'

import type { Actor } from '@/app/api/_auth/access'
import type { Database, Json } from '@/app/api/database.types'
import { resolveAgentTarget } from '@/app/api/_services/chat.service'
import { findWorkspaceEngine } from '@/app/api/_services/workspace-engine.service'
import { toApiMessages, transformEngineMessages } from '@/lib/chat/engine-history'
import { createSchedule, getSessionMessages, listSchedules } from '@/lib/engine/client'
import { isKickoffText } from '@/lib/foreman/kickoff-marker'
import { endsWell, type StoredNotification } from '@/lib/notifications/inbound'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'
import { parseCallEnd, parseJobEnd, parseMeetingWake, parseThreadNote, stripQuote } from '@rerun/contracts'

type AgentUpdate = Database['public']['Tables']['agents']['Update']

// The first real mission of a coworker during a trial, offered to run again every morning by
// itself (RER-1199): once per coworker, in the conversation it ran in.
export type RoutineOffer = { sessionId: string; request: string; offeredAt: string; decision?: 'created' | 'dismissed' | 'not_needed'; decidedAt?: string }

// A run that used a tool did something, where a single step only answered.
const FIRST_MISSION_STEPS = 2
const EVERY_MORNING = '0 8 * * *'
const NAME_MAX = 60

function parseRoutineOffer(value: Json | null | undefined): RoutineOffer | null {
    const offer = value as Partial<RoutineOffer> | null | undefined
    return offer && typeof offer.sessionId === 'string' && typeof offer.request === 'string' && typeof offer.offeredAt === 'string' ? (offer as RoutineOffer) : null
}

// What the person asked for in the run that just ended: the last thing they wrote, in their own
// words. An install guide, a routine's own prompt, the cue that starts a conversation, the report of a
// remote job or of a call to another coworker, or a note the coworker posted is nothing to run again every morning.
async function lastRequestOf(conn: Parameters<typeof getSessionMessages>[0], engineAgentId: string, engineSessionId: string): Promise<string | null> {
    const history = toApiMessages(transformEngineMessages(await getSessionMessages(conn, engineAgentId, engineSessionId)))
    const asked = history.findLast(message => message.role === 'user')
    if (!asked || asked.metadata?.install || asked.metadata?.scheduledRun) return null
    const written = asked.parts.flatMap(part => (part.type === 'text' && typeof part.text === 'string' ? [part.text] : [])).join('\n')
    if (isKickoffText(written) || parseJobEnd(written) || parseCallEnd(written) || parseMeetingWake(written) || parseThreadNote(written)) return null
    return stripQuote(written).trim() || asked.metadata?.voice?.transcript.trim() || null
}

/**
 * Called after a chat run of a trial ends: the first one that did something leaves the offer on its
 * coworker, unless the coworker already has a routine. Never thrown, like the rest of the webhook.
 */
export async function offerRoutineAfterRun(supabase: SupabaseClient<Database>, workspaceId: number, agent: { id: string; engineAgentId: string }, notification: StoredNotification): Promise<void> {
    try {
        // A run someone stopped, or one another coworker asked for, is not a mission to offer again.
        if (notification.event !== 'agent.message.completed' || !endsWell(notification) || !notification.sessionId) return
        const { stepCount: steps, authorId } = (notification.metadata ?? {}) as { stepCount?: unknown; authorId?: unknown }
        if (typeof steps !== 'number' || steps < FIRST_MISSION_STEPS || typeof authorId !== 'string') return
        const [{ data: row }, { data: workspace }] = await Promise.all([
            selectMaybeSingle(supabase, 'agents', ['routine_offer'] as const, { id: agent.id }),
            selectMaybeSingle(supabase, 'workspaces', ['subscription_status'] as const, { id: workspaceId }),
        ])
        if (!row || row.routine_offer !== null || workspace?.subscription_status !== 'trialing') return
        const engine = await findWorkspaceEngine(workspaceId)
        if (!engine) return
        const [{ data: session }, schedules] = await Promise.all([
            selectMaybeSingle(supabase, 'sessions', ['id'] as const, { agent_id: agent.id, engine_session_id: notification.sessionId }),
            listSchedules(engine.conn, agent.engineAgentId),
        ])
        if (!session) return
        const now = new Date().toISOString()
        const request = schedules.length ? null : await lastRequestOf(engine.conn, agent.engineAgentId, notification.sessionId)
        // Nothing asked in this run leaves the coworker free to be offered its next one.
        if (!schedules.length && !request) return
        const offer: RoutineOffer = request ? { sessionId: session.id, request, offeredAt: now } : { sessionId: session.id, request: '', offeredAt: now, decision: 'not_needed', decidedAt: now }
        const { error } = await supabase
            .from('agents')
            .update<AgentUpdate>({ routine_offer: offer as unknown as Json })
            .eq('id', agent.id)
            .is('routine_offer', null)
        if (error) throw new Error(error.message)
    } catch (err) {
        console.error('[routine offer] failed to offer a routine', agent.id, err)
    }
}

/** The offer a conversation shows, still waiting on an answer, with the name of its coworker. */
export async function readRoutineOffer(agentId: string, sessionId: string): Promise<{ coworkerName: string } | null> {
    const { data } = await selectMaybeSingle(createServiceRoleClient(), 'agents', ['routine_offer', 'name'] as const, { id: agentId })
    const offer = parseRoutineOffer(data?.routine_offer)
    return data && offer && !offer.decision && offer.sessionId === sessionId ? { coworkerName: data.name } : null
}

/**
 * "Yes, every morning" makes the routine at once, from what was asked, at 8 in the person's own time;
 * "Not now" puts the offer away. Either way it never comes back. The routine is the coworker's like
 * any other: whoever may manage the coworker may make it, and it is answered from the conversation it
 * was offered in, the only one that shows it.
 */
export async function decideRoutineOffer(agentId: string, sessionId: string, decision: 'create' | 'dismiss', { timezone, actor }: { timezone: string; actor?: Actor }): Promise<{ slug: string | null } | null> {
    const supabase = createServiceRoleClient()
    const { data } = await selectMaybeSingle(supabase, 'agents', ['routine_offer'] as const, { id: agentId })
    const offer = parseRoutineOffer(data?.routine_offer)
    if (!offer || offer.decision || offer.sessionId !== sessionId) return null
    const target = decision === 'create' ? await resolveAgentTarget(agentId, 'coworkers.edit', actor) : null

    // The answer is written before the routine is made, so a second click (the web and the phone)
    // finds it taken, and given back if the routine could not be made.
    const decided: RoutineOffer = { ...offer, decision: decision === 'create' ? 'created' : 'dismissed', decidedAt: new Date().toISOString() }
    const { data: claimed, error } = await supabase
        .from('agents')
        .update<AgentUpdate>({ routine_offer: decided as unknown as Json })
        .eq('id', agentId)
        .filter('routine_offer->>decision', 'is', null)
        .select('id')
    if (error) throw new Error(error.message)
    if (!claimed?.length || !target) return claimed?.length ? { slug: null } : null

    try {
        const { data: session } = await selectMaybeSingle(supabase, 'sessions', ['title'] as const, { id: offer.sessionId })
        const name = (session?.title?.trim() || offer.request).slice(0, NAME_MAX).trim()
        const schedule = await createSchedule(target.conn, target.engineAgentId, { name, body: offer.request, cron: EVERY_MORNING, timezone })
        return { slug: schedule.slug }
    } catch (err) {
        await supabase.from('agents').update<AgentUpdate>({ routine_offer: offer as unknown as Json }).eq('id', agentId)
        throw err
    }
}
