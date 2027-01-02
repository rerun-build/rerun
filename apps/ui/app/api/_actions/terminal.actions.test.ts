import { beforeEach, describe, expect, it, vi } from 'vitest'

import { MissingPermissionError } from '@/app/api/_auth/access'
import { requireWorkspaceContext } from '@/app/api/_auth/ownership'
import { terminalSocketUrl } from '@/app/api/_services/terminal.service'
import { AppError } from '@/lib/i18n/action-error'

import { openTerminalAction } from './terminal.actions'

vi.mock('@/app/api/_auth/ownership', () => ({ requireWorkspaceContext: vi.fn() }))
vi.mock('@/app/api/_services/terminal.service', () => ({ terminalSocketUrl: vi.fn() }))

const refusedWith = async (error: Error) => {
    vi.mocked(terminalSocketUrl).mockRejectedValueOnce(error)
    return openTerminalAction({ kind: 'machine' })
}

describe('openTerminalAction', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(requireWorkspaceContext).mockResolvedValue({ userId: 'member-b', authUser: { is_anonymous: false }, workspace: { id: 7 } } as never)
    })

    it.each([
        ['computersAdminOnly', 'forbidden'],
        ['terminalNotAllowed', 'forbidden'],
        ['computerNotFound', 'not_found'],
    ] as const)('says that %s will not change by asking again', async (code, denied) => {
        expect(await refusedWith(new AppError(code))).toMatchObject({ ok: false, code, denied })
    })

    it('keeps the refusal of a role', async () => {
        expect(await refusedWith(new MissingPermissionError('workspace.machine'))).toMatchObject({ code: 'missingPermission', denied: 'forbidden' })
    })

    it('leaves the way back open for what may pass', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        expect((await refusedWith(new AppError('terminalNeedsSecret'))) as { denied?: string }).toMatchObject({ code: 'terminalNeedsSecret', denied: undefined })
        expect(await refusedWith(new Error('timeout'))).toEqual(expect.not.objectContaining({ denied: expect.anything() }))
    })
})
