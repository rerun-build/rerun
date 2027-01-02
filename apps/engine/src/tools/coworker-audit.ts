import type { AuditAction } from '@rerun/contracts'
import { recordAuditEvent } from '../db/repos/audit.js'
import type { RunContext } from '../runtime/context.js'

// What a coworker did in a run, in the audit log under its name. The action is already done: a log that
// cannot be written never fails it. Without a target, the coworker acted on itself.
export async function auditByCoworker({ agent, logger }: Pick<RunContext, 'agent' | 'logger'>, action: AuditAction, target?: string): Promise<void> {
    const name = agent.config.displayName?.trim() || agent.config.name
    await recordAuditEvent({ action, actor: { kind: 'coworker', id: agent.id, name }, target: target ?? name, source: 'run' }).catch(err => logger.warn({ err, action }, 'action of a coworker not written to the audit log'))
}
