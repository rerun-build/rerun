import { beforeEach, describe, expect, it, vi } from 'vitest'

const requireFeatureContext = vi.fn()
const requireAdminContext = vi.fn()
const readWorkspaceAudit = vi.fn()

vi.mock('@/lib/workspace/features.server', () => ({ requireFeatureContext }))
vi.mock('@/app/api/_auth/ownership', () => ({ requireAdminContext }))
vi.mock('@/app/api/_services/audit.service', () => ({ readWorkspaceAudit, AuditNotSupportedError: class extends Error {} }))
vi.mock('@/app/api/_services/workspace-engine.service', () => import('@/app/api/_services/no-engine-error'))

const { readWorkspaceAuditAction } = await import('./audit.actions')

const range = { from: '2026-12-01T00:00:00.000Z', to: '2026-12-04T00:00:00.000Z' }

describe('readWorkspaceAuditAction', () => {
    beforeEach(() => vi.clearAllMocks())

    it('asks for the audit log feature before reading anything', async () => {
        requireFeatureContext.mockRejectedValue(new Error('featureUnavailable'))
        await expect(readWorkspaceAuditAction(range)).rejects.toThrow('featureUnavailable')
        expect(requireFeatureContext).toHaveBeenCalledWith('auditLog')
        expect(requireAdminContext).not.toHaveBeenCalled()
        expect(readWorkspaceAudit).not.toHaveBeenCalled()
    })

    it('reads the log for an admin when the feature is open', async () => {
        requireFeatureContext.mockResolvedValue({})
        requireAdminContext.mockResolvedValue({ workspace: { id: 1 } })
        readWorkspaceAudit.mockResolvedValue({ events: [], truncated: false })
        expect(await readWorkspaceAuditAction(range)).toEqual({ ok: true, events: [], truncated: false })
    })
})
