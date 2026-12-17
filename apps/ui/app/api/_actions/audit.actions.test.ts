import { beforeEach, describe, expect, it, vi } from 'vitest'

const requirePermission = vi.fn()
const readWorkspaceAudit = vi.fn()

vi.mock('@/app/api/_auth/permissions', () => ({ requirePermission }))
vi.mock('@/app/api/_services/audit.service', () => ({ readWorkspaceAudit, AuditNotSupportedError: class extends Error {} }))
vi.mock('@/app/api/_services/workspace-engine.service', () => import('@/app/api/_services/no-engine-error'))

const { readWorkspaceAuditAction } = await import('./audit.actions')

const range = { from: '2026-12-01T00:00:00.000Z', to: '2026-12-04T00:00:00.000Z' }

describe('readWorkspaceAuditAction', () => {
    beforeEach(() => vi.clearAllMocks())

    it('asks for the audit permission, which the audit log feature caps, before reading anything', async () => {
        requirePermission.mockRejectedValue(new Error('featureUnavailable'))
        await expect(readWorkspaceAuditAction(range)).rejects.toThrow('featureUnavailable')
        expect(requirePermission).toHaveBeenCalledWith('workspace.audit')
        expect(readWorkspaceAudit).not.toHaveBeenCalled()
    })

    it('reads the log for a role that holds the permission', async () => {
        requirePermission.mockResolvedValue({ workspace: { id: 1 } })
        readWorkspaceAudit.mockResolvedValue({ events: [], truncated: false })
        expect(await readWorkspaceAuditAction(range)).toEqual({ ok: true, events: [], truncated: false })
    })
})
