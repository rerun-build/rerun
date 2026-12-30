import { beforeEach, describe, expect, it, vi } from 'vitest'

import { AccessDeniedError } from '@/app/api/_auth/access'
import { requirePermission } from '@/app/api/_auth/permissions'
import { startMachineRestart, stopMachineRestart } from '@/app/api/_services/machine-restart.service'
import { AppError } from '@/lib/i18n/action-error'

import { cancelMachineRestartAction, restartMachineAction } from './machine-restart.actions'

vi.mock('@/app/api/_services/machine-restart.service', () => ({ startMachineRestart: vi.fn(), stopMachineRestart: vi.fn() }))
vi.mock('@/app/api/_auth/permissions', () => ({ requirePermission: vi.fn() }))

describe('the restart of the machine', () => {
    beforeEach(() => {
        vi.resetAllMocks()
        vi.spyOn(console, 'error').mockImplementation(() => {})
        vi.mocked(requirePermission).mockResolvedValue({ workspace: { id: 7 } } as never)
    })

    it('restarts the machine of the caller’s own workspace, and says whether it waits', async () => {
        vi.mocked(startMachineRestart).mockResolvedValueOnce('waiting').mockResolvedValueOnce(null)
        await expect(restartMachineAction('idle')).resolves.toEqual({ ok: true, state: 'waiting' })
        expect(requirePermission).toHaveBeenCalledWith('workspace.machine')
        expect(startMachineRestart).toHaveBeenCalledWith(7, 'idle')
        await expect(restartMachineAction('now')).resolves.toMatchObject({ ok: false, code: 'restartMachineFailed' })
    })

    it('cancels a wait', async () => {
        await expect(cancelMachineRestartAction()).resolves.toEqual({ ok: true })
        expect(stopMachineRestart).toHaveBeenCalledWith(7)
    })

    it('does nothing for who does not manage the machine, nor for a mode it does not know', async () => {
        await expect(restartMachineAction('later' as never)).resolves.toMatchObject({ ok: false })
        vi.mocked(requirePermission).mockRejectedValue(new AccessDeniedError('adminOnly'))
        await expect(restartMachineAction('now')).resolves.toMatchObject({ ok: false, code: 'adminOnly' })
        await expect(cancelMachineRestartAction()).resolves.toMatchObject({ ok: false, code: 'adminOnly' })
        expect(startMachineRestart).not.toHaveBeenCalled()
        expect(stopMachineRestart).not.toHaveBeenCalled()
    })

    it('says the machine is being archived, and keeps the words of the database to itself', async () => {
        vi.mocked(startMachineRestart).mockRejectedValueOnce(new AppError('workspaceMachineBusy')).mockRejectedValueOnce(new Error('box 42: connection refused'))
        await expect(restartMachineAction('now')).resolves.toMatchObject({ ok: false, code: 'workspaceMachineBusy' })
        const result = await restartMachineAction('now')
        expect(result).toMatchObject({ ok: false, code: 'restartMachineFailed' })
        expect(JSON.stringify(result)).not.toContain('box 42')
    })
})
