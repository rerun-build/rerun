'use server'

import { requirePermission } from '@/app/api/_auth/permissions'
import { AuditNotSupportedError, readWorkspaceAudit, type WorkspaceAudit } from '@/app/api/_services/audit.service'
import { NoEngineError } from '@/app/api/_services/workspace-engine.service'
import { auditEventsQuerySchema } from '@rerun/contracts'

export type WorkspaceAuditResult = ({ ok: true } & WorkspaceAudit) | { ok: false; reason: 'noEngine' | 'unreachable' | 'outdated' }

// The audit log dialog: the roles that read it, unless its organization closed it.
export async function readWorkspaceAuditAction(range: { from: string; to: string }): Promise<WorkspaceAuditResult> {
    const ctx = await requirePermission('workspace.audit')
    try {
        return { ok: true, ...(await readWorkspaceAudit(ctx, auditEventsQuerySchema.parse(range))) }
    } catch (err) {
        return { ok: false, reason: err instanceof NoEngineError ? 'noEngine' : err instanceof AuditNotSupportedError ? 'outdated' : 'unreachable' }
    }
}
