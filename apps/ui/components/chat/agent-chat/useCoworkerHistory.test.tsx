// @vitest-environment happy-dom
import type { UIMessage } from 'ai'
import { act, createElement as h, useLayoutEffect, useRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Tables } from '@/app/api/database.types'
import { sessionRows } from '@/hooks/useSessionRows'

import { useCoworkerConversation } from './useCoworkerConversation'
import { useCoworkerHistory } from './useCoworkerHistory'

const said = (id: string, role: 'user' | 'assistant', text: string) => ({ id, role, parts: [{ type: 'text', text }] }) as UIMessage

// The engine behind the conversation: what it stored, the run holding it, and the runs that ended.
const engine = vi.hoisted(() => ({ stored: [] as unknown[], active: null as string | null, failures: 0, ended: new Set<string>() }))

vi.mock('@/app/api/_actions/agent.actions', () => ({ cancelRunAction: vi.fn(async () => true), getRunAction: vi.fn(async (_agentId: string, runId: string) => ({ status: engine.ended.has(runId) ? 'done' : 'running' })) }))
vi.mock('@/app/api/_actions/session.actions', () => ({ cancelSessionRunsAction: vi.fn(async () => true), finalizeSessionAction: vi.fn(async () => {}), fetchSessionActiveRun: async () => {
        if (engine.failures > 0) {
            engine.failures--
            throw new Error('no answer after 15 s')
        }
        return engine.active
    } }))
vi.mock('@/lib/chat/session-snapshot', () => ({
    fetchSessionSnapshot: async () => ({ messages: engine.stored, olderCursor: null, usage: null, lastError: null, activeRunId: engine.active, proposals: [] }),
    fetchSessionTail: async (_sessionId: string, from: string | null) => {
        const at = engine.stored.findIndex(message => (message as UIMessage).id === from)
        return { messages: engine.stored.slice(Math.max(at, 0)), olderCursor: null, from: at < 0 ? null : from }
    },
    fetchSessionPage: async () => ({ messages: [], olderCursor: null }),
}))
vi.mock('@/components/chat/routine-runs/useRoutineRuns', () => ({ useRoutineRuns: () => null }))
vi.mock('@/hooks/useAgentContext', () => ({ reReadAgentsChangedBy: vi.fn() }))
vi.mock('@/hooks/useWorkspaceConnections', () => ({ refreshWorkspaceConnections: vi.fn() }))
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))

let root: Root
const view = {} as { chat: ReturnType<typeof useCoworkerConversation>; awaited: boolean }
let streams: Map<string, ReadableStreamDefaultController<Uint8Array>>
let resumed: string[]

const queue = { length: 0, accepted: () => {}, stayed: () => {}, rebind: () => {}, enqueue: () => {} }
const proposals = { seed: vi.fn(), refresh: vi.fn(async () => {}) }
const noop = () => {}

function Chat({ working }: { working: boolean }) {
    const sessionIdRef = useRef<string | null>('session-1')
    const chat = useCoworkerConversation({ uid: 'tab-1', active: true, agentId: 'agent-1', sessionId: 'session-1', sessionIdRef, authorId: undefined, model: {}, conversationRef: useRef(null), composerRef: useRef(null), queue, onSessionCreated: noop })
    const { historyAwaited } = useCoworkerHistory({ active: true, agentId: 'agent-1', sessionId: 'session-1', sessionPending: false, sessionWorking: working, sessionIdRef, activeRunIdRef: chat.activeRunIdRef, conversation: chat, proposals, showReplayedRunError: noop })
    useLayoutEffect(() => void Object.assign(view, { chat, awaited: historyAwaited }))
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
const row = async (working: boolean) => {
    await act(async () => root.render(h(Chat, { working })))
    await wait()
}
const shown = () => view.chat.messages.map(message => message.parts.map(part => (part.type === 'text' ? part.text : '')).join(''))

const encoder = new TextEncoder()
const emit = (runId: string, chunk: Record<string, unknown>) => streams.get(runId)!.enqueue(encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`))
const stream = async (runId: string, text: string) => {
    emit(runId, { type: 'start' })
    emit(runId, { type: 'text-start', id: 't' })
    emit(runId, { type: 'text-delta', id: 't', delta: text })
    await wait()
}
// The end of a run: its stream closes, its reply is stored.
const end = async (runId: string, reply: UIMessage) => {
    engine.stored = [...engine.stored, reply]
    engine.ended.add(runId)
    if (engine.active === runId) engine.active = null
    if (streams.has(runId)) {
        emit(runId, { type: 'text-end', id: 't' })
        emit(runId, { type: 'finish' })
        streams.get(runId)!.close()
    }
    await wait()
}
const startElsewhere = async (runId: string) => {
    engine.active = runId
    await row(true)
}
// The row written while it already reads as working: nothing the chat is given changes.
const writtenAgain = async () => {
    await act(async () => sessionRows.update({ id: 'session-1', status: 'working' } as Tables<'sessions'>))
    await wait()
}
const store = (question: UIMessage) => {
    engine.stored = [...engine.stored, question]
}

// A turn sent from this tab, whole.
async function sendHere() {
    engine.active = 'run-here'
    await act(async () => void view.chat.send({ text: 'From here' }))
    await row(true)
    store(said('engine-u2', 'user', 'From here'))
    await stream('run-here', 'Done here')
    await end('run-here', said('engine-a2', 'assistant', 'Done here'))
    await row(false)
}

beforeEach(async () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    streams = new Map()
    resumed = []
    engine.stored = [said('engine-u1', 'user', 'Hi'), said('engine-a1', 'assistant', 'Hello')]
    engine.active = null
    engine.failures = 0
    engine.ended = new Set()
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
        const runId = init?.method === 'POST' ? engine.active! : new URL(url, 'http://hub.test').searchParams.get('runId')!
        if (init?.method !== 'POST') resumed.push(runId)
        const body = new ReadableStream<Uint8Array>({ start: controller => void streams.set(runId, controller) })
        return new Response(body, { headers: { 'X-Session-Id': 'session-1', 'X-Run-Id': runId } })
    })
    root = createRoot(document.createElement('div'))
    await row(false)
})

afterEach(() => {
    act(() => root.unmount())
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

describe('useCoworkerHistory on a run started from another device', () => {
    it('follows it in a tab that sent nothing yet', async () => {
        store(said('engine-u2', 'user', 'From the phone'))
        await startElsewhere('run-phone')
        await stream('run-phone', 'On it')
        expect(resumed).toEqual(['run-phone'])
        expect(shown()).toEqual(['Hi', 'Hello', 'From the phone', 'On it'])
    })

    it('follows it in a tab that already sent a message', async () => {
        await sendHere()
        store(said('engine-u3', 'user', 'From the phone'))
        await startElsewhere('run-phone')
        await stream('run-phone', 'On it')
        expect(resumed).toEqual(['run-phone'])
        expect(shown()).toEqual(['Hi', 'Hello', 'From here', 'Done here', 'From the phone', 'On it'])
    })

    it('asks again for the run when the read of it failed', async () => {
        store(said('engine-u2', 'user', 'From the phone'))
        engine.failures = 1
        await startElsewhere('run-phone')
        expect(engine.failures).toBe(0)
        expect(resumed).toEqual([])
        await wait(3000)
        await stream('run-phone', 'On it')
        expect(resumed).toEqual(['run-phone'])
        expect(shown()).toEqual(['Hi', 'Hello', 'From the phone', 'On it'])
    })

    it('follows the next one after having followed one', async () => {
        store(said('engine-u2', 'user', 'First'))
        await startElsewhere('run-phone-1')
        await stream('run-phone-1', 'One')
        await end('run-phone-1', said('engine-a2', 'assistant', 'One'))
        await row(false)
        store(said('engine-u3', 'user', 'Second'))
        await startElsewhere('run-phone-2')
        await stream('run-phone-2', 'Two')
        expect(resumed).toEqual(['run-phone-1', 'run-phone-2'])
        expect(shown()).toEqual(['Hi', 'Hello', 'First', 'One', 'Second', 'Two'])
    })

    it('follows the run that takes over while the conversation still reads as working', async () => {
        store(said('engine-u2', 'user', 'First'))
        await startElsewhere('run-phone-1')
        await stream('run-phone-1', 'One')
        engine.active = 'run-phone-2'
        await end('run-phone-1', said('engine-a2', 'assistant', 'One'))
        store(said('engine-u3', 'user', 'Send this now'))
        await wait(1000)
        await stream('run-phone-2', 'Two')
        expect(resumed).toEqual(['run-phone-1', 'run-phone-2'])
        expect(shown()).toEqual(['Hi', 'Hello', 'First', 'One', 'Send this now', 'Two'])
    })

    it('follows the next run when the end of the one before was never told', async () => {
        await row(true)
        expect(resumed).toEqual([])
        store(said('engine-u2', 'user', 'From the phone'))
        engine.active = 'run-phone'
        await writtenAgain()
        await stream('run-phone', 'On it')
        expect(resumed).toEqual(['run-phone'])
        expect(shown()).toEqual(['Hi', 'Hello', 'From the phone', 'On it'])
    })

    it('follows a run once, however many times its row is written', async () => {
        store(said('engine-u2', 'user', 'From the phone'))
        await startElsewhere('run-phone')
        await writtenAgain()
        await stream('run-phone', 'On it')
        await writtenAgain()
        await end('run-phone', said('engine-a2', 'assistant', 'On it'))
        engine.active = 'run-phone'
        await writtenAgain()
        expect(resumed).toEqual(['run-phone'])
        expect(shown()).toEqual(['Hi', 'Hello', 'From the phone', 'On it'])
    })

    it('waits for its question, and keeps the reply this tab streamed meanwhile', async () => {
        await sendHere()
        await startElsewhere('run-phone')
        await wait(8000)
        expect(resumed).toEqual([])
        expect(view.awaited).toBe(false)
        expect(shown()).toEqual(['Hi', 'Hello', 'From here', 'Done here'])
        store(said('engine-u3', 'user', 'From the phone'))
        await wait(3000)
        await stream('run-phone', 'On it')
        expect(shown()).toEqual(['Hi', 'Hello', 'From here', 'Done here', 'From the phone', 'On it'])
    })

    it('follows a run carried on without a question, after a bounded wait', async () => {
        await sendHere()
        await startElsewhere('run-resumed')
        await wait(35_000)
        await stream('run-resumed', 'Where I left off')
        expect(resumed).toEqual(['run-resumed'])
        expect(shown()).toEqual(['Hi', 'Hello', 'From here', 'Done here', 'Where I left off'])
    })

    it('shows the whole turn without a replay when it ended before its question was read', async () => {
        await sendHere()
        await startElsewhere('run-phone')
        await wait(1000)
        store(said('engine-u3', 'user', 'From the phone'))
        await end('run-phone', said('engine-a3', 'assistant', 'Done there'))
        await row(false)
        await wait(10_000)
        expect(resumed).toEqual([])
        expect(shown()).toEqual(['Hi', 'Hello', 'From here', 'Done here', 'From the phone', 'Done there'])
    })

    it('gives way to a message sent from this tab during the wait', async () => {
        await sendHere()
        await startElsewhere('run-phone')
        await wait(1000)
        engine.active = 'run-here-2'
        await act(async () => void view.chat.send({ text: 'Again' }))
        await stream('run-here-2', 'Again done')
        store(said('engine-u3', 'user', 'Again'))
        await wait(10_000)
        expect(resumed).toEqual([])
        expect(shown().slice(-2)).toEqual(['Again', 'Again done'])
    })

    it('never replays the run of this tab, still named by the engine a moment after its stream closed', async () => {
        engine.active = 'run-here'
        await act(async () => void view.chat.send({ text: 'From here' }))
        await row(true)
        await stream('run-here', 'Done here')
        emit('run-here', { type: 'finish' })
        streams.get('run-here')!.close()
        await wait(5000)
        expect(resumed).toEqual([])
        expect(shown().slice(-2)).toEqual(['From here', 'Done here'])
    })
})
