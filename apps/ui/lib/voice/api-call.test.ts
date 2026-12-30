import { CALL_PICK_UP_MARKER } from '@rerun/contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { countingStream, FIFTY_MB } from '@/test/oversized-body'

import type { ApiCall } from './api-call-token'

const coworkerTurn = vi.hoisted(() => vi.fn())
const foremanTurn = vi.hoisted(() => vi.fn())
const transcribe = vi.hoisted(() => vi.fn())
const speech = vi.hoisted(() => vi.fn())
const cancel = vi.hoisted(() => vi.fn(async () => {}))
const endCall = vi.hoisted(() => vi.fn(async () => true))
const keyActive = vi.hoisted(() => vi.fn(async () => true))
const member = vi.hoisted(() => vi.fn(async (): Promise<unknown> => ({ kind: 'user', userId: 'user-1', workspaceId: 7 })))

vi.mock('@/app/api/_services/mcp-account/coworker-turn', () => ({ startCoworkerTurn: coworkerTurn }))
vi.mock('@/lib/foreman/member-turn', () => ({ startForemanTurnAsMember: foremanTurn }))
vi.mock('@/lib/ai/transcribe', () => ({ transcribeAudio: transcribe }))
vi.mock('@/lib/ai/speak', () => ({ countSpeech: () => {}, SPEAK_CONTEXT_CHARS: 300, SPEECH_TIMEOUT_MS: 20_000, speechStream: speech, withSpeechSlot: (run: () => Promise<unknown>) => run() }))
vi.mock('@/lib/engine/client', () => ({ cancelRun: cancel }))
vi.mock('@/lib/engine/client/sessions', () => ({ endCall }))
vi.mock('@/lib/mcp/api-keys', () => ({ apiKeyStillActive: keyActive }))
vi.mock('@/lib/workspace/features.server', () => ({ workspaceFeaturesOf: async () => ({ apiKeys: true }) }))
vi.mock('@/lib/workspace/ai-data.server', () => ({ workspaceAiRegion: async () => 'global' }))
vi.mock('@/app/api/_auth/access', () => ({ memberActor: member, workspaceActor: (workspaceId: number) => ({ kind: 'workspace', workspaceId }) }))
const existingSession = vi.hoisted(() => vi.fn())

vi.mock('@/app/api/_services/chat.service', () => ({ resolveAgentTarget: async () => ({ conn: { workspaceId: 7 }, engineAgentId: 'engine-scout' }), getExistingSession: existingSession }))

const { callTurnResponse, endApiCall, forgetLiveCalls, interruptCall, openCall, readCaller, readTurnInput } = await import('./api-call')
const { mintApiCallToken } = await import('./api-call-token')

const CALL: ApiCall = { workspaceId: 7, userId: 'user-1', keyId: 'key-1', agentId: 'agent-scout', callId: 'call-1', sessionId: null, language: 'de', voice: 'de-susi' }
const CALLER = { call: CALL, actor: { kind: 'user' as const, userId: 'user-1', workspaceId: 7, role: 'admin' as const, boxScope: 'all' as const } }

// An engine answer as the hub reads it: the UI message stream, one chunk per event. `hold` keeps it
// open after its chunks, the way a run still at work does.
function engineAnswer(deltas: string[], { hold = false } = {}): Response {
    const encoder = new TextEncoder()
    const chunks = [{ type: 'start' }, { type: 'text-start', id: 't' }, ...deltas.map(delta => ({ type: 'text-delta', id: 't', delta })), ...(hold ? [] : [{ type: 'text-end', id: 't' }, { type: 'finish' }])]
    const body = new ReadableStream<Uint8Array>({
        start(controller) {
            for (const chunk of chunks) controller.enqueue(encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`))
            if (!hold) controller.close()
        },
    })
    return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } })
}

function voiceOf(text: string): ReadableStream<Uint8Array> {
    return new ReadableStream({
        start(controller) {
            controller.enqueue(new TextEncoder().encode(`mp3:${text}`))
            controller.close()
        },
    })
}

type Event = { event: string; data: Record<string, unknown> }

async function eventsOf(res: Response): Promise<Event[]> {
    const text = await res.text()
    return text
        .split('\n\n')
        .filter(Boolean)
        .map(block => {
            const [eventLine, dataLine] = block.split('\n')
            return { event: eventLine!.slice('event: '.length), data: JSON.parse(dataLine!.slice('data: '.length)) as Record<string, unknown> }
        })
}

function startedTurn(answer: Response, runId = 'run-1') {
    return { conn: { workspaceId: 7 }, engineAgentId: 'engine-scout', res: answer, runId, sessionId: 'engine-session', conversationId: 'conversation-1' }
}

describe('a call opened by an API key', () => {
    beforeEach(() => {
        vi.stubEnv('MOBILE_OAUTH_TICKET_SECRET', 'test-secret')
        forgetLiveCalls()
        speech.mockImplementation(async (text: string) => voiceOf(text))
    })
    afterEach(() => {
        vi.unstubAllEnvs()
        vi.clearAllMocks()
    })

    it('picks up first, in a conversation titled Call, and says the greeting sentence by sentence', async () => {
        coworkerTurn.mockResolvedValueOnce(startedTurn(engineAnswer(['Hallo! Wie ', 'kann ich helfen?'])))
        const events = await eventsOf(await callTurnResponse(CALLER, { kind: 'pickUp' }, new AbortController().signal))

        expect(coworkerTurn).toHaveBeenCalledWith(CALLER.actor, 'agent-scout', CALL_PICK_UP_MARKER, undefined, 'user-1', expect.objectContaining({ call: { id: 'call-1', thinking: 'off', language: 'de' }, title: 'Call' }))
        expect(events.map(({ event }) => event)).toEqual(['turn', 'sentence', 'audio', 'sentence', 'audio', 'done'])
        expect(events.filter(({ event }) => event === 'sentence').map(({ data }) => data.text)).toEqual(['Hallo!', 'Wie kann ich helfen?'])
        expect(Buffer.from(events[2]!.data.data as string, 'base64').toString()).toBe('mp3:Hallo!')
        expect(speech).toHaveBeenLastCalledWith('Wie kann ich helfen?', expect.objectContaining({ id: 'de-susi' }), 'de', 'Hallo!', expect.any(AbortSignal))
        expect(events.at(-1)!.data).toEqual({ status: 'completed' })
    })

    it('says what it heard, then continues the conversation the pick-up opened', async () => {
        coworkerTurn.mockResolvedValueOnce(startedTurn(engineAnswer(['Hallo.'])))
        await eventsOf(await callTurnResponse(CALLER, { kind: 'pickUp' }, new AbortController().signal))
        coworkerTurn.mockResolvedValueOnce(startedTurn(engineAnswer(['Gern.']), 'run-2'))
        transcribe.mockResolvedValueOnce('Schick den Bericht an Sarah')

        const events = await eventsOf(await callTurnResponse(CALLER, { kind: 'audio', audio: new Uint8Array([1]), format: 'wav' }, new AbortController().signal))

        expect(events[0]).toEqual({ event: 'heard', data: { text: 'Schick den Bericht an Sarah' } })
        expect(events[1]).toEqual({ event: 'turn', data: { conversationId: 'conversation-1', runId: 'run-2' } })
        expect(coworkerTurn).toHaveBeenLastCalledWith(CALLER.actor, 'agent-scout', 'Schick den Bericht an Sarah', 'engine-session', 'user-1', expect.objectContaining({ title: undefined }))
    })

    it('sends nothing when the recording held no words', async () => {
        transcribe.mockResolvedValueOnce('')
        const events = await eventsOf(await callTurnResponse(CALLER, { kind: 'audio', audio: new Uint8Array([1]), format: 'wav' }, new AbortController().signal))
        expect(events).toEqual([{ event: 'done', data: { status: 'nothing_heard' } }])
        expect(coworkerTurn).not.toHaveBeenCalled()
    })

    it('hands the text alone when the hub holds no voice', async () => {
        coworkerTurn.mockResolvedValueOnce(startedTurn(engineAnswer(['Ja. Mach ich.'])))
        const events = await eventsOf(await callTurnResponse({ ...CALLER, call: { ...CALL, voice: null } }, { kind: 'text', text: 'Geht das?' }, new AbortController().signal))
        expect(events.map(({ event }) => event)).toEqual(['heard', 'turn', 'sentence', 'sentence', 'done'])
        expect(speech).not.toHaveBeenCalled()
    })

    it('goes on to the next sentence when the voice of one fails', async () => {
        coworkerTurn.mockResolvedValueOnce(startedTurn(engineAnswer(['Eins. Zwei.'])))
        speech.mockRejectedValueOnce(new Error('Speech failed (500)'))
        const events = await eventsOf(await callTurnResponse(CALLER, { kind: 'text', text: 'Zähl' }, new AbortController().signal))
        expect(events.map(({ event }) => event)).toEqual(['heard', 'turn', 'sentence', 'speech-failed', 'sentence', 'audio', 'done'])
    })

    it('stops talking and cancels the run when the caller cuts in', async () => {
        coworkerTurn.mockResolvedValueOnce(startedTurn(engineAnswer(['Also, der Bericht. Er '], { hold: true })))
        const res = await callTurnResponse(CALLER, { kind: 'text', text: 'Und der Bericht?' }, new AbortController().signal)
        await vi.waitFor(() => expect(speech).toHaveBeenCalled())

        expect(interruptCall('call-1')).toBe(true)
        const events = await eventsOf(res)

        expect(events.at(-1)).toEqual({ event: 'done', data: { status: 'interrupted' } })
        expect(cancel).toHaveBeenCalledWith({ workspaceId: 7 }, 'engine-scout', 'run-1')
        expect(interruptCall('call-1')).toBe(false)
    })

    it('cuts off the answer in flight when the next turn comes', async () => {
        coworkerTurn.mockResolvedValueOnce(startedTurn(engineAnswer(['Moment. '], { hold: true })))
        const first = await callTurnResponse(CALLER, { kind: 'text', text: 'Erste Frage' }, new AbortController().signal)
        await vi.waitFor(() => expect(coworkerTurn).toHaveBeenCalledTimes(1))
        await vi.waitFor(() => expect(speech).toHaveBeenCalled())

        coworkerTurn.mockResolvedValueOnce(startedTurn(engineAnswer(['Okay.']), 'run-2'))
        const second = await callTurnResponse(CALLER, { kind: 'text', text: 'Nein, warte' }, new AbortController().signal)

        expect((await eventsOf(first)).at(-1)!.data).toEqual({ status: 'interrupted' })
        expect(cancel).toHaveBeenCalledWith({ workspaceId: 7 }, 'engine-scout', 'run-1')
        expect((await eventsOf(second)).at(-1)!.data).toEqual({ status: 'completed' })
    })

    it('talks to the Chief of Staff in a conversation of the member behind the key', async () => {
        foremanTurn.mockResolvedValueOnce({ target: { conn: { workspaceId: 7 }, engineAgentId: 'engine-foreman' }, res: engineAnswer(['Hi.']), runId: 'run-1', conversationId: 'thread-1' })
        const events = await eventsOf(await callTurnResponse({ ...CALLER, call: { ...CALL, agentId: 'foreman' } }, { kind: 'pickUp' }, new AbortController().signal))
        expect(foremanTurn).toHaveBeenCalledWith(CALLER.actor, CALL_PICK_UP_MARKER, undefined, expect.objectContaining({ call: { id: 'call-1', thinking: 'off', language: 'de' } }))
        expect(events[0]).toEqual({ event: 'turn', data: { conversationId: 'thread-1', runId: 'run-1' } })
    })

    it('says why a turn could not start', async () => {
        coworkerTurn.mockRejectedValueOnce(new Error('The coworker could not be reached: 502'))
        const events = await eventsOf(await callTurnResponse(CALLER, { kind: 'text', text: 'Hallo?' }, new AbortController().signal))
        expect(events.slice(1)).toEqual([
            { event: 'error', data: { code: 'turn_failed', message: 'The coworker could not be reached: 502' } },
            { event: 'done', data: { status: 'failed' } },
        ])
    })

    it('holds two calls at most in a workspace', async () => {
        expect(openCall({ callId: 'a', workspaceId: 7, sessionId: null })).toBe(true)
        expect(openCall({ callId: 'b', workspaceId: 7, sessionId: null })).toBe(true)
        expect(openCall({ callId: 'c', workspaceId: 7, sessionId: null })).toBe(false)
        expect(openCall({ callId: 'd', workspaceId: 8, sessionId: null })).toBe(true)
        expect(openCall({ callId: 'c', workspaceId: 7, sessionId: null }, Date.now() + 11 * 60 * 1000)).toBe(true)
    })

    it('keeps the conversation of a call that went quiet, which no longer counts against the workspace', async () => {
        vi.useFakeTimers({ toFake: ['Date'] })
        try {
            openCall({ callId: 'call-1', workspaceId: 7, sessionId: null })
            coworkerTurn.mockResolvedValueOnce(startedTurn(engineAnswer(['Hallo.'])))
            await eventsOf(await callTurnResponse(CALLER, { kind: 'pickUp' }, new AbortController().signal))

            vi.setSystemTime(Date.now() + 11 * 60 * 1000)
            expect(openCall({ callId: 'b', workspaceId: 7, sessionId: null })).toBe(true)
            coworkerTurn.mockResolvedValueOnce(startedTurn(engineAnswer(['Gern.']), 'run-2'))
            await eventsOf(await callTurnResponse(CALLER, { kind: 'text', text: 'Noch da?' }, new AbortController().signal))
            expect(coworkerTurn).toHaveBeenLastCalledWith(CALLER.actor, 'agent-scout', 'Noch da?', 'engine-session', 'user-1', expect.anything())
        } finally {
            vi.useRealTimers()
        }
    })

    it('takes a quiet call back only while the workspace has a place for it', async () => {
        vi.useFakeTimers({ toFake: ['Date'] })
        try {
            openCall({ callId: 'call-1', workspaceId: 7, sessionId: null })
            vi.setSystemTime(Date.now() + 11 * 60 * 1000)
            openCall({ callId: 'b', workspaceId: 7, sessionId: null })
            openCall({ callId: 'c', workspaceId: 7, sessionId: null })
            const res = await callTurnResponse(CALLER, { kind: 'text', text: 'Hallo?' }, new AbortController().signal)
            expect(res.status).toBe(429)
            expect(coworkerTurn).not.toHaveBeenCalled()
        } finally {
            vi.useRealTimers()
        }
    })

    it('goes on in the conversation the caller sends back once the hub forgot the call', async () => {
        existingSession.mockResolvedValueOnce({ sessionId: 'conversation-1', agentId: 'agent-scout', engineSessionId: 'engine-session', archived: false })
        coworkerTurn.mockResolvedValueOnce(startedTurn(engineAnswer(['Ja.']), 'run-2'))
        await eventsOf(await callTurnResponse(CALLER, { kind: 'text', text: 'Und jetzt?' }, new AbortController().signal, 'conversation-1'))
        expect(existingSession).toHaveBeenCalledWith('conversation-1', CALLER.actor)
        expect(coworkerTurn).toHaveBeenLastCalledWith(CALLER.actor, 'agent-scout', 'Und jetzt?', 'engine-session', 'user-1', expect.objectContaining({ title: undefined }))

        forgetLiveCalls()
        foremanTurn.mockResolvedValueOnce({ target: { conn: { workspaceId: 7 }, engineAgentId: 'engine-foreman' }, res: engineAnswer(['Ja.']), runId: 'run-3', conversationId: 'thread-1' })
        await eventsOf(await callTurnResponse({ ...CALLER, call: { ...CALL, agentId: 'foreman' } }, { kind: 'text', text: 'Und jetzt?' }, new AbortController().signal, 'thread-1'))
        expect(foremanTurn).toHaveBeenCalledWith(CALLER.actor, 'Und jetzt?', 'thread-1', expect.anything())
    })

    it('refuses to go on in a conversation of another coworker', async () => {
        existingSession.mockResolvedValueOnce({ sessionId: 'conversation-9', agentId: 'agent-other', engineSessionId: 'engine-other', archived: false })
        const events = await eventsOf(await callTurnResponse(CALLER, { kind: 'text', text: 'Hallo?' }, new AbortController().signal, 'conversation-9'))
        expect(events.at(-2)).toMatchObject({ event: 'error', data: { code: 'turn_failed', message: expect.stringContaining('No conversation conversation-9 of this coworker') } })
        expect(coworkerTurn).not.toHaveBeenCalled()
    })

    it('frees its place and lets go of the CLI when it hangs up', async () => {
        openCall({ callId: 'call-1', workspaceId: 7, sessionId: null })
        expect(await endApiCall(CALLER)).toBe(true)
        expect(endCall).toHaveBeenCalledWith({ workspaceId: 7 }, 'engine-scout', 'call-1')
        openCall({ callId: 'b', workspaceId: 7, sessionId: null })
        expect(openCall({ callId: 'c', workspaceId: 7, sessionId: null })).toBe(true)
    })
})

describe('who talks on a call', () => {
    beforeEach(() => vi.stubEnv('MOBILE_OAUTH_TICKET_SECRET', 'test-secret'))
    afterEach(() => {
        vi.unstubAllEnvs()
        vi.clearAllMocks()
    })

    const ask = (token: string | null, callId = 'call-1') => readCaller(new Request(`http://hub/api/voice/calls/${callId}/turn`, { method: 'POST', headers: token ? { Authorization: `Bearer ${token}` } : {} }), callId)

    it('is the member behind the key, for the call of its token', async () => {
        const caller = await ask(mintApiCallToken(CALL))
        expect(caller).toEqual({ call: CALL, actor: { kind: 'user', userId: 'user-1', workspaceId: 7 } })
    })

    it('is nobody without a token, with a token of another call, or once the key is revoked or the member gone', async () => {
        expect(((await ask(null)) as Response).status).toBe(401)
        expect(((await ask(mintApiCallToken(CALL), 'call-2')) as Response).status).toBe(401)
        keyActive.mockResolvedValueOnce(false)
        expect(((await ask(mintApiCallToken(CALL))) as Response).status).toBe(401)
        member.mockResolvedValueOnce(null)
        expect(((await ask(mintApiCallToken(CALL))) as Response).status).toBe(401)
    })
})

describe('what a turn carries', () => {
    const turn = (body: BodyInit | null, headers: Record<string, string> = {}, query = '') => readTurnInput(new Request(`http://hub/api/voice/calls/call-1/turn${query}`, { method: 'POST', body, headers, duplex: 'half' } as RequestInit))

    it('reads an empty body as the pick-up, JSON as text, anything else as a recording', async () => {
        expect(await turn(null)).toEqual({ kind: 'pickUp' })
        expect(await turn(JSON.stringify({ text: ' Hallo ' }), { 'Content-Type': 'application/json' })).toEqual({ kind: 'text', text: 'Hallo' })
        expect(await turn(new Uint8Array([1, 2]), { 'Content-Type': 'audio/wav' })).toEqual({ kind: 'audio', audio: new Uint8Array([1, 2]), format: 'wav' })
        expect(await turn(new Uint8Array([1, 2]), { 'Content-Type': 'application/octet-stream' }, '?format=m4a')).toMatchObject({ kind: 'audio', format: 'm4a' })
    })

    it('reads an empty body as the pick-up whatever its Content-Type', async () => {
        expect(await turn(null, { 'Content-Type': 'application/json' })).toEqual({ kind: 'pickUp' })
    })

    it('refuses a recording of 10 MB or more before reading it, and one the middleware cut at the limit', async () => {
        expect(((await turn(new Uint8Array([1]), { 'Content-Type': 'audio/wav', 'Content-Length': String(11 * 1024 * 1024) })) as Response).status).toBe(413)
        expect(((await turn(new Uint8Array(10 * 1024 * 1024), { 'Content-Type': 'audio/wav' })) as Response).status).toBe(413)
    })

    it('stops reading a recording past 10 MB that did not say its length', async () => {
        const body = countingStream(FIFTY_MB)
        expect(((await turn(body.stream, { 'Content-Type': 'audio/wav' })) as Response).status).toBe(413)
        expect(body.pulled()).toBeLessThanOrEqual(12 * 1024 * 1024)
    })

    it('refuses a recording it cannot name, and JSON without text', async () => {
        expect(((await turn(new Uint8Array([1]), { 'Content-Type': 'application/octet-stream' })) as Response).status).toBe(415)
        expect(((await turn(JSON.stringify({}), { 'Content-Type': 'application/json' })) as Response).status).toBe(400)
    })
})
