// @vitest-environment happy-dom
import type { UIMessage } from 'ai'
import { act, createElement, useLayoutEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Tables } from '@/app/api/database.types'

const engine = vi.hoisted(() => ({ stored: [] as unknown[], active: null as string | null, failures: 0, steps: 0, lastError: null as string | null, ended: new Set<string>(), reading: null as Promise<void> | null, naming: null as Promise<void> | null }))
const gestures = vi.hoisted(() => ({ run: vi.fn() }))

vi.mock('@/hooks/useRunReconnect', () => ({ useRunReconnect: () => false }))
vi.mock('@/hooks/useAgentContext', () => ({ reReadAgentsChangedBy: vi.fn() }))
vi.mock('@/hooks/useWorkspaceConnections', () => ({ refreshWorkspaceConnections: vi.fn() }))
vi.mock('@/components/foreman/useForemanSurface', () => ({ refreshForemanSurface: vi.fn() }))
vi.mock('@/components/foreman/foremanClientTools', () => ({ isForemanClientTool: () => true, runForemanClientTool: gestures.run }))
vi.mock('@/app/api/_actions/agent.actions', () => ({
    getRunAction: async (_agentId: string, runId: string) => {
        await engine.naming
        return { status: engine.ended.has(runId) ? 'done' : 'running', startedAt: '2026-12-31T09:00:00.000Z', stepCount: engine.steps }
    },
}))
vi.mock('@/app/api/_actions/session.actions', () => ({
    fetchSessionActiveRun: async () => {
        if (engine.failures > 0) {
            engine.failures--
            throw new Error('no answer after 15 s')
        }
        return engine.active
    },
}))
vi.mock('@/supabase/client', () => ({ createClient: () => ({}) }))
vi.mock('@/supabase/session/SessionProvider', () => ({ useSession: () => ({ workspace: null, role: 'admin' }) }))

const { useForemanChat } = await import('@/components/foreman/useForemanChat')
const { useForemanStore } = await import('@/stores/foreman.store')
const { sessionRows } = await import('@/hooks/useSessionRows')

const said = (id: string, role: 'user' | 'assistant', text: string, createdAt?: string) => ({ id, role, parts: [{ type: 'text', text }], ...(createdAt && { metadata: { createdAt } }) }) as UIMessage
const BEFORE_THE_RUN = '2026-12-31T08:50:00.000Z'
const DURING_THE_RUN = '2026-12-31T09:01:10.000Z'

let root: Root
const view = {} as { chat: ReturnType<typeof useForemanChat> }
let streams: Map<string, ReadableStreamDefaultController<Uint8Array>>
let resumed: string[]

function Chat() {
    const chat = useForemanChat()
    useLayoutEffect(() => void Object.assign(view, { chat }))
    return null
}

// The streams move on real ticks, which the fake clock does not hold; the chat draws every 80 ms of it.
const ticks = async () => {
    for (let i = 0; i < 5; i++) await new Promise(resolve => setImmediate(resolve))
}
const wait = (ms = 200) =>
    act(async () => {
        await ticks()
        await vi.advanceTimersByTimeAsync(ms)
        await ticks()
    })
const row = async (status: string) => {
    await act(async () => sessionRows.update({ id: 'thread-1', status } as Tables<'sessions'>))
    await wait()
}
const resync = async () => {
    await act(async () => sessionRows.resync({ firstJoin: false }))
    await wait()
}
const shown = () => view.chat.messages.map(message => message.parts.map(part => (part.type === 'text' ? part.text : '')).join(''))
const emit = (runId: string, chunk: Record<string, unknown>) => streams.get(runId)!.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(chunk)}\n\n`))
const stream = async (runId: string, text: string) => {
    emit(runId, { type: 'start' })
    emit(runId, { type: 'text-start', id: 't' })
    emit(runId, { type: 'text-delta', id: 't', delta: text })
    await wait()
}
const end = async (runId: string, reply: UIMessage) => {
    engine.stored = [...engine.stored, reply]
    engine.ended.add(runId)
    engine.active = null
    emit(runId, { type: 'text-end', id: 't' })
    emit(runId, { type: 'finish' })
    streams.get(runId)!.close()
    await wait()
}
const store = (question: UIMessage) => {
    engine.stored = [...engine.stored, question]
}

beforeEach(async () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    streams = new Map()
    resumed = []
    gestures.run.mockClear()
    engine.stored = [said('engine-u1', 'user', 'Hi'), said('engine-a1', 'assistant', 'Hello')]
    engine.active = null
    engine.failures = 0
    engine.steps = 0
    engine.lastError = null
    engine.ended = new Set()
    engine.reading = null
    engine.naming = null
    vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
        const url = new URL(input, 'http://hub.test')
        if (init?.method === 'DELETE') return Response.json({ ok: true })
        if (init?.method === 'POST' || url.pathname === '/api/chat/resume') {
            const runId = init?.method === 'POST' ? engine.active! : url.searchParams.get('runId')!
            if (init?.method !== 'POST') resumed.push(runId)
            const body = new ReadableStream<Uint8Array>({ start: controller => void streams.set(runId, controller) })
            return new Response(body, { headers: { 'X-Session-Id': 'thread-1', 'X-Run-Id': runId } })
        }
        await engine.reading
        const from = url.searchParams.get('from')
        const at = engine.stored.findIndex(message => (message as UIMessage).id === from)
        return Response.json({ sessionId: 'thread-1', messages: engine.stored.slice(Math.max(at, 0)), olderCursor: null, from: at < 0 ? null : from, activeRunId: engine.active, lastError: engine.lastError })
    })
    useForemanStore.setState({ surface: 'engine', open: true, generalId: 'general', sessionId: 'thread-1', draftId: null, engineRunId: null })
    root = createRoot(document.createElement('div'))
    await act(async () => root.render(createElement(Chat)))
    await wait()
})

afterEach(() => {
    act(() => root.unmount())
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

describe('useForemanChat on a run started from another device', () => {
    it('shows the question and its reply as it is written', async () => {
        store(said('engine-u2', 'user', 'From the phone'))
        engine.active = 'run-phone'
        await row('working')
        await stream('run-phone', 'On it')
        expect(resumed).toEqual(['run-phone'])
        expect(shown()).toEqual(['Hi', 'Hello', 'From the phone', 'On it'])
        await end('run-phone', said('engine-a2', 'assistant', 'On it'))
        await row('idle')
        expect(useForemanStore.getState().engineRunId).toBeNull()
        expect(view.chat.reconnecting).toBe(false)
    })

    it('is busy while the question is not stored yet, and keeps the reply this tab streamed', async () => {
        engine.active = 'run-here'
        await act(async () => void view.chat.sendMessage({ text: 'From here' }))
        await row('working')
        store(said('engine-u2', 'user', 'From here'))
        await stream('run-here', 'Done here')
        await end('run-here', said('engine-a2', 'assistant', 'Done here'))
        await row('idle')

        engine.active = 'run-phone'
        await row('working')
        await wait(8000)
        expect(resumed).toEqual([])
        expect(view.chat.reconnecting).toBe(true)
        expect(shown()).toEqual(['Hi', 'Hello', 'From here', 'Done here'])
        store(said('engine-u3', 'user', 'From the phone'))
        await wait(3000)
        await stream('run-phone', 'On it')
        expect(shown()).toEqual(['Hi', 'Hello', 'From here', 'Done here', 'From the phone', 'On it'])
    })

    it('waits for its question while a long conversation is summarised first, past a message left unanswered', async () => {
        await act(async () => root.unmount())
        store(said('engine-u2', 'user', 'Left unanswered', BEFORE_THE_RUN))
        engine.lastError = 'model failed'
        root = createRoot(document.createElement('div'))
        await act(async () => root.render(createElement(Chat)))
        await wait()
        expect(view.chat.runError).toBe('model failed')

        engine.active = 'run-phone'
        await row('working')
        await wait(78_000)
        expect(resumed).toEqual([])
        expect(view.chat.runError).toBeNull()
        store(said('engine-u3', 'user', 'From the phone', DURING_THE_RUN))
        await wait(3000)
        await stream('run-phone', 'On it')
        expect(shown()).toEqual(['Hi', 'Hello', 'Left unanswered', 'From the phone', 'On it'])
        expect(view.chat.runError).toBeNull()
    })

    it('follows a run carried on without a question as soon as it has taken a step', async () => {
        engine.active = 'run-resumed'
        engine.steps = 1
        await row('working')
        await stream('run-resumed', 'Where I left off')
        expect(resumed).toEqual(['run-resumed'])
    })

    it('lets go of a run that ended before its question was read, with the whole turn on screen', async () => {
        engine.active = 'run-phone'
        await row('working')
        store(said('engine-u2', 'user', 'From the phone'))
        store(said('engine-a2', 'assistant', 'Done there'))
        engine.ended.add('run-phone')
        engine.active = null
        await wait(5000)
        expect(resumed).toEqual([])
        expect(shown()).toEqual(['Hi', 'Hello', 'From the phone', 'Done there'])
        expect(useForemanStore.getState().engineRunId).toBeNull()
        expect(view.chat.reconnecting).toBe(false)
    })

    it.each([['holds', true], ['misses', false]])('never replays the message this tab sent while the conversation was still being read, when the read %s its question', async (_name, storedFirst) => {
        await act(async () => root.unmount())
        const reading = Promise.withResolvers<void>()
        const naming = Promise.withResolvers<void>()
        engine.reading = reading.promise
        engine.naming = naming.promise
        root = createRoot(document.createElement('div'))
        await act(async () => root.render(createElement(Chat)))
        engine.active = 'run-here'
        await act(async () => void view.chat.sendMessage({ text: 'From here' }))
        await wait()
        if (storedFirst) store(said('engine-u2', 'user', 'From here'))
        reading.resolve()
        await wait()
        if (!storedFirst) store(said('engine-u2', 'user', 'From here'))
        await stream('run-here', 'Done here')
        emit('run-here', { type: 'text-end', id: 't' })
        emit('run-here', { type: 'finish' })
        streams.get('run-here')!.close()
        await wait()
        naming.resolve()
        await wait(5000)
        expect(resumed).toEqual([])
        expect(shown()).toEqual(['Hi', 'Hello', 'From here', 'Done here'])
    })

    it('stops waiting for a run stopped from here', async () => {
        engine.active = 'run-phone'
        await row('working')
        await act(async () => void (await view.chat.stop()))
        store(said('engine-u2', 'user', 'From the phone'))
        await wait(10_000)
        expect(resumed).toEqual([])
        expect(view.chat.reconnecting).toBe(false)
    })

    it('follows a run started after the tab came back to a conversation at rest', async () => {
        await resync()
        store(said('engine-u2', 'user', 'From the phone'))
        engine.active = 'run-phone'
        await row('working')
        await stream('run-phone', 'On it')
        expect(resumed).toEqual(['run-phone'])
        expect(shown()).toEqual(['Hi', 'Hello', 'From the phone', 'On it'])
    })

    it('follows the next run when the end of the one before was never told', async () => {
        await row('working')
        expect(resumed).toEqual([])
        store(said('engine-u2', 'user', 'From the phone'))
        engine.active = 'run-phone'
        await row('working')
        await stream('run-phone', 'On it')
        await row('working')
        expect(resumed).toEqual(['run-phone'])
        expect(shown()).toEqual(['Hi', 'Hello', 'From the phone', 'On it'])
    })

    it('follows a run started while the tab was away', async () => {
        store(said('engine-u2', 'user', 'From the phone'))
        engine.active = 'run-phone'
        await resync()
        await stream('run-phone', 'On it')
        expect(resumed).toEqual(['run-phone'])
        expect(shown()).toEqual(['Hi', 'Hello', 'From the phone', 'On it'])
    })

    it('asks again for the run when the read of it failed', async () => {
        store(said('engine-u2', 'user', 'From the phone'))
        engine.active = 'run-phone'
        engine.failures = 1
        await row('working')
        expect(engine.failures).toBe(0)
        expect(resumed).toEqual([])
        await wait(3000)
        await stream('run-phone', 'On it')
        expect(resumed).toEqual(['run-phone'])
        expect(shown()).toEqual(['Hi', 'Hello', 'From the phone', 'On it'])
    })

    it('leaves the board of this device where it is', async () => {
        store(said('engine-u2', 'user', 'Open the vault'))
        engine.active = 'run-phone'
        await row('working')
        await stream('run-phone', 'Opening')
        emit('run-phone', { type: 'data-foreman-intent', data: { tool: 'open_vault', input: {} } })
        await wait()
        expect(gestures.run).not.toHaveBeenCalled()
    })
})
