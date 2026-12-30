import { buildCallEndMessage, parseCallEnd, sleep, visibleText, type CallEndState } from '@rerun/contracts'
import type { ModelMessage } from 'ai'
import { agentExists } from '../agents/loader.js'
import { getAgent } from '../agents/registry.js'
import { listMessages } from '../db/repos/messages.js'
import { listRunsByAgent } from '../db/repos/runs.js'
import { getSession, isArchived } from '../db/repos/sessions.js'
import { newId } from '../lib/ids.js'
import { logger } from '../lib/logger.js'
import { findPendingHitl } from '../tools/builtin/hitl.js'
import { conversationDeadline, waitForFreeConversation, type ConversationWait } from './conversation-free.js'
import type { RunTrigger } from './context.js'
import { startHeadlessRun } from './headless-run.js'
import type { RunOutcome } from './loop.js'
import { HUB_RETRY_MS, wakeRights } from './person-access.js'
import { claimSession, releaseSession } from './run-control.js'

// A coworker that sends another one a task with call_agent and moves on never hears of it again: when
// that task fails, or ends only after the person answered what the called coworker asked, nobody picks
// it up (RER-1303). The caller is woken in the conversation it sent the task from, once per outcome,
// with what happened, as the end of a job on a computer wakes the coworker that started it. The wake
// waits for that conversation to be free: a run in flight finishes first, a card waiting for the person
// is answered first.

// `endedAt`: when the run let its thread go. A call queued behind it lands in the thread right after,
// and is not what this run answered.
export type CallRunEnd = { agentId: string; agentName: string; sessionId: string; trigger: RunTrigger; outcome: RunOutcome; text?: string; endedAt?: string }

export type CallEndDeps = ConversationWait & { start?: typeof startHeadlessRun }

const SENT_LENGTH = 600
const ANSWER_LENGTH = 4_000

type ChatTrigger = Extract<RunTrigger, { source: 'chat' }>

// The first run of a call reports a failure only to a caller that did not wait: one that waited got it
// back from call_agent. A later run is one a person started in the call's conversation: it counts only
// when it answered a card the call stopped on (`answeredACard`).
function callEndOf(trigger: ChatTrigger, outcome: RunOutcome): CallEndState | null {
    if (trigger.calledBy) return !trigger.calledBy.waiting && !trigger.calledBy.reply && outcome.kind === 'error' ? 'failed' : null
    if (!trigger.author) return null
    if (outcome.kind === 'error') return 'failed'
    return outcome.kind === 'done' ? 'answered' : null
}

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}…` : text)

type MessageRow = Awaited<ReturnType<typeof listMessages>>[number]

const textOf = (row: MessageRow) => visibleText(JSON.parse(row.contentJson), '\n').trim()

// The last message the caller sent: every call of one conversation carries on the same thread (RER-1645),
// and a person's answer to a card or the wake of a call the coworker made from there is not it.
function sentMessage(rows: MessageRow[]): string {
    const sent = rows.findLast(row => row.role === 'user' && !row.authorId && !parseCallEnd(textOf(row)))
    return sent ? textOf(sent) : ''
}

// What a wake reports: the end of one call, named by the message its run answered (the caller's, or
// the person's answer to a card) and its outcome. Every call of a conversation shares one thread, so
// the thread alone no longer tells one call from the next.
function endKeyOf(rows: MessageRow[], state: CallEndState): string {
    const answered = rows.findLast(row => row.role === 'user')
    return `${answered?.id ?? 'none'}:${state}`
}

function reportOf(end: CallRunEnd, state: CallEndState, rows: MessageRow[]): string {
    if (state === 'answered') {
        const answer = end.text?.trim() || '(no written answer: read its conversation)'
        return [`${end.agentName} finished what you sent it, after the user answered it. Its answer:`, clip(answer, ANSWER_LENGTH), 'Carry on with the task it was for, and tell the user what came out of it.'].join('\n\n')
    }
    const sent = sentMessage(rows)
    return [
        `The task you sent ${end.agentName} with call_agent failed: ${end.outcome.error ?? 'its run ended in an error'}.`,
        sent ? `What you sent it:\n${clip(sent, SENT_LENGTH)}` : '',
        `Decide now: do that part yourself, hand it to another coworker, or tell the user what blocks it and what they must do. Do not call ${end.agentName} again for it in this run.`,
    ]
        .filter(Boolean)
        .join('\n\n')
}

function answeredACard(rows: MessageRow[]): boolean {
    const messages = rows.map(row => ({ role: row.role, content: JSON.parse(row.contentJson) })) as ModelMessage[]
    const asked = messages.findLastIndex(message => message.role === 'user')
    return asked > 0 && findPendingHitl(messages.slice(0, asked)) !== null
}

// The wake run of an end carries its key as its trigger slug (`preparation.ts`): one wake per end, even
// once the engine restarted.
async function alreadyWoken(caller: { agentId: string; sessionId: string }, endKey: string): Promise<boolean> {
    return (await listRunsByAgent(caller.agentId, { sessionId: caller.sessionId, triggerSlug: endKey, limit: 1 })).length > 0
}

// The ends being delivered, by `endKeyOf`: a wake can wait hours for its caller.
const delivering = new Set<string>()

// The woken run stays in the chain of the call that failed, so a coworker cannot hop from one failed call
// to the next without end (RER-409). A person in the loop starts afresh.
function wakeTrigger(end: CallRunEnd & { trigger: ChatTrigger }, state: CallEndState, endKey: string): RunTrigger {
    const { calledBy, callableAgentIds, permissions, brainReader } = end.trigger
    return {
        source: 'call_end',
        coworker: end.agentId,
        callSessionId: end.sessionId,
        failed: state === 'failed',
        endKey,
        ...(calledBy?.fromGeneral ? { general: true as const } : {}),
        ...(calledBy ? { chain: [...calledBy.chain, end.agentId] } : {}),
        ...(callableAgentIds ? { callableAgentIds } : {}),
        ...(permissions ? { permissions } : {}),
        ...(end.trigger.privateSetup ? { privateSetup: true } : {}),
        ...(brainReader ? { brainReader } : {}),
    }
}

export async function wakeCallerOnCallEnd(end: CallRunEnd, deps: CallEndDeps = {}): Promise<void> {
    const { trigger } = end
    if (trigger.source !== 'chat') return
    const state = callEndOf(trigger, end.outcome)
    if (!state) return
    const call = await getSession(end.agentId, end.sessionId)
    if (call?.source !== 'agent' || !call.originAgentId || !call.originSessionId) return
    const rows = (await listMessages(end.agentId, end.sessionId)).filter(row => !end.endedAt || row.createdAt <= end.endedAt)
    if (!trigger.calledBy && !answeredACard(rows)) return
    const caller = { agentId: call.originAgentId, sessionId: call.originSessionId }
    const key = endKeyOf(rows, state)
    if (delivering.has(key)) return
    delivering.add(key)
    try {
        const message = buildCallEndMessage({ coworker: end.agentName, callSessionId: end.sessionId, state, report: reportOf(end, state, rows) })
        if (!agentExists(caller.agentId)) return
        const wait = { ...deps, until: conversationDeadline(deps) }
        for (;;) {
            // Claimed before the run starts, as a routine does: two calls that fail together would otherwise
            // wake two runs side by side in one conversation.
            const runId = newId()
            do {
                if (!(await waitForFreeConversation(caller.agentId, caller.sessionId, wait))) return logger.warn({ ...caller, call: end.sessionId }, 'call end not delivered: the conversation stayed busy')
                if (!agentExists(caller.agentId)) return
            } while (claimSession(caller.sessionId, runId))
            let started = false
            try {
                if (isArchived(await getSession(caller.agentId, caller.sessionId))) return
                if (await alreadyWoken(caller, key)) return
                const agent = await getAgent(caller.agentId)
                if (!agent.config.enabled) return
                const rights = await wakeRights(caller.agentId, wakeTrigger({ ...end, trigger }, state, key))
                if (rights.state === 'refused') return
                if (rights.state === 'ready') {
                    await (deps.start ?? startHeadlessRun)(agent, caller.sessionId, message, undefined, rights.trigger, { runId })
                    started = true
                    return
                }
            } finally {
                if (!started) releaseSession(runId)
            }
            if (Date.now() > wait.until) return logger.warn({ ...caller, call: end.sessionId }, 'call end not delivered: the hub did not answer')
            await sleep(deps.pollMs ?? HUB_RETRY_MS)
        }
    } finally {
        delivering.delete(key)
    }
}
