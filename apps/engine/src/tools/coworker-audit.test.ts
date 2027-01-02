import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { RunContext } from '../runtime/context.js'

const recordAuditEvent = vi.hoisted(() => vi.fn())
vi.mock('../db/repos/audit.js', () => ({ recordAuditEvent }))

const { auditByCoworker } = await import('./coworker-audit.js')

const warn = vi.fn()
const runOf = (config: { name: string; displayName?: string }) => ({ agent: { id: 'scout', config }, logger: { warn } }) as unknown as RunContext

beforeEach(() => {
    vi.clearAllMocks()
    recordAuditEvent.mockResolvedValue({})
})

describe('auditByCoworker', () => {
    it('writes the action under the name people see, on the coworker itself without a target', async () => {
        await auditByCoworker(runOf({ name: 'scout', displayName: ' Scout ' }), 'soulChanged')
        expect(recordAuditEvent).toHaveBeenCalledWith({ action: 'soulChanged', actor: { kind: 'coworker', id: 'scout', name: 'Scout' }, target: 'Scout', source: 'run' })
    })

    it('keeps the target it is given, and the name of a coworker without a display name', async () => {
        await auditByCoworker(runOf({ name: 'scout', displayName: '  ' }), 'vaultAppAdded', 'Portal (scout@acme.test)')
        expect(recordAuditEvent).toHaveBeenCalledWith({ action: 'vaultAppAdded', actor: { kind: 'coworker', id: 'scout', name: 'scout' }, target: 'Portal (scout@acme.test)', source: 'run' })
    })

    it('says in the logs that the line was not written, without failing the action', async () => {
        const err = new Error('disk full')
        recordAuditEvent.mockRejectedValue(err)
        await expect(auditByCoworker(runOf({ name: 'scout' }), 'soulChanged')).resolves.toBeUndefined()
        expect(warn).toHaveBeenCalledWith({ err, action: 'soulChanged' }, expect.any(String))
    })
})
