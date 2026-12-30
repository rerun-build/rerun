// @vitest-environment happy-dom
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Binding = { event: string; table: string; filter?: string; deliver: (payload: { new: object; old: object }) => void }
type FakeChannel = { bindings: Binding[]; state: string; join: () => void }
const realtime = vi.hoisted(() => ({ channels: [] as FakeChannel[] }))

vi.mock('@/supabase/client', () => ({
    createClient: () => ({
        channel: () => {
            const channel = {
                bindings: [] as Binding[],
                state: 'joining',
                join: () => {},
                on: (_kind: string, binding: Omit<Binding, 'deliver'>, deliver: Binding['deliver']) => {
                    channel.bindings.push({ ...binding, deliver })
                    return channel
                },
                subscribe: (onStatus: (status: string) => void) => {
                    channel.join = () => onStatus('SUBSCRIBED')
                    return channel
                },
            }
            realtime.channels.push(channel)
            return channel
        },
        removeChannel: async (channel: FakeChannel) => {
            realtime.channels = realtime.channels.filter(open => open !== channel)
        },
    }),
}))
vi.mock('@/supabase/session/SessionProvider', () => ({ useSession: () => ({ user: { id: 'ada' }, workspace: { id: 7 } }) }))
vi.mock('@/lib/board/live-sessions', () => ({ fetchLiveSessions: vi.fn(async () => []) }))
vi.mock('@/lib/boot/read-boot-part', () => ({ readBootPart: vi.fn(async () => []), readBootPartFor: vi.fn(async () => null) }))

import { useForemanThreadsSync } from '@/components/foreman/useForemanThreads'
import { useForemanThreadsStatus } from '@/components/workspace-view/ForemanTile'
import { useBoardStore } from '@/stores/board.store'
import { useCoworkerPreviewsStore } from '@/stores/coworker-previews.store'
import { useForemanThreadsStore } from '@/stores/foreman-threads.store'

import { useSessionRows } from './useSessionRows'
import { useSessionsRealtime } from './useSessionsRealtime'
import { useTranscriptCatchUp } from './useTranscriptCatchUp'

const APP = join(import.meta.dirname, '..')

let root: Root | null = null

const sessionChannels = () => realtime.channels.filter(channel => channel.bindings.some(binding => binding.table === 'sessions'))

function deliver(event: 'INSERT' | 'UPDATE' | 'DELETE', row: object) {
    const payload = event === 'DELETE' ? { new: {}, old: row } : { new: row, old: {} }
    act(() => sessionChannels()[0].bindings.find(binding => binding.event === event)?.deliver(payload))
}

function joinChannel() {
    act(() => {
        sessionChannels()[0].join()
        vi.advanceTimersByTime(6000)
    })
}

function comeBack() {
    act(() => {
        window.dispatchEvent(new Event('online'))
        vi.advanceTimersByTime(500)
    })
}

function listener(match: Parameters<typeof useSessionRows>[0]['match'], options: { resyncOnFirstJoin?: boolean } = {}) {
    return { match, onInsert: vi.fn(), onUpdate: vi.fn(), onDelete: vi.fn(), onResync: vi.fn(), ...options }
}

type Listener = ReturnType<typeof listener> & { enabled?: boolean }

function Listening(props: Listener) {
    useSessionRows(props)
    return null
}

function Board({ listeners }: { listeners: Listener[] }) {
    useSessionsRealtime(true)
    return listeners.map((props, index) => createElement(Listening, { key: index, ...props }))
}

async function show(...listeners: Listener[]) {
    root ??= createRoot(document.createElement('div'))
    await act(async () => root!.render(createElement(Board, { listeners })))
}

beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    useBoardStore.setState({ reconcileSessions: vi.fn(async () => {}), _onSessionInsert: vi.fn(), _onSessionUpdate: vi.fn(), _onSessionDelete: vi.fn() })
    realtime.channels = []
    useCoworkerPreviewsStore.setState({ workspaceId: 7, agentIds: ['chief', 'scout'], loaded: true, reload: vi.fn(async () => {}) })
    useForemanThreadsStore.setState({ watchers: 1 })
})
afterEach(() => {
    act(() => root?.unmount())
    root = null
    useCoworkerPreviewsStore.getState().reset()
    useForemanThreadsStore.setState({ watchers: 0 })
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

function sourceFiles(folder: string): string[] {
    return readdirSync(folder, { withFileTypes: true }).flatMap(entry => {
        if (entry.name === 'node_modules' || entry.name.startsWith('.')) return []
        const path = join(folder, entry.name)
        if (entry.isDirectory()) return sourceFiles(path)
        return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : []
    })
}

// RER-1956: Realtime checks every write to `sessions` against every subscription open on it, so a tab
// that asked five times for the same rows made each write five times as long to deliver.
describe('the sessions of a tab', () => {
    it('come through one channel, whatever is on screen', async () => {
        function Tab() {
            useSessionsRealtime(true)
            useForemanThreadsSync()
            useForemanThreadsStatus('chief')
            useTranscriptCatchUp({ idle: true, messages: [], fetchMessages: async () => [], setMessages: () => {}, row: { id: 'session-1', enabled: true } })
            return null
        }
        root = createRoot(document.createElement('div'))
        await act(async () => root!.render(createElement(Tab)))
        expect(sessionChannels()).toHaveLength(1)
    })

    it('are subscribed to in one place of the app', () => {
        const subscribers = sourceFiles(APP).filter(path => /useRealtimeSubscription\(\s*(['"]sessions['"]|table\b)/.test(readFileSync(path, 'utf8')))
        expect(subscribers.map(path => relative(APP, path))).toEqual(['hooks/useSessionsRealtime.ts'])
    })
})

describe('useSessionRows', () => {
    const row = { id: 'session-1', agent_id: 'scout', owner_user_id: null, status: 'idle' }

    it('hands a row to the listeners it matches, by conversation, coworker or owner', async () => {
        const conversation = listener({ id: 'session-1' })
        const coworker = listener({ agent_id: 'scout' })
        const owner = listener({ owner_user_id: 'ada' })
        await show(conversation, coworker, owner)
        deliver('INSERT', row)
        deliver('UPDATE', row)
        for (const heard of [conversation, coworker]) {
            expect(heard.onInsert).toHaveBeenCalledExactlyOnceWith(row)
            expect(heard.onUpdate).toHaveBeenCalledExactlyOnceWith(row)
        }
        expect(owner.onInsert).not.toHaveBeenCalled()
        expect(owner.onUpdate).not.toHaveBeenCalled()
        const thread = { ...row, id: 'session-2', agent_id: 'chief', owner_user_id: 'ada' }
        deliver('UPDATE', thread)
        expect(owner.onUpdate).toHaveBeenCalledExactlyOnceWith(thread)
        expect(coworker.onUpdate).toHaveBeenCalledTimes(1)
    })

    it('hands a deletion to every listener: it carries only an id', async () => {
        const coworker = listener({ agent_id: 'scout' })
        const owner = listener({ owner_user_id: 'ada' })
        await show(coworker, owner)
        deliver('DELETE', { id: 'gone' })
        expect(coworker.onDelete).toHaveBeenCalledExactlyOnceWith({ id: 'gone' })
        expect(owner.onDelete).toHaveBeenCalledExactlyOnceWith({ id: 'gone' })
    })

    it('leaves out of the first join the listeners that ask for it, and of nothing after it', async () => {
        const reads = listener({ agent_id: 'scout' })
        const waits = listener({ id: 'session-1' }, { resyncOnFirstJoin: false })
        await show()
        await show(reads, waits)
        joinChannel()
        expect(reads.onResync).toHaveBeenCalledTimes(1)
        expect(waits.onResync).not.toHaveBeenCalled()
        joinChannel()
        expect(reads.onResync).toHaveBeenCalledTimes(2)
        expect(waits.onResync).toHaveBeenCalledTimes(1)
        comeBack()
        expect(reads.onResync).toHaveBeenCalledTimes(3)
        expect(waits.onResync).toHaveBeenCalledTimes(2)
    })

    it('reads nothing again on a page load, where the chat waits a moment for the channel', async () => {
        useCoworkerPreviewsStore.setState({ loaded: false })
        const waits = listener({ id: 'session-1' }, { resyncOnFirstJoin: false })
        await show(waits)
        act(() => vi.advanceTimersByTime(1000))
        await act(async () => useCoworkerPreviewsStore.setState({ loaded: true }))
        joinChannel()
        expect(waits.onResync).not.toHaveBeenCalled()
    })

    it('reads a listener that waited long for the channel, on its first join', async () => {
        useCoworkerPreviewsStore.setState({ loaded: false })
        const waits = listener({ id: 'session-1' }, { resyncOnFirstJoin: false })
        await show(waits)
        expect(sessionChannels()).toHaveLength(0)
        act(() => vi.advanceTimersByTime(3000))
        await act(async () => useCoworkerPreviewsStore.setState({ loaded: true }))
        joinChannel()
        expect(waits.onResync).toHaveBeenCalledTimes(1)
    })

    it('leaves out of the first join a listener that just moved to another conversation', async () => {
        useCoworkerPreviewsStore.setState({ loaded: false })
        const waits = listener({ id: 'placeholder' }, { resyncOnFirstJoin: false })
        await show(waits)
        act(() => vi.advanceTimersByTime(3000))
        await show({ ...waits, match: { id: 'session-1' } })
        await act(async () => useCoworkerPreviewsStore.setState({ loaded: true }))
        joinChannel()
        expect(waits.onResync).not.toHaveBeenCalled()
        deliver('UPDATE', row)
        expect(waits.onUpdate).toHaveBeenCalledTimes(1)
    })

    it('serves a listener mounted long after the channel joined, its first resync included', async () => {
        await show()
        joinChannel()
        const late = listener({ id: 'session-1' }, { resyncOnFirstJoin: false })
        await show(late)
        deliver('UPDATE', row)
        expect(late.onUpdate).toHaveBeenCalledTimes(1)
        comeBack()
        expect(late.onResync).toHaveBeenCalledTimes(1)
        expect(sessionChannels()).toHaveLength(1)
    })

    it('reads everyone again once the channel reopened on a new list of coworkers', async () => {
        const waits = listener({ id: 'session-1' }, { resyncOnFirstJoin: false })
        await show()
        await show(waits)
        joinChannel()
        await act(async () => useCoworkerPreviewsStore.setState({ agentIds: ['chief', 'fresh', 'scout'] }))
        expect(sessionChannels()).toHaveLength(1)
        joinChannel()
        expect(waits.onResync).toHaveBeenCalledTimes(1)
    })

    it('stops hearing once disabled or gone', async () => {
        const coworker = listener({ agent_id: 'scout' })
        await show({ ...coworker, enabled: false })
        deliver('UPDATE', row)
        await show(coworker)
        deliver('UPDATE', row)
        await show()
        deliver('UPDATE', row)
        expect(coworker.onUpdate).toHaveBeenCalledTimes(1)
    })
})
