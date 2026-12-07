import type { SessionRow } from '../db/schema.js'
import type { ModelOverride } from '../agents/providers.js'
import { pickBackup } from '../agents/backups.js'
import { isPlanLimitLatched } from '../connections/plan-limits.js'
import { createSession } from '../db/repos/sessions.js'
import { budgetExhausted, subscriptionLimited } from '../lib/errors.js'
import { isBudgetLatched } from './budget-latch.js'
import { sendNotification } from './notify.js'

// The one check before a run nobody started by hand: a schedule, a webhook trigger, a held trigger,
// a check-in. Only the managed provider burns the Rerun credit, so a coworker on its own key still
// runs. A subscription that ran out still lets the run start when a backup is free: the run moves
// there on its own.
export async function refuseLatchedAutomation(override: ModelOverride): Promise<void> {
    if (override.provider === 'rerun' && isBudgetLatched()) throw budgetExhausted()
    if (override.connectionId && isPlanLimitLatched(override.connectionId) && !(await pickBackup(new Set([override.connectionId])))) throw subscriptionLimited()
}

type AutomationSource = 'schedule' | 'trigger'

export async function openAutomationSession(agentId: string, source: AutomationSource, slug: string, announced: { message: string; title: string }): Promise<SessionRow> {
    const session = await createSession(agentId, `${source}: ${slug}`, undefined, source)
    await sendNotification({ event: 'agent.session.created', kind: 'info', agentId, sessionId: session.id, runId: null, message: announced.message, title: announced.title, source })
    return session
}
