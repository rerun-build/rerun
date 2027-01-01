// @vitest-environment happy-dom
import type { UIMessage } from 'ai'
import { act, createElement, useLayoutEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Tables } from '@/app/api/database.types'

// A message sent right after a reload, while the column still holds a draft of General: the answer to
// the send names the real conversation, a new chat takes the place of the one that sent, and it picks
// up the run on its way. Each read below answers from what the engine held when it was asked.
type Delays = { read: number; run: number; resume: number }
type Case = Delays & { question: number; end: number }

const engine = vi.hoisted(() => ({ stored: [] as unknown[], active: null as string | null, ended: false, written: false, delays: { read: 0, run: 0, resume: 0 } }))
const after = vi.hoisted(() => (ms: number) => new Promise<void>(resolve => (ms ? setTimeout(resolve, ms) : resolve())))

vi.mock('@/hooks/useAgentContext', () => ({ reReadAgentsChangedBy: vi.fn() }))
vi.mock('@/hooks/useWorkspaceConnections', () => ({ refreshWorkspaceConnections: vi.fn() }))
vi.mock('@/components/foreman/useForemanSurface', () => ({ refreshForemanSurface: vi.fn() }))
vi.mock('@/app/api/_actions/agent.actions', () => ({
    getRunAction: async () => {
        const status = engine.ended ? 'done' : 'running'
        await after(engine.delays.run)
        return { status }
    },
}))
vi.mock('@/app/api/_actions/session.actions', () => ({ fetchSessionActiveRun: async () => engine.active }))
vi.mock('@/supabase/client', () => ({ createClient: () => ({}) }))
vi.mock('@/supabase/session/SessionProvider', () => ({ useSession: () => ({ workspace: null, role: 'admin' }) }))

const { useForemanChat } = await import('@/components/foreman/useForemanChat')
const { useForemanStore } = await import('@/stores/foreman.store')
const { sessionRows } = await import('@/hooks/useSessionRows')

const said = (id: string, role: 'user' | 'assistant', text: string) => ({ id, role, parts: [{ type: 'text', text }] }) as UIMessage
const view = {} as { chat: ReturnType<typeof useForemanChat> }
let root: Root
let open: Set<ReadableStreamDefaultController<Uint8Array>>

function Chat() {
    const chat = useForemanChat()
    useLayoutEffect(() => void Object.assign(view, { chat }))
    return null
}

const write = (controller: ReadableStreamDefaultController<Uint8Array>, ...chunks: Record<string, unknown>[]) => {
    for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(chunk)}\n\n`))
}
const finish = (controller: ReadableStreamDefaultController<Uint8Array>) => {
    write(controller, { type: 'text-delta', id: 't', delta: ' here' }, { type: 'text-end', id: 't' }, { type: 'finish' })
    controller.close()
}
const reply = () => {
    let held: ReadableStreamDefaultController<Uint8Array>
    const body = new ReadableStream<Uint8Array>({
        start(controller) {
            held = controller
            write(controller, { type: 'start' }, { type: 'text-start', id: 't' }, { type: 'text-delta', id: 't', delta: 'Done' })
            if (engine.written) finish(controller)
            else open.add(controller)
        },
        cancel: () => void open.delete(held),
    })
    return new Response(body, { headers: { 'X-Session-Id': 'general-1', 'X-Run-Id': 'run-here' } })
}

const ticks = async () => {
    for (let i = 0; i < 6; i++) await new Promise(resolve => setImmediate(resolve))
}
const step = () =>
    act(async () => {
        await ticks()
        await vi.advanceTimersByTimeAsync(100)
        await ticks()
    })
const shown = () => view.chat.messages.map(message => message.parts.map(part => (part.type === 'text' ? part.text : '')).join(''))

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    open = new Set()
    Object.assign(engine, { stored: [said('engine-u1', 'user', 'Hi'), said('engine-a1', 'assistant', 'Hello')], active: null, ended: false, written: false })
    vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
        const url = new URL(input, 'http://hub.test')
        if (init?.method === 'POST') {
            engine.active = 'run-here'
            return reply()
        }
        if (url.pathname === '/api/chat/resume') {
            await after(engine.delays.resume)
            return reply()
        }
        const from = url.searchParams.get('from')
        const at = engine.stored.findIndex(message => (message as UIMessage).id === from)
        const read = { sessionId: 'general-1', messages: engine.stored.slice(Math.max(at, 0)), olderCursor: null, from: at < 0 ? null : from, activeRunId: engine.active }
        await after(engine.delays.read)
        return Response.json(read)
    })
    useForemanStore.setState({ surface: 'engine', open: true, generalId: 'draft', sessionId: 'draft', draftId: null, engineRunId: null })
})

afterEach(() => {
    act(() => root.unmount())
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

describe('useForemanChat on a message sent before General is known', () => {
    it.each<[string, Case]>([
        ['the reply is stored while its stream is asked for again', { read: 700, run: 0, resume: 1500, question: 0, end: 600 }],
        ['the question is stored late and the stream is slow to come', { read: 700, run: 1500, resume: 1500, question: 1200, end: 2400 }],
        ['the run ends while its status is read', { read: 700, run: 1500, resume: 0, question: 0, end: 600 }],
        ['the run ends before its question was ever seen', { read: 2500, run: 1500, resume: 0, question: 1200, end: 2400 }],
    ])('shows the turn once and lets go of the run: %s', async (_name, { question, end, ...delays }) => {
        engine.delays = delays
        root = createRoot(document.createElement('div'))
        await act(async () => root.render(createElement(Chat)))
        await act(async () => void view.chat.sendMessage({ text: 'From here' }))

        for (let at = 0; at < 12_000; at += 100) {
            if (at === question) engine.stored = [...engine.stored, said('engine-u2', 'user', 'From here')]
            if (at === end) {
                engine.written = true
                open.forEach(finish)
                open.clear()
            }
            if (at === end + 300) engine.stored = [...engine.stored, said('engine-a2', 'assistant', 'Done here')]
            if (at === end + 500) {
                Object.assign(engine, { ended: true, active: null })
                await act(async () => sessionRows.update({ id: 'general-1', status: 'idle' } as Tables<'sessions'>))
            }
            await step()
            expect(shown().filter(text => text.startsWith('Done')).length).toBeLessThanOrEqual(1)
        }

        expect(shown()).toEqual(['Hi', 'Hello', 'From here', 'Done here'])
        expect(view.chat.reconnecting).toBe(false)
        expect(useForemanStore.getState().engineRunId).toBeNull()
    })
})
