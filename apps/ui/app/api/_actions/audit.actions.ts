'use server'

import { requireAdminContext } from '@/app/api/_auth/ownership'
import { AuditNotSupportedError, readWorkspaceAudit, type WorkspaceAudit } from '@/app/api/_services/audit.service'
import { NoEngineError } from '@/app/api/_services/workspace-engine.service'
import { requireFeatureContext } from '@/lib/workspace/features.server'
import { auditEventsQuerySchema } from '@rerun/contracts'

export type WorkspaceAuditResult = ({ ok: true } & WorkspaceAudit) | { ok: false; reason: 'noEngine' | 'unreachable' | 'outdated' }

// The audit log dialog: the admins of the workspace only, unless its organization closed it.
export async function readWorkspaceAuditAction(range: { from: string; to: string }): Promise<WorkspaceAuditResult> {
    await requireFeatureContext('auditLog')
    const ctx = await requireAdminContext()
    try {
        return { ok: true, ...(await readWorkspaceAudit(ctx, auditEventsQuerySchema.parse(range))) }
    } catch (err) {
        return { ok: false, reason: err instanceof NoEngineError ? 'noEngine' : err instanceof AuditNotSupportedError ? 'outdated' : 'unreachable' }
    }
}
