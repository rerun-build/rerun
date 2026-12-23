import { sendNotification, type NotificationEvent, type NotificationKind } from './notify.js'
import type { RunTrigger } from './context.js'
import { settleCheckin } from '../checkins/settle.js'
import { parseCheckinLog } from '../checkins/log.js'
import type { RunErrorCode, ScriptNotify } from '@rerun/contracts'
import { logger } from '../lib/logger.js'
import { listRunsByAgent } from '../db/repos/runs.js'

const FINAL_TEXT_MAX = 2000

export type RunTerminalKind = Extract<NotificationKind, 'done' | 'error'>

export type RunTerminal = {
    agentId: string
    sessionId: string
    runId: string | null
    trigger: RunTrigger
    kind: RunTerminalKind
    // Set on a run the user or the engine stopped on purpose. The hub applies the session status
    // without filing a notification: a Stop must clear the "working" state, not post "Run finished".
    cancelled?: boolean
    text?: string
    error?: string
    errorCode?: RunErrorCode | null
    usage?: unknown
    stepCount?: number
    provider?: string
    model?: string
    costMicros?: number | null
    // The run of a script routine, which has no session and no model.
    script?: { exitCode: number | null; timedOut: boolean; notify: ScriptNotify }
    // A run that stopped on a spent subscription and carries on by itself at `resumesAt`. It still
    // ends as an error, which is what a hub that does not read the pause shows.
    paused?: { resumesAt: string }
    // A routine's run in its conversation that found nothing new: it left no message there.
    outcome?: 'nothing_new'
}

// A stored run only keeps the trigger's slug, not its display name; the slug is the best label
// available when the terminal event is rebuilt outside the run loop.
export function triggerFromRun(run: { triggerSource: string | null; triggerSlug: string | null; checkinJson?: string | null }): RunTrigger {
    if (run.triggerSource === 'checkin') return { source: 'checkin', slug: run.triggerSlug ?? '', name: run.triggerSlug ?? 'checkin', reason: parseCheckinLog(run.checkinJson)?.reason ?? 'manual' }
    if (run.triggerSource === 'schedule') return { source: 'schedule', slug: run.triggerSlug ?? '', name: run.triggerSlug ?? 'schedule' }
    if (run.triggerSource === 'trigger') return { source: 'trigger', slug: run.triggerSlug ?? '', name: run.triggerSlug ?? 'trigger' }
    return { source: 'chat' }
}

function describe(terminal: RunTerminal): { event: NotificationEvent; message: string } {
    const { trigger } = terminal
    const failed = terminal.kind === 'error'
    if (trigger.source === 'schedule') {
        return {
            event: 'agent.schedule.completed',
            message: failed ? `Schedule "${trigger.name}" failed: ${terminal.error ?? 'unknown error'}` : terminal.cancelled ? `Schedule "${trigger.name}" stopped` : `Schedule "${trigger.name}" completed`,
        }
    }
    if (trigger.source === 'trigger') {
        return {
            event: 'agent.trigger.completed',
            message: failed ? `Trigger "${trigger.name}" failed: ${terminal.error ?? 'unknown error'}` : terminal.cancelled ? `Trigger "${trigger.name}" stopped` : `Trigger "${trigger.name}" completed`,
        }
    }
    return {
        event: 'agent.message.completed',
        message: failed ? `Message failed: ${terminal.error ?? 'unknown error'}` : terminal.cancelled ? 'Message stopped' : terminal.text?.trim().slice(0, 200) || 'Message completed',
    }
}

// Lost, the end of a run leaves its conversation working on the hub. Longer than a restart of the hub
// (two containers killed one after the other took 15 minutes on 22/12/2026, RER-1630).
const RUN_END_RETRY_DELAYS_MS = [30_000, 120_000, 300_000, 600_000]

// A run of the conversation started since: its own end has the last word there, and an older one sent
// late would set the conversation back to idle, or to an error, under it. A script run has no conversation.
function laterRunOf({ agentId, sessionId, runId }: RunTerminal): (() => Promise<boolean>) | undefined {
    if (!sessionId || !runId) return undefined
    return async () => {
        const [latest] = await listRunsByAgent(agentId, { sessionId, limit: 1 })
        return Boolean(latest) && latest.id !== runId
    }
}

// The one place a run announces it is over. Every terminal path goes through it: the run loop's
// settle, the cancel route when it finds an orphan, and the boot reconciliation.
export async function emitRunTerminal(terminal: RunTerminal): Promise<void> {
    // A check-in announces nothing of its own: see `checkins/settle.ts`.
    if (terminal.trigger.source === 'checkin') return settleCheckin(terminal)
    const { event, message } = describe(terminal)
    const { trigger } = terminal
    const metadata: Record<string, unknown> = {
        source: trigger.source,
        status: terminal.cancelled ? 'cancelled' : terminal.paused ? 'paused' : terminal.kind,
        stepCount: terminal.stepCount,
        usage: terminal.usage ?? null,
        provider: terminal.provider ?? null,
        model: terminal.model ?? null,
        costMicros: terminal.costMicros ?? null,
    }
    if (trigger.source === 'schedule') metadata.scheduleSlug = trigger.slug
    // So the hub leaves the title of the conversation the run carried on alone, a routine's thread included.
    if (trigger.source === 'schedule' && trigger.inConversation) metadata.inConversation = true
    if (trigger.source === 'trigger') metadata.triggerSlug = trigger.slug
    // The routine's display name on its own, so the hub writes the notification in the reader's
    // language instead of parsing the English `message`, which stays for the hubs that still do.
    const routine = trigger.source === 'schedule' || trigger.source === 'trigger'
    if (routine) metadata.sourceName = trigger.name
    // The hub titles an automated session after what its run did, from this answer: the routine's
    // name alone makes every run of it look the same in the list.
    const finalText = terminal.text?.trim()
    if (routine && finalText) metadata.finalText = finalText.slice(0, FINAL_TEXT_MAX)
    // Who sent the message, so the hub credits the run to that member rather than to the owner.
    if (trigger.source === 'chat' && trigger.author) metadata.authorId = trigger.author.id
    if (terminal.error) metadata.error = terminal.error
    if (terminal.errorCode) metadata.errorCode = terminal.errorCode
    if (terminal.paused) metadata.resumesAt = terminal.paused.resumesAt
    if (terminal.outcome) metadata.outcome = terminal.outcome
    if (terminal.script) {
        metadata.script = true
        metadata.exitCode = terminal.script.exitCode
        metadata.timedOut = terminal.script.timedOut
        // Still sent, so the hub closes the failure it may have open on this routine, but nobody is told.
        if (terminal.kind === 'done' && terminal.script.notify === 'failures') metadata.quiet = true
    }
    // The hub classifies a notification as interactive or scheduled from the top-level `source`,
    // and without it every failing cron was read as an interactive run: the "Scheduled tasks"
    // preference silenced nothing and the errors arrived under the wrong switch. `chat` is not a
    // `session_source` on the hub side, and sending it would fail validation of the whole payload,
    // so an interactive run stays null.
    // A run woken by the end of a job on a computer goes on a conversation someone had: it reads as one.
    const source = routine ? trigger.source : null
    await sendNotification({ event, kind: terminal.kind, agentId: terminal.agentId, sessionId: terminal.sessionId || null, runId: terminal.runId, message, source, metadata }, { delaysMs: RUN_END_RETRY_DELAYS_MS, superseded: laterRunOf(terminal) }).catch(err => logger.warn({ err, agent: terminal.agentId, run: terminal.runId }, 'run notification failed'))
}
