// @vitest-environment happy-dom
import { act } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { button, mountsConsoleView, render } from './console-view.harness'

const actions = vi.hoisted(() => ({ loadWorkspaceReplaysAction: vi.fn(), saveWorkspaceReplaysAction: vi.fn() }))
const toast = vi.hoisted(() => ({ error: vi.fn() }))
vi.mock('@/ee/actions/organization-replays.actions', () => actions)
vi.mock('sonner', () => ({ toast }))

const { WorkspaceReplays } = await import('./WorkspaceReplays')

mountsConsoleView()

const recordScreen = () => button('Record screen')!

beforeEach(() => {
    actions.loadWorkspaceReplaysAction.mockReset().mockResolvedValue({ ok: true, replays: true })
    actions.saveWorkspaceReplaysAction.mockReset().mockImplementation(async (_id: number, on: boolean) => ({ ok: true, replays: on }))
    toast.error.mockReset()
})

describe('the session replays of a client workspace', () => {
    it('turns the screen recording off at once', async () => {
        await render(<WorkspaceReplays workspaceId={7} />)
        expect(recordScreen().getAttribute('aria-checked')).toBe('true')

        await act(async () => recordScreen().click())

        expect(actions.saveWorkspaceReplaysAction).toHaveBeenCalledWith(7, false)
        expect(recordScreen().getAttribute('aria-checked')).toBe('false')
    })

    it('puts the switch back and says why when the save is refused', async () => {
        actions.saveWorkspaceReplaysAction.mockResolvedValue({ ok: false, error: 'Not authorized', code: 'notAuthorized' })
        await render(<WorkspaceReplays workspaceId={7} />)

        await act(async () => recordScreen().click())

        expect(recordScreen().getAttribute('aria-checked')).toBe('true')
        expect(toast.error).toHaveBeenCalled()
    })

    it('leaves the switch to whoever may change it', async () => {
        await render(<WorkspaceReplays workspaceId={7} blockReason="Owners only" />)
        expect(recordScreen().disabled).toBe(true)
    })
})
