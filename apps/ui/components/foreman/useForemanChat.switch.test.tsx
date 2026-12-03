// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

// RER-654: switching threads of the Chief of Staff while two of them run. A thread reopened on a run
// in flight chases that run, then reads its transcript back: that read must land in its own thread,
// never in the one on screen once the person has moved on.

const mocks = vi.hoisted(() => ({ runs: new Map<string, Promise<unknown>>() }))

vi.mock('@/hooks/useRunReconnect', () => ({ useRunReconnect: () => false }))
vi.mock('@/hooks/useAgentContext', () => ({ reReadAgentsChangedBy: vi.fn() }))
vi.mock('@/hooks/useTranscriptCatchUp', () => ({ useTranscriptCatchUp: () => {} }))
vi.mock('@/hooks/useWorkspaceConnections', () => ({ refreshWorkspaceConnections: vi.fn() }))
vi.mock('@/components/foreman/useForemanSurface', () => ({ refreshForemanSurface: vi.fn() }))
vi.mock('@/components/foreman/foremanClientTools', () => ({ isForemanClientTool: () => false, runForemanClientTool: vi.fn() }))
vi.mock('@/app/api/_actions/agent.actions', () => ({ getRunAction: (_agent: string, runId: string) => mocks.runs.get(runId) ?? Promise.resolve(null) }))
vi.mock('@/supabase/client', () => ({ createClient: () => ({}) }))
vi.mock('@/supabase/session/SessionProvider', () => ({ useSession: () => ({ workspace: null, refreshPhoneStep: vi.fn() }), useIsWorkspaceAdmin: () => true }))

const { useForemanChat } = await import('@/components/foreman/useForemanChat')
const { useForemanStore } = await import('@/stores/foreman.store')

const text = (id: string, role: 'user' | 'assistant', body: string) => ({ id, role, parts: [{ type: 'text', text: body }] })

// The YouTube brief thread: two turns, its last run just ended with its answer.
const YOUTUBE = [text('y1', 'user', 'Write the YouTube brief'), text('y2', 'assistant', 'Brief published'), text('y3', 'user', 'Remove section 9'), text('y4', 'assistant', 'Done, brief updated')]
// The Trustpilot thread: its run is still going, so its transcript ends on the person's message.
const TRUSTPILOT = [text('t1', 'user', 'Ask the customers for a Trustpilot review')]

let conversations: Record<string, { messages: unknown[]; activeRunId: string }> = {}
// The live stream of a run, by its id, for a chat that picks it up again: none answers 204.
let liveStreams: Record<string, ReadableStream<Uint8Array>> = {}

function engineFetch(input: string | URL | Request) {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, 'http://hub.test')
    if (url.pathname === '/api/chat/resume') {
        const stream = liveStreams[url.searchParams.get('runId') ?? '']
        return Promise.resolve(stream ? new Response(stream, { headers: { 'Content-Type': 'text/event-stream', 'x-vercel-ai-ui-message-stream': 'v1' } }) : new Response(null, { status: 204 }))
    }
    const sessionId = url.searchParams.get('sessionId') ?? ''
    const conversation = conversations[sessionId]
    return Promise.resolve(Response.json(conversation ? { sessionId, ...conversation } : null))
}

let root: Root | null = null

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// The chat hands its messages over at most every 80ms (experimental_throttle): wait past it.
async function settle() {
    for (let i = 0; i < 5; i++) await act(async () => await new Promise(resolve => setTimeout(resolve, 100)))
}

async function openYoutubeWhileItRuns() {
    vi.stubGlobal('fetch', vi.fn(engineFetch))
    let endRun: (run: unknown) => void = () => {}
    mocks.runs.set('run-youtube', new Promise(resolve => (endRun = resolve)))
    // The Trustpilot run is still being looked up when the YouTube one ends.
    mocks.runs.set('run-trustpilot', new Promise(() => {}))

    useForemanStore.setState({ surface: 'engine', open: true, generalId: 'general', sessionId: 'general', draftId: null })
    act(() => useForemanStore.getState().openThread('youtube'))

    const chat = { current: null as ReturnType<typeof useForemanChat> | null }
    function Chat() {
        chat.current = useForemanChat()
        return null
    }
    root = createRoot(document.createElement('div'))
    await act(async () => root!.render(createElement(Chat)))
    await settle()
    const endYoutubeRun = async () => {
        await act(async () => endRun({ status: 'completed' }))
        await settle()
    }
    return { chat, endYoutubeRun }
}

const ids = (chat: { current: ReturnType<typeof useForemanChat> | null }) => chat.current!.messages.map(message => message.id)

describe('useForemanChat switching threads while two of them run', () => {
    afterEach(() => {
        act(() => root?.unmount())
        root = null
        vi.unstubAllGlobals()
        mocks.runs.clear()
        liveStreams = {}
    })

    it('keeps the transcript of the thread it left out of the thread on screen', async () => {
        conversations = { youtube: { messages: YOUTUBE, activeRunId: 'run-youtube' }, trustpilot: { messages: TRUSTPILOT, activeRunId: 'run-trustpilot' } }
        const { chat, endYoutubeRun } = await openYoutubeWhileItRuns()
        expect(ids(chat)).toEqual(['y1', 'y2', 'y3', 'y4'])

        // The person moves to the Trustpilot tab while the YouTube run is still going.
        act(() => useForemanStore.getState().openThread('trustpilot'))
        await settle()
        expect(ids(chat)).toEqual(['t1'])

        // The YouTube run ends: the YouTube thread reads its transcript back.
        await endYoutubeRun()

        expect(useForemanStore.getState().sessionId).toBe('trustpilot')
        expect(ids(chat)).toEqual(['t1'])
    })

    it('keeps the run of the thread on screen when the stream of the thread it left ends', async () => {
        conversations = { youtube: { messages: YOUTUBE.slice(0, 3), activeRunId: 'run-youtube' }, trustpilot: { messages: TRUSTPILOT, activeRunId: 'run-trustpilot' } }
        // The YouTube run is still going: the chat picks its stream up again.
        const encoder = new TextEncoder()
        let youtubeStream: ReadableStreamDefaultController<Uint8Array> | null = null
        liveStreams = { 'run-youtube': new ReadableStream({ start: controller => void (youtubeStream = controller) }) }
        mocks.runs.set('run-youtube', Promise.resolve({ status: 'running' }))
        mocks.runs.set('run-trustpilot', new Promise(() => {}))
        vi.stubGlobal('fetch', vi.fn(engineFetch))
        useForemanStore.setState({ surface: 'engine', open: true, generalId: 'general', sessionId: 'general', draftId: null, engineRunId: null })
        act(() => useForemanStore.getState().openThread('youtube'))
        function Chat() {
            useForemanChat()
            return null
        }
        root = createRoot(document.createElement('div'))
        await act(async () => root!.render(createElement(Chat)))
        await settle()
        expect(useForemanStore.getState().engineRunId).toBe('run-youtube')

        act(() => useForemanStore.getState().openThread('trustpilot'))
        await settle()
        expect(useForemanStore.getState().engineRunId).toBe('run-trustpilot')

        // The YouTube run ends while the Trustpilot thread is on screen. Its stream may be closed already:
        // leaving the thread is allowed to close it.
        await act(async () => {
            try {
                for (const chunk of [{ type: 'start' }, { type: 'finish' }]) youtubeStream!.enqueue(encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`))
                youtubeStream!.close()
            } catch {}
        })
        await settle()

        expect(useForemanStore.getState().engineRunId).toBe('run-trustpilot')
    })

    it('still reads the answer back into the thread that stayed on screen', async () => {
        // Opened mid-run, the YouTube thread ends on the person's message; the answer lands once the run is over.
        conversations = { youtube: { messages: YOUTUBE.slice(0, 3), activeRunId: 'run-youtube' } }
        const { chat, endYoutubeRun } = await openYoutubeWhileItRuns()
        expect(ids(chat)).toEqual(['y1', 'y2', 'y3'])

        conversations.youtube.messages = YOUTUBE
        await endYoutubeRun()

        expect(ids(chat)).toEqual(['y1', 'y2', 'y3', 'y4'])
    })
})
