// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const attention = vi.hoisted(() => ({ value: 'focused' as 'focused' | 'visible' | 'hidden', listeners: new Set<() => void>() }))

vi.mock('@/lib/desktop-shell/attention', () => ({
    pageAttention: () => attention.value,
    subscribePageAttention: (listener: () => void) => {
        attention.listeners.add(listener)
        return () => attention.listeners.delete(listener)
    },
}))
vi.mock('@/stores/board.store', () => ({
    useBoardStore: { getState: () => ({ agents: [], spaces: [], agentOnlineMap: {}, agentEngineBusyMap: {}, setAgentOnline: () => {}, setAgentEngineBusy: () => {}, setLiveLinks: () => {}, dropSpaces: () => false }) },
}))

const { useAgentHealthSync } = await import('@/hooks/useAgentHealthSync')
const { useMachineHealthStore } = await import('@/stores/machine-health.store')

const SECOND = 1000
const MINUTE = 60 * SECOND

describe('useAgentHealthSync', () => {
    let root: Root
    const fetchMock = vi.fn(async () => Response.json({ statuses: {}, links: [] }))

    function Probe() {
        useAgentHealthSync(1)
        return null
    }

    const polls = () => fetchMock.mock.calls.length
    const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
    const gesture = () => act(async () => window.dispatchEvent(new Event('pointerdown')))
    const setAttention = (value: typeof attention.value) =>
        act(async () => {
            attention.value = value
            for (const listener of attention.listeners) listener()
        })

    beforeEach(async () => {
        ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
        vi.useFakeTimers()
        fetchMock.mockClear()
        vi.stubGlobal('fetch', fetchMock)
        attention.value = 'focused'
        root = createRoot(document.createElement('div'))
        await act(async () => root.render(createElement(Probe)))
    })

    afterEach(async () => {
        await act(async () => root.unmount())
        vi.unstubAllGlobals()
        vi.useRealTimers()
    })

    it('reads every ten seconds while someone uses the page', async () => {
        expect(polls()).toBe(1)
        for (let i = 0; i < 6; i++) {
            await wait(30 * SECOND)
            await gesture()
        }
        expect(polls()).toBe(1 + 18)
    })

    it('slows down to once every five minutes after five minutes without a gesture', async () => {
        await wait(5 * MINUTE)
        const atIdle = polls()
        expect(atIdle).toBe(30)
        await wait(10 * MINUTE)
        expect(polls() - atIdle).toBe(2)
    })

    it('reads at once on the first gesture, then every ten seconds again', async () => {
        await wait(7 * MINUTE + 30 * SECOND)
        const before = polls()
        await gesture()
        expect(polls()).toBe(before + 1)
        await wait(30 * SECOND)
        expect(polls()).toBe(before + 4)
    })

    it('a gesture while active reads nothing more than the ten-second beat', async () => {
        await wait(5 * SECOND)
        await gesture()
        expect(polls()).toBe(1)
    })

    it('stops on a hidden page and reads as soon as it is shown again', async () => {
        await setAttention('hidden')
        const hidden = polls()
        await wait(20 * MINUTE)
        expect(polls()).toBe(hidden)
        await setAttention('focused')
        expect(polls()).toBe(hidden + 1)
    })

    it('ends the restart shown ahead of the read once the machine is back, on a board without a coworker', async () => {
        const answers = (machine: object) => fetchMock.mockImplementation(async () => Response.json({ statuses: {}, links: [], machine: { resources: null, saturated: false, transition: null, backup: null, update: null, restart: null, foremanWorking: false, ...machine } }))
        const shown = () => useMachineHealthStore.getState()
        answers({ restart: 'waiting' })
        await wait(10 * SECOND)
        expect(shown()).toMatchObject({ restartWaiting: true, transition: null })

        shown().markRestart('starting')
        answers({ restart: 'starting', transition: { kind: 'restarting', minutesLeft: null, progress: null } })
        await wait(10 * SECOND)
        expect(shown()).toMatchObject({ restartWaiting: false, transition: { kind: 'restarting' } })

        answers({})
        await wait(10 * SECOND)
        expect(shown()).toMatchObject({ restartWaiting: false, transition: null, back: true })
        fetchMock.mockImplementation(async () => Response.json({ statuses: {}, links: [] }))
    })

    it('follows a backup, then says it is done for four seconds, once', async () => {
        const answers = (backup: object | null) => fetchMock.mockImplementation(async () => Response.json({ statuses: {}, links: [], machine: { resources: null, saturated: false, transition: null, backup, update: null, restart: null, foremanWorking: false } }))
        const shown = () => useMachineHealthStore.getState().backup
        const done = { done: true, minutesLeft: null, progress: null }
        answers(done)
        await wait(10 * SECOND)
        expect(shown()).toBeNull()
        answers({ done: false, minutesLeft: 3, progress: 0.4 })
        await wait(10 * SECOND)
        expect(shown()).toEqual({ minutesLeft: 3, progress: 0.4 })
        answers(done)
        await wait(10 * SECOND)
        expect(shown()).toBe('done')
        await wait(4 * SECOND)
        expect(shown()).toBeNull()
        await wait(10 * SECOND)
        expect(shown()).toBeNull()
        fetchMock.mockImplementation(async () => Response.json({ statuses: {}, links: [] }))
    })

    it('over twelve minutes, an idle tab reads 31 times instead of 73', async () => {
        await wait(12 * MINUTE)
        expect(polls()).toBe(31)
    })
})
