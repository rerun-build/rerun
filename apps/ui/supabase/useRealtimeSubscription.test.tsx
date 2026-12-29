// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { DesktopWindowState } from '@rerun/contracts'

import { useRealtimeSubscription } from './useRealtimeSubscription'

let joined: ((status: string) => void) | null = null
type Binding = { event: string; filter?: string }
const bindings: Binding[] = []
const channel = {
    state: 'joining',
    on: (_kind: string, binding: Binding) => {
        bindings.push(binding)
        return channel
    },
    subscribe: (callback: (status: string) => void) => {
        joined = callback
        return channel
    },
}
const opened = vi.hoisted(() => ({ count: 0 }))
const shell = vi.hoisted(() => ({ current: null as null | { state: DesktopWindowState; onState: (state: DesktopWindowState) => void } }))
vi.mock('@/lib/desktop-shell/client', () => ({
    desktopShell: (capability: string) =>
        capability === 'window' &&
        shell.current && {
            window: {
                getState: async () => shell.current?.state,
                onState: (callback: (state: DesktopWindowState) => void) => {
                    if (shell.current) shell.current.onState = callback
                    return () => {}
                },
            },
        },
}))
vi.mock('@/supabase/client', () => ({
    createClient: () => ({
        channel: () => {
            opened.count++
            return channel
        },
        removeChannel: async () => {},
    }),
}))

let root: Root | null = null
let visibility: DocumentVisibilityState = 'visible'

async function subscribe(onResync: () => void) {
    function Probe() {
        useRealtimeSubscription('sessions', { channelId: 'session-transcript-1', filter: { column: 'id', value: 'session-1' }, onUpdate: () => {}, onResync })
        return null
    }
    root = createRoot(document.createElement('div'))
    await act(async () => root!.render(createElement(Probe)))
}

function showPage(state: DocumentVisibilityState) {
    visibility = state
    document.dispatchEvent(new Event('visibilitychange'))
}

beforeEach(() => {
    vi.useFakeTimers()
    joined = null
    bindings.length = 0
    opened.count = 0
    channel.state = 'joining'
    visibility = 'visible'
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility)
})

afterEach(() => {
    act(() => root?.unmount())
    root = null
    vi.useRealTimers()
    vi.restoreAllMocks()
})

describe('useRealtimeSubscription resync', () => {
    it('asks to read again when the tab comes back to the foreground, not when it leaves', async () => {
        const onResync = vi.fn()
        await subscribe(onResync)
        showPage('hidden')
        vi.advanceTimersByTime(500)
        expect(onResync).not.toHaveBeenCalled()
        showPage('visible')
        vi.advanceTimersByTime(500)
        expect(onResync).toHaveBeenCalledTimes(1)
    })

    it('asks once for a return to the foreground and to the network at the same moment', async () => {
        const onResync = vi.fn()
        await subscribe(onResync)
        showPage('visible')
        window.dispatchEvent(new Event('online'))
        vi.advanceTimersByTime(500)
        expect(onResync).toHaveBeenCalledTimes(1)
    })

    it('asks again once the channel has joined, after a first connection or a reconnection', async () => {
        const onResync = vi.fn()
        await subscribe(onResync)
        joined?.('SUBSCRIBED')
        vi.advanceTimersByTime(500)
        expect(onResync).toHaveBeenCalledTimes(1)
    })

    // Realtime restarting rejoins every tab at the same moment (the outage of 25/11).
    it('spreads the read of a channel that joins again while its tab stayed where it was', async () => {
        vi.spyOn(Math, 'random').mockReturnValue(1)
        const onResync = vi.fn()
        await subscribe(onResync)
        joined?.('SUBSCRIBED')
        vi.advanceTimersByTime(500)
        expect(onResync).toHaveBeenCalledTimes(1)
        vi.advanceTimersByTime(60_000)
        joined?.('SUBSCRIBED')
        vi.advanceTimersByTime(5000)
        expect(onResync).toHaveBeenCalledTimes(1)
        vi.advanceTimersByTime(500)
        expect(onResync).toHaveBeenCalledTimes(2)
    })

    it('reads at once when the channel joins again because the network of this computer came back', async () => {
        vi.spyOn(Math, 'random').mockReturnValue(1)
        const onResync = vi.fn()
        await subscribe(onResync)
        joined?.('SUBSCRIBED')
        vi.advanceTimersByTime(60_000)
        onResync.mockClear()
        window.dispatchEvent(new Event('online'))
        joined?.('SUBSCRIBED')
        vi.advanceTimersByTime(500)
        expect(onResync).toHaveBeenCalledTimes(1)
    })

    it('reads at once when the channel joins again because the person came back to the tab', async () => {
        vi.spyOn(Math, 'random').mockReturnValue(1)
        const onResync = vi.fn()
        await subscribe(onResync)
        joined?.('SUBSCRIBED')
        vi.advanceTimersByTime(60_000)
        onResync.mockClear()
        showPage('hidden')
        showPage('visible')
        joined?.('SUBSCRIBED')
        vi.advanceTimersByTime(500)
        expect(onResync).toHaveBeenCalledTimes(1)
    })

    it('stops asking once unmounted', async () => {
        const onResync = vi.fn()
        await subscribe(onResync)
        act(() => root?.unmount())
        root = null
        showPage('visible')
        window.dispatchEvent(new Event('online'))
        vi.advanceTimersByTime(500)
        expect(onResync).not.toHaveBeenCalled()
    })
})

describe('useRealtimeSubscription with a list of values', () => {
    const ids = (count: number) => Array.from({ length: count }, (_, index) => `agent-${String(index).padStart(3, '0')}`)

    function Listed({ agentIds }: { agentIds: string[] }) {
        useRealtimeSubscription('sessions', { channelId: 'sessions-status', filter: { column: 'agent_id', in: agentIds }, onInsert: () => {}, onUpdate: () => {}, onDelete: () => {} })
        return null
    }

    async function list(agentIds: string[]) {
        root ??= createRoot(document.createElement('div'))
        await act(async () => root!.render(createElement(Listed, { agentIds })))
    }

    it('names the values to Realtime, a hundred at most per binding, and leaves the delete unfiltered', async () => {
        await list(ids(150))
        const filtersOf = (event: string) => bindings.filter(binding => binding.event === event).map(binding => binding.filter)
        expect(filtersOf('INSERT')).toEqual([`agent_id=in.(${ids(150).slice(0, 100).join(',')})`, `agent_id=in.(${ids(150).slice(100).join(',')})`])
        expect(filtersOf('UPDATE')).toEqual(filtersOf('INSERT'))
        expect(filtersOf('DELETE')).toEqual([undefined])
    })

    it('keeps its channel when the same values come in another order', async () => {
        await list(['b', 'a', 'c'])
        await list(['c', 'b', 'a'])
        expect(opened.count).toBe(1)
    })

    it('opens a channel that names a value added to the list', async () => {
        await list(['a', 'b'])
        await list(['a', 'b', 'c'])
        expect(opened.count).toBe(2)
        expect(bindings.at(-1)?.event).toBe('DELETE')
        expect(bindings.filter(binding => binding.event === 'INSERT').at(-1)?.filter).toBe('agent_id=in.(a,b,c)')
    })
})

describe('useRealtimeSubscription recovery', () => {
    it('leaves a channel that errored to realtime-js instead of opening another one', async () => {
        await subscribe(() => {})
        channel.state = 'errored'
        act(() => joined?.('CHANNEL_ERROR'))
        vi.advanceTimersByTime(5000)
        channel.state = 'joined'
        act(() => joined?.('SUBSCRIBED'))
        await act(async () => {
            await vi.advanceTimersByTimeAsync(60_000)
        })
        expect(opened.count).toBe(1)
    })

    it('opens a new channel when the server closed the old one', async () => {
        await subscribe(() => {})
        channel.state = 'closed'
        act(() => joined?.('CLOSED'))
        await act(async () => {
            await vi.advanceTimersByTimeAsync(1000)
        })
        expect(opened.count).toBe(2)
    })
})

// Last: the window state the desktop shell reports stays in the attention module once read.
describe('useRealtimeSubscription in the desktop app', () => {
    const windowState = (visible: boolean): DesktopWindowState => ({ focused: visible, visible, fullscreen: false, maximized: false })

    // RER-531: the desktop app's document stays visible in the tray, so `visibilitychange` never said
    // its window was back and what its channels missed stayed missed.
    it('asks to read again when its window comes back from the tray, its document visible all along', async () => {
        shell.current = { state: windowState(false), onState: () => {} }
        const onResync = vi.fn()
        await subscribe(onResync)
        await act(async () => {
            await vi.advanceTimersByTimeAsync(0)
        })
        vi.advanceTimersByTime(500)
        expect(onResync).not.toHaveBeenCalled()
        act(() => shell.current?.onState(windowState(true)))
        vi.advanceTimersByTime(500)
        expect(onResync).toHaveBeenCalledTimes(1)
    })
})
