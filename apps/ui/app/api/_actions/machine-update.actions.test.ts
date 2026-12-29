import { beforeEach, describe, expect, it, vi } from 'vitest'

import { AccessDeniedError } from '@/app/api/_auth/access'
import { requirePermission } from '@/app/api/_auth/permissions'
import { startMachineUpdate } from '@/app/api/_services/gateway.service'

import { updateMachineAction } from './machine-update.actions'

vi.mock('@/app/api/_services/gateway.service', () => ({ startMachineUpdate: vi.fn() }))
vi.mock('@/app/api/_auth/permissions', () => ({ requirePermission: vi.fn() }))

describe('updateMachineAction', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.spyOn(console, 'error').mockImplementation(() => {})
        vi.mocked(requirePermission).mockResolvedValue({ workspace: { id: 7 } } as never)
    })

    it('updates the machine of the caller’s own workspace, and says when it could not start', async () => {
        vi.mocked(startMachineUpdate).mockResolvedValueOnce(true).mockResolvedValueOnce(false)
        await expect(updateMachineAction()).resolves.toEqual({ ok: true })
        expect(requirePermission).toHaveBeenCalledWith('workspace.machine')
        expect(startMachineUpdate).toHaveBeenCalledWith(7)
        await expect(updateMachineAction()).resolves.toMatchObject({ ok: false, code: 'updateMachineFailed' })
    })

    it('starts nothing for who does not manage the machine', async () => {
        vi.mocked(requirePermission).mockRejectedValue(new AccessDeniedError('adminOnly'))
        await expect(updateMachineAction()).resolves.toMatchObject({ ok: false, code: 'adminOnly' })
        expect(startMachineUpdate).not.toHaveBeenCalled()
    })

    it('keeps the words of the database to itself', async () => {
        vi.mocked(startMachineUpdate).mockRejectedValue(new Error('could not queue the update of box 42: connection refused'))
        const result = await updateMachineAction()
        expect(result).toMatchObject({ ok: false, code: 'updateMachineFailed' })
        expect(JSON.stringify(result)).not.toContain('box 42')
    })
})
