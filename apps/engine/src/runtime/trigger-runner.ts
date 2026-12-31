import type { TriggerFireInput } from '@rerun/contracts'
import type { ModelOverride } from '../agents/providers.js'
import type { LoadedAgent } from '../agents/types.js'
import { automationModel } from '../agents/availability.js'
import { agentExists } from '../agents/loader.js'
import { getAgent } from '../agents/registry.js'
import { getSession, isArchived } from '../db/repos/sessions.js'
import { markFired, readTrigger, triggerExists, type Trigger } from '../triggers/loader.js'
import { conversationKeyOf, conversationSessionId, rememberConversation } from '../triggers/conversation.js'
import { startHeadlessRun } from './headless-run.js'
import { openAutomationSession, refuseSpentBudget } from './automation-start.js'
import { conversationBusy, conversationDeadline, waitForFreeConversation, type ConversationWait } from './conversation-free.js'
import { claimSession, releaseSession } from './run-control.js'
import type { RunTrigger } from './loop.js'
import { newId, nowIso } from '../lib/ids.js'
import { agentDisabled } from '../lib/errors.js'
import { withKeyedLock } from '../lib/lock.js'
import { logger } from '../lib/logger.js'

export type FiredTrigger = { runId: string; sessionId: string; queued?: true }

type KeyedRun = { agent: LoadedAgent; trigger: Trigger; message: string; override: ModelOverride; key: string; title?: string; wait: ConversationWait; readOnly?: true }

// The calls of one key waiting for their conversation, so a call arriving behind them waits too
// instead of overtaking them.
const waitingByKey = new Map<string, number>()

// Deliberately without the in-flight collapsing fireSchedule does: two calls to the same webhook
// are two distinct events, and each caller must get its own run id back.
export async function fireTrigger(agentId: string, trigger: Trigger, message: string, call?: TriggerFireInput, wait: ConversationWait = {}, conversation?: { key: string; title: string }): Promise<FiredTrigger> {
    const agent = await getAgent(agentId)
    if (!agent.config.enabled) throw agentDisabled()
    const override = await automationModel(agent, trigger, 'trigger')
    refuseSpentBudget(override)
    const key = trigger.conversationKey && call ? conversationKeyOf(trigger.conversationKey, call) : null
    const readOnly = call?.readOnly
    if (conversation) return fireInConversation({ agent, trigger, message, override, ...conversation, wait })
    if (key) return fireInConversation({ agent, trigger, message, override, key, wait, readOnly })

    const session = await openAutomationSession(agentId, 'trigger', trigger.slug, { message: `Triggered run: ${trigger.name}`, title: trigger.name })
    stampFired(agentId, trigger)
    const { runId, settled } = await startHeadlessRun(agent, session.id, message, override, runTriggerOf(trigger, readOnly))

    logger.info({ agent: agentId, trigger: trigger.slug, runId, session: session.id }, 'triggered run fired')

    void settled.then(outcome => {
        if (outcome.kind === 'error') logger.error({ agent: agentId, trigger: trigger.slug, err: outcome.error }, 'triggered run failed')
    })

    return { runId, sessionId: session.id }
}

const runTriggerOf = (trigger: Trigger, readOnly: true | undefined): RunTrigger => ({ source: 'trigger', slug: trigger.slug, name: trigger.name, ...(readOnly ? { readOnly } : {}) })

function stampFired(agentId: string, trigger: Trigger): void {
    void markFired(agentId, trigger.slug, nowIso()).catch(err => logger.warn({ agent: agentId, trigger: trigger.slug, err }, 'markFired failed'))
}

// The conversation of a key lives on while it is neither deleted nor archived: one archived is done
// with, so the next call opens a fresh one under the same key.
async function conversationFor(run: KeyedRun): Promise<string> {
    const agentId = run.agent.id
    return withKeyedLock(`trigger-conversation:${agentId}:${run.key}`, async () => {
        const known = await conversationSessionId(agentId, run.key)
        if (known) {
            const session = await getSession(agentId, known)
            if (session && !isArchived(session)) return session.id
        }
        const title = run.title ?? run.key
        const session = await openAutomationSession(agentId, 'trigger', run.trigger.slug, { message: `Triggered run: ${run.trigger.name}`, title }, title)
        await rememberConversation(agentId, run.key, session.id)
        return session.id
    })
}

async function startClaimed(run: KeyedRun, sessionId: string, runId: string): Promise<void> {
    try {
        const { settled } = await startHeadlessRun(run.agent, sessionId, run.message, run.override, runTriggerOf(run.trigger, run.readOnly), { runId })
        void settled.then(outcome => {
            if (outcome.kind === 'error') logger.error({ agent: run.agent.id, trigger: run.trigger.slug, key: run.key, err: outcome.error }, 'triggered run failed')
        })
    } catch (err) {
        releaseSession(runId)
        throw err
    }
}

async function fireInConversation(run: KeyedRun): Promise<FiredTrigger> {
    const agentId = run.agent.id
    const sessionId = await conversationFor(run)
    stampFired(agentId, run.trigger)
    const runId = newId()
    const waitKey = `${agentId}:${run.key}`

    if (!waitingByKey.get(waitKey) && !(await conversationBusy(agentId, sessionId)) && !claimSession(sessionId, runId)) {
        await startClaimed(run, sessionId, runId)
        logger.info({ agent: agentId, trigger: run.trigger.slug, key: run.key, runId, session: sessionId }, 'triggered run fired in its conversation')
        return { runId, sessionId }
    }

    waitingByKey.set(waitKey, (waitingByKey.get(waitKey) ?? 0) + 1)
    logger.info({ agent: agentId, trigger: run.trigger.slug, key: run.key, runId, session: sessionId }, 'triggered run queued behind its busy conversation')
    // Counted from the call, not from the moment it reaches the front of the queue.
    const queued = { ...run, wait: { ...run.wait, until: conversationDeadline(run.wait) } }
    void withKeyedLock(`trigger-conversation-run:${waitKey}`, () => runWhenFree(queued, sessionId, runId))
        .catch(err => logger.error({ agent: agentId, trigger: run.trigger.slug, key: run.key, runId, err }, 'queued triggered run did not start'))
        .finally(() => {
            const left = (waitingByKey.get(waitKey) ?? 1) - 1
            if (left > 0) waitingByKey.set(waitKey, left)
            else waitingByKey.delete(waitKey)
        })
    return { runId, sessionId, queued: true }
}

// The conversation may be taken again between the moment it is seen free and the claim: a chat
// message sent meanwhile wins, and the call waits for it in turn.
async function runWhenFree(run: KeyedRun, sessionId: string, runId: string): Promise<void> {
    const agentId = run.agent.id
    const log = { agent: agentId, trigger: run.trigger.slug, key: run.key, runId, session: sessionId }
    do {
        if (!(await waitForFreeConversation(agentId, sessionId, run.wait))) return logger.warn(log, 'queued triggered run dropped: the conversation stayed busy')
        // The wait ends at once for a deleted coworker: going round again would spin.
        if (!agentExists(agentId)) return logger.info(log, 'queued triggered run dropped: the coworker was deleted')
    } while (claimSession(sessionId, runId))
    let fresh: KeyedRun | string
    try {
        fresh = await reread(run, sessionId)
    } catch (err) {
        releaseSession(runId)
        throw err
    }
    if (typeof fresh === 'string') {
        releaseSession(runId)
        return logger.info(log, `queued triggered run dropped: ${fresh}`)
    }
    await startClaimed(fresh, sessionId, runId)
}

// The call may have waited hours: the coworker, the trigger and its model are read again, so a run
// never starts on a coworker switched off or a trigger removed meanwhile. A string says why not.
async function reread(run: KeyedRun, sessionId: string): Promise<KeyedRun | string> {
    const agentId = run.agent.id
    if (!agentExists(agentId)) return 'the coworker was deleted'
    const session = await getSession(agentId, sessionId)
    if (!session || isArchived(session)) return 'its conversation was archived or deleted'
    const agent = await getAgent(agentId)
    if (!agent.config.enabled) return 'the coworker was switched off'
    if (!triggerExists(agentId, run.trigger.slug)) return 'the trigger was deleted'
    const trigger = await readTrigger(agentId, run.trigger.slug)
    if (!trigger.enabled) return 'the trigger was switched off'
    const override = await automationModel(agent, trigger, 'trigger')
    refuseSpentBudget(override)
    return { ...run, agent, trigger, override }
}
