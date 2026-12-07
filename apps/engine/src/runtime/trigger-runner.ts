import { automationModel } from '../agents/availability.js'
import { getAgent } from '../agents/registry.js'
import { markFired, type Trigger } from '../triggers/loader.js'
import { startHeadlessRun } from './headless-run.js'
import { openAutomationSession, refuseLatchedAutomation } from './automation-start.js'
import { nowIso } from '../lib/ids.js'
import { agentDisabled } from '../lib/errors.js'
import { logger } from '../lib/logger.js'

// Deliberately without the in-flight collapsing fireSchedule does: two calls to the same webhook
// are two distinct events, and each caller must get its own run id back.
export async function fireTrigger(agentId: string, trigger: Trigger, message: string): Promise<{ runId: string; sessionId: string }> {
    const agent = await getAgent(agentId)
    if (!agent.config.enabled) throw agentDisabled()
    const override = await automationModel(agent, trigger, 'trigger')
    await refuseLatchedAutomation(override)
    const session = await openAutomationSession(agentId, 'trigger', trigger.slug, { message: `Triggered run: ${trigger.name}`, title: trigger.name })
    void markFired(agentId, trigger.slug, nowIso()).catch(err => logger.warn({ agent: agentId, trigger: trigger.slug, err: String(err) }, 'markFired failed'))
    const { runId, settled } = await startHeadlessRun(agent, session.id, message, override, { source: 'trigger', slug: trigger.slug, name: trigger.name })

    logger.info({ agent: agentId, trigger: trigger.slug, runId, session: session.id }, 'triggered run fired')

    void settled.then(outcome => {
        if (outcome.kind === 'error') logger.error({ agent: agentId, trigger: trigger.slug, err: outcome.error }, 'triggered run failed')
    })

    return { runId, sessionId: session.id }
}
