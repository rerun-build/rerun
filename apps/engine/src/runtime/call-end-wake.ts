import { buildCallEndMessage, parseCallEnd, visibleText, type CallEndState } from '@rerun/contracts'
import type { ModelMessage } from 'ai'
import { agentExists } from '../agents/loader.js'
import { getAgent } from '../agents/registry.js'
import { listMessages } from '../db/repos/messages.js'
import { getSession, isArchived } from '../db/repos/sessions.js'
import { newId } from '../lib/ids.js'
import { logger } from '../lib/logger.js'
import { findPendingHitl } from '../tools/builtin/hitl.js'
import { waitForFreeConversation, type ConversationWait } from './conversation-free.js'
import type { RunTrigger } from './context.js'
import { startHeadlessRun } from './headless-run.js'
import type { RunOutcome } from './loop.js'
import { claimSession, releaseSession } from './run-control.js'

// A coworker that sends another one a task with call_agent and moves on never hears of it again: when
// that task fails, or ends only after the person answered what the called coworker asked, nobody picks
// it up (RER-1303). The caller is woken in the conversation it sent the task from, once per outcome,
// with what happened, as the end of a job on a computer wakes the coworker that started it. The wake
// waits for that conversation to be free: a run in flight finishes first, a card waiting for the person
// is answered first.

export type CallRunEnd = { agentId: string; agentName: string; sessionId: string; trigger: RunTrigger; outcome: RunOutcome; text?: string }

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

async function sentMessage(agentId: string, sessionId: string): Promise<string> {
    const first = (await listMessages(agentId, sessionId)).find(row => row.role === 'user')
    return first ? visibleText(JSON.parse(first.contentJson), '\n').trim() : ''
}

async function reportOf(end: CallRunEnd, state: CallEndState): Promise<string> {
    if (state === 'answered') {
        const answer = end.text?.trim() || '(no written answer: read its conversation)'
        return [`${end.agentName} finished what you sent it, after the user answered it. Its answer:`, clip(answer, ANSWER_LENGTH), 'Carry on with the task it was for, and tell the user what came out of it.'].join('\n\n')
    }
    const sent = await sentMessage(end.agentId, end.sessionId)
    return [
        `The task you sent ${end.agentName} with call_agent failed: ${end.outcome.error ?? 'its run ended in an error'}.`,
        sent ? `What you sent it:\n${clip(sent, SENT_LENGTH)}` : '',
        `Decide now: do that part yourself, hand it to another coworker, or tell the user what blocks it and what they must do. Do not call ${end.agentName} again for it in this run.`,
    ]
        .filter(Boolean)
        .join('\n\n')
}

async function answeredACard(agentId: string, sessionId: string): Promise<boolean> {
    const messages = (await listMessages(agentId, sessionId)).map(row => ({ role: row.role, content: JSON.parse(row.contentJson) })) as ModelMessage[]
    const asked = messages.findLastIndex(message => message.role === 'user')
    return asked > 0 && findPendingHitl(messages.slice(0, asked)) !== null
}

async function alreadyWoken(agentId: string, sessionId: string, callSessionId: string, state: CallEndState): Promise<boolean> {
    const rows = await listMessages(agentId, sessionId)
    return rows.some(row => {
        if (row.role !== 'user') return false
        const end = parseCallEnd(visibleText(JSON.parse(row.contentJson), '\n'))
        return end?.callSessionId === callSessionId && end.state === state
    })
}

// The calls being delivered, by conversation and outcome: a wake can wait hours for its caller.
const delivering = new Set<string>()

// The woken run stays in the chain of the call that failed, so a coworker cannot hop from one failed call
// to the next without end (RER-409). A person in the loop starts afresh.
function wakeTrigger(end: CallRunEnd & { trigger: ChatTrigger }, state: CallEndState): RunTrigger {
    const { calledBy, callableAgentIds, permissions, brainReader } = end.trigger
    return {
        source: 'call_end',
        coworker: end.agentId,
        callSessionId: end.sessionId,
        failed: state === 'failed',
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
    if (!trigger.calledBy && !(await answeredACard(end.agentId, end.sessionId))) return
    const caller = { agentId: call.originAgentId, sessionId: call.originSessionId }
    const key = `${end.sessionId}:${state}`
    if (delivering.has(key)) return
    delivering.add(key)
    try {
        const message = buildCallEndMessage({ coworker: end.agentName, callSessionId: end.sessionId, state, report: await reportOf(end, state) })
        if (!agentExists(caller.agentId)) return
        // Claimed before the run starts, as a routine does: two calls that fail together would otherwise
        // wake two runs side by side in one conversation.
        const runId = newId()
        do {
            if (!(await waitForFreeConversation(caller.agentId, caller.sessionId, deps))) return logger.warn({ ...caller, call: end.sessionId }, 'call end not delivered: the conversation stayed busy')
            if (!agentExists(caller.agentId)) return
        } while (claimSession(caller.sessionId, runId))
        let started = false
        try {
            if (isArchived(await getSession(caller.agentId, caller.sessionId))) return
            if (await alreadyWoken(caller.agentId, caller.sessionId, end.sessionId, state)) return
            const agent = await getAgent(caller.agentId)
            if (!agent.config.enabled) return
            await (deps.start ?? startHeadlessRun)(agent, caller.sessionId, message, undefined, wakeTrigger({ ...end, trigger }, state), { runId })
            started = true
        } finally {
            if (!started) releaseSession(runId)
        }
    } finally {
        delivering.delete(key)
    }
}
