// @vitest-environment happy-dom
import { act, createElement, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const actions = vi.hoisted(() => ({ foremanEngineFilesAction: vi.fn(), foremanCoworkerAction: vi.fn() }))
vi.mock('@/app/api/_actions/foreman-file.actions', () => ({ ...actions, readForemanFileAction: vi.fn() }))

const { useForemanStore } = await import('@/stores/foreman.store')
const { useForemanFiles } = await import('./useForemanFiles')

const NO_ANSWER = new Error('no answer after 15 s')

let root: Root
let filesOnEngine: boolean
function Column() {
    const files = useForemanFiles({ open: true, sessionId: 'session-1' })
    useEffect(() => void (filesOnEngine = files.filesOnEngine))
    return null
}

// What the card opens on (its tabs, its paperclip) was read once: a machine slow to answer left the
// Chief of Staff without them until a reload (RER-1951).
describe('what the machine opens on the card of the Chief of Staff', () => {
    beforeEach(() => {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
        vi.useFakeTimers()
        vi.spyOn(console, 'warn').mockImplementation(() => {})
        useForemanStore.setState({ surface: 'engine', hasCard: false, hasAgentScreens: false })
        root = createRoot(document.createElement('div'))
    })
    afterEach(() => {
        act(() => root.unmount())
        vi.useRealTimers()
        vi.restoreAllMocks()
    })

    it('shows once the machine answers, after a read that did not', async () => {
        actions.foremanEngineFilesAction.mockRejectedValueOnce(NO_ANSWER).mockResolvedValue(true)
        actions.foremanCoworkerAction.mockRejectedValueOnce(NO_ANSWER).mockResolvedValue({ card: true, agent: true })
        await act(async () => root.render(createElement(Column)))
        expect(useForemanStore.getState().hasCard).toBe(false)

        await act(async () => void (await vi.advanceTimersByTimeAsync(3_000)))
        expect(useForemanStore.getState()).toMatchObject({ hasCard: true, hasAgentScreens: true })
        expect(filesOnEngine).toBe(true)
    })
})
