// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const startKickoffAction = vi.hoisted(() => vi.fn())
const toastError = vi.hoisted(() => vi.fn())

vi.mock('@/app/api/_actions/chat.actions', () => ({ startKickoffAction }))
vi.mock('@/components/foreman/useHasChiefOfStaff', () => ({ useHasChiefOfStaff: () => true }))
vi.mock('@/hooks/useErrorText', () => ({ useErrorText: () => (res: { error?: string }) => res.error ?? 'failed' }))
vi.mock('sonner', () => ({ toast: { error: toastError } }))
vi.mock('@/stores/workspace-settings.store', () => ({ useWorkspaceSettingsStore: { getState: () => ({ setPanel: () => {} }) } }))
vi.mock('@/stores/foreman.store', () => ({ useForemanStore: { getState: () => ({ askForeman: () => {} }) } }))
vi.mock('@/stores/board.store', () => ({ useBoardStore: { getState: () => ({ openAgentChat: () => {}, setPendingOpenSession: () => {} }) } }))

const { useAskCoworkerInBrowser } = await import('./useAskCoworkerInBrowser')

let container: HTMLDivElement
let root: Root

function AskButton() {
    const ask = useAskCoworkerInBrowser('Adobe', { id: 'agent-1', name: 'Maya' })
    return createElement('button', { onClick: () => ask?.send('use Adobe') }, 'Ask')
}

const clickAsk = () => container.querySelector('button')!.click()

beforeEach(async () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    startKickoffAction.mockReset()
    toastError.mockReset()
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => root.render(createElement(AskButton)))
})

afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
})

describe('useAskCoworkerInBrowser (RER-1760)', () => {
    it('starts one conversation however many times Ask is clicked while the engine answers', async () => {
        let answer: (value: unknown) => void = () => {}
        startKickoffAction.mockReturnValue(new Promise(resolve => (answer = resolve)))

        act(() => {
            clickAsk()
            clickAsk()
        })
        await act(async () => answer({ ok: true, sessionId: 's1', runId: 'r1' }))

        expect(startKickoffAction).toHaveBeenCalledTimes(1)
    })

    it('lets Ask be clicked again once a start failed', async () => {
        startKickoffAction.mockResolvedValueOnce({ ok: false, error: 'engine down' }).mockResolvedValueOnce({ ok: true, sessionId: 's1', runId: 'r1' })

        await act(async () => clickAsk())
        await act(async () => clickAsk())

        expect(toastError).toHaveBeenCalledWith('engine down')
        expect(startKickoffAction).toHaveBeenCalledTimes(2)
    })
})
