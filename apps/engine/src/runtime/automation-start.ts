import type { SessionRow } from '../db/schema.js'
import type { ModelOverride } from '../agents/providers.js'
import { pickBackup, type OwnBackups } from '../agents/backups.js'
import { isPlanLimitLatched } from '../connections/plan-limits.js'
import { createSession } from '../db/repos/sessions.js'
import { budgetExhausted, subscriptionLimited } from '../lib/errors.js'
import { isBudgetLatched } from './budget-latch.js'
import { sendNotification } from './notify.js'

// Only the managed provider burns the Rerun credit, so a coworker on its own key still runs.
export function refuseSpentBudget(override: ModelOverride): void {
    if (override.provider === 'rerun' && isBudgetLatched(override.model)) throw budgetExhausted()
}

// The check before a run that comes back by itself: a schedule stays due and a check-in is promised
// again, so neither starts on a subscription that ran out, unless a backup is free for the run to move
// to. A webhook call and a held message only check the budget: nothing would bring them back, so
// their run starts and waits for the plan (`pausesOnLimit`).
export async function refuseLatchedAutomation(override: ModelOverride, own: OwnBackups): Promise<void> {
    refuseSpentBudget(override)
    if (override.connectionId && isPlanLimitLatched(override.connectionId, Date.now(), override.model) && !(await pickBackup(new Set([override.connectionId]), own))) throw subscriptionLimited()
}

type AutomationSource = 'schedule' | 'trigger'

export async function openAutomationSession(agentId: string, source: AutomationSource, slug: string, announced: { message: string; title: string }, sessionTitle = `${source}: ${slug}`): Promise<SessionRow> {
    const session = await createSession(agentId, sessionTitle, undefined, source)
    await sendNotification({ event: 'agent.session.created', kind: 'info', agentId, sessionId: session.id, runId: null, message: announced.message, title: announced.title, source })
    return session
}
