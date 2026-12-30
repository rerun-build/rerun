import 'server-only'

import { bestEffort, CALL_PICK_UP_MARKER, CALL_SESSION_TITLE, callSpeechLanguage, callVoiceById, FOREMAN_AGENT_ID, isCallPickUp, readCapped, reportBestEffortFailure, speakablePieces, spokenText, takeSentences, type VoiceCall } from '@rerun/contracts'
import { parseJsonEventStream, uiMessageChunkSchema } from 'ai'

import { memberActor, workspaceActor, type Actor } from '@/app/api/_auth/access'
import { AuthorizationError } from '@/app/api/_auth/errors'
import { getExistingSession, resolveAgentTarget } from '@/app/api/_services/chat.service'
import { startCoworkerTurn } from '@/app/api/_services/mcp-account/coworker-turn'
import { countSpeech, SPEAK_CONTEXT_CHARS, SPEECH_TIMEOUT_MS, speechStream, withSpeechSlot } from '@/lib/ai/speak'
import { audioFormatOf } from '@/lib/apps/attachments'
import { transcribeAudio } from '@/lib/ai/transcribe'
import { cancelRun } from '@/lib/engine/client'
import { endCall } from '@/lib/engine/client/sessions'
import { startForemanTurnAsMember } from '@/lib/foreman/member-turn'
import { apiKeyStillActive } from '@/lib/mcp/api-keys'
import { memberBehindKey } from '@/lib/mcp/member'
import { discardBody } from '@/lib/net/discard-body'
import { minuteWindow, tooManyCalls } from '@/lib/rate-limit/window'
import { bearerToken } from '@/lib/secure-compare'
import { workspaceAiRegion } from '@/lib/workspace/ai-data.server'
import { workspaceFeaturesOf } from '@/lib/workspace/features.server'

import { API_CALL_TTL_MS, readApiCallToken, type ApiCall } from './api-call-token'
import { TRANSCRIPTION_FORMATS } from './recording'

// A call opened by an API key (`start_call`) and talked through over HTTP: each turn sends what the
// caller said and streams back what the coworker answers, sentence by sentence, in text and in voice.
// The hub does here what the phone does on its own side in a call of the app.

export const MAX_LIVE_CALLS_PER_WORKSPACE = 2
// A call nobody talked in for this long no longer counts against the workspace.
const CALL_IDLE_MS = 10 * 60 * 1000
// The middleware tees request bodies and truncates them at 10 MB.
const MAX_TURN_AUDIO_BYTES = 10 * 1024 * 1024
const MAX_TURN_TEXT_CHARS = 4000
// A turn starts a run: a person talking does not send one every two seconds for a minute.
const callTurns = minuteWindow(30, callId => console.warn('[voice-api] a call is over its turns of the minute', { callId }))

// What a turn was given besides the whole recording: `wav`, `mp3` and `flac` too, which the phone
// never records but an app of one's own often does.
const CALL_AUDIO_FORMATS: ReadonlySet<string> = new Set([...TRANSCRIPTION_FORMATS, 'wav', 'mp3', 'flac'])

type LiveTurn = { abort: AbortController; cancel: (() => Promise<void>) | null }
type LiveCall = { workspaceId: number; openedAt: number; lastAt: number; sessionId: string | null; turn: LiveTurn | null }

// The calls of this process. The hub runs one process: a call is only ever talked to here. A call
// stays known for as long as its token lasts, so one that went quiet still knows its conversation.
const calls = new Map<string, LiveCall>()

function counts(call: LiveCall, now: number): boolean {
    return call.turn !== null || now - call.lastAt < CALL_IDLE_MS
}

function liveCallsOf(workspaceId: number, now: number): number {
    let count = 0
    for (const [callId, call] of calls) {
        if (now - call.openedAt >= API_CALL_TTL_MS) calls.delete(callId)
        else if (call.workspaceId === workspaceId && counts(call, now)) count++
    }
    return count
}

// Takes a place for a new call, or answers false when the workspace already holds its calls.
export function openCall(call: Pick<ApiCall, 'callId' | 'workspaceId' | 'sessionId'>, now = Date.now()): boolean {
    if (liveCallsOf(call.workspaceId, now) >= MAX_LIVE_CALLS_PER_WORKSPACE) return false
    calls.set(call.callId, { workspaceId: call.workspaceId, openedAt: now, lastAt: now, sessionId: call.sessionId, turn: null })
    return true
}

// A call that went quiet takes its place again, and so does one the process does not know (the hub
// restarted since `start_call`).
function liveCall(call: ApiCall, now = Date.now()): LiveCall | null {
    const known = calls.get(call.callId)
    if (known && (counts(known, now) || liveCallsOf(call.workspaceId, now) < MAX_LIVE_CALLS_PER_WORKSPACE)) return known
    if (known) return null
    return openCall(call, now) ? calls.get(call.callId)! : null
}

export function forgetLiveCalls(): void {
    calls.clear()
}

type Caller = { call: ApiCall; actor: Actor }

const refuse = (status: number, code: string, message: string) => Response.json({ error: { code, message } }, { status })

// Who talks on this call: the token it was handed, for the call of the path, while the key that
// opened it still opens the API and its member is still in the workspace.
export async function readCaller(request: Request, callId: string): Promise<Caller | Response> {
    const call = readApiCallToken(bearerToken(request))
    if (!call || call.callId !== callId) return refuse(401, 'unauthorized', 'Missing, expired or foreign call token: open a new call with start_call.')
    const [active, features] = await Promise.all([apiKeyStillActive(call.keyId, call.workspaceId), workspaceFeaturesOf(call.workspaceId)])
    if (!active || !features.apiKeys) return refuse(401, 'unauthorized', 'The API key that opened this call no longer opens this workspace.')
    const actor = call.userId ? await memberActor(call.workspaceId, call.userId) : workspaceActor(call.workspaceId)
    if (!actor) return refuse(401, 'unauthorized', 'The member who created the key of this call has left the workspace.')
    return { call, actor }
}

export type CallTurnInput = { kind: 'pickUp' } | { kind: 'text'; text: string } | { kind: 'audio'; audio: Uint8Array; format: string }

const TOO_LARGE = 'A recording weighs less than 10 MB.'

function parseJsonBody(body: Uint8Array): { text?: unknown } | null {
    try {
        return JSON.parse(new TextDecoder().decode(body)) as { text?: unknown } | null
    } catch {
        return null
    }
}

// The body of a turn: nothing for the pick-up, `{ "text" }` for what the caller's app already
// transcribed, else the recording itself, its format named by `?format=` or its Content-Type.
export async function readTurnInput(request: Request): Promise<CallTurnInput | Response> {
    if (Number(request.headers.get('content-length')) >= MAX_TURN_AUDIO_BYTES) return refuse(413, 'turn_too_large', TOO_LARGE)
    // A body that reaches the limit was cut there by the middleware.
    const body = request.body ? await readCapped(request.body, MAX_TURN_AUDIO_BYTES - 1) : new Uint8Array()
    if (!body) return refuse(413, 'turn_too_large', TOO_LARGE)
    // Many clients name every POST JSON, an empty one too.
    if (body.byteLength === 0) return { kind: 'pickUp' }
    const type = (request.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase()
    if (type === 'application/json') {
        const parsed = parseJsonBody(body)
        const text = typeof parsed?.text === 'string' ? parsed.text.trim() : ''
        if (!text) return refuse(400, 'invalid_turn', 'A JSON turn carries what the caller said in "text".')
        if (text.length > MAX_TURN_TEXT_CHARS) return refuse(413, 'turn_too_large', `A turn says ${MAX_TURN_TEXT_CHARS} characters at most.`)
        return { kind: 'text', text }
    }
    const format = new URL(request.url).searchParams.get('format')?.toLowerCase() || audioFormatOf(type) || ''
    if (!CALL_AUDIO_FORMATS.has(format)) return refuse(415, 'unsupported_audio', `Send the recording as one of ${[...CALL_AUDIO_FORMATS].join(', ')}, named by ?format= or the Content-Type.`)
    return { kind: 'audio', audio: body, format }
}

// What the turn in flight is cut off with: its voice stops at once, its run is cancelled behind it.
function stopTurn(live: LiveCall): boolean {
    const turn = live.turn
    if (!turn) return false
    live.turn = null
    turn.abort.abort()
    turn.cancel?.().catch(error => reportBestEffortFailure(error, 'voice api turn cancel'))
    return true
}

export function interruptCall(callId: string): boolean {
    const live = calls.get(callId)
    return live ? stopTurn(live) : false
}

// The caller hangs up: the turn in flight stops and the engine lets go of the CLI it kept open.
export async function endApiCall({ call, actor }: Caller): Promise<boolean> {
    const live = calls.get(call.callId)
    if (live) stopTurn(live)
    calls.delete(call.callId)
    const target = await resolveAgentTarget(call.agentId, 'use', actor)
    return await endCall(target.conn, target.engineAgentId, call.callId).catch((error: unknown) => {
        reportBestEffortFailure(error, 'voice api call end', { agentId: call.agentId })
        return false
    })
}

type Started = { res: Response; conversationId: string | null; runId: string; cancel: () => Promise<void> }

// The conversation a call goes on in when the hub no longer holds it (it restarted): the `conversationId`
// the caller was handed at an earlier turn. The Chief of Staff takes it as it is and checks it is the
// member's; a coworker continues the engine session behind it, once it is one of this coworker's.
async function resumedSession({ call, actor }: Caller, conversationId: string): Promise<string> {
    if (call.agentId === FOREMAN_AGENT_ID) return conversationId
    const unknown = `No conversation ${conversationId} of this coworker: send the conversationId of an earlier turn of this call, or none.`
    // Only a conversation out of reach reads as unknown: a read that failed stays the failure it is.
    const session = await getExistingSession(conversationId, actor).catch((err: unknown) => {
        if (err instanceof AuthorizationError) return null
        throw err
    })
    if (!session || session.agentId !== call.agentId || !session.engineSessionId) throw new Error(unknown)
    return session.engineSessionId
}

// The turn goes out as the phone's would: a message of the call, in its conversation.
async function startTurn(caller: Caller, live: LiveCall, message: string, resumes: string | null, signal: AbortSignal): Promise<Started> {
    const { call, actor } = caller
    live.sessionId ??= resumes ? await resumedSession(caller, resumes) : null
    const voiceCall: VoiceCall = { id: call.callId, thinking: 'off', language: call.language }
    if (call.agentId === FOREMAN_AGENT_ID) {
        const turn = await startForemanTurnAsMember(memberBehindKey(actor), message, live.sessionId ?? undefined, { call: voiceCall, signal })
        live.sessionId = turn.conversationId
        return { res: turn.res, conversationId: turn.conversationId, runId: turn.runId, cancel: () => cancelRun(turn.target.conn, turn.target.engineAgentId, turn.runId) }
    }
    const followerId = actor.kind === 'user' && !actor.organizationStaff ? actor.userId : null
    const turn = await startCoworkerTurn(actor, call.agentId, message, live.sessionId ?? undefined, followerId, { call: voiceCall, title: isCallPickUp(message) ? CALL_SESSION_TITLE : undefined, signal })
    live.sessionId = turn.sessionId ?? live.sessionId
    return { res: turn.res, conversationId: turn.conversationId, runId: turn.runId, cancel: () => cancelRun(turn.conn, turn.engineAgentId, turn.runId) }
}

type Send = (event: string, data: Record<string, unknown>) => void

// The sentences of the answer said one after the other, each announced by its text, then its voice in
// MP3 pieces. Without a voice, the text alone: the caller's app reads it with its own.
class SpokenAnswer {
    private chain: Promise<void> = Promise.resolve()
    private count = 0
    private said = ''

    constructor(
        private readonly call: ApiCall,
        private readonly send: Send,
        private readonly signal: AbortSignal
    ) {}

    say(piece: string): void {
        const index = this.count++
        this.chain = this.chain.then(() => this.speak(index, piece))
    }

    finished(): Promise<void> {
        return this.chain
    }

    private async speak(index: number, text: string): Promise<void> {
        if (this.signal.aborted) return
        this.send('sentence', { index, text })
        const voice = this.call.voice ? callVoiceById(this.call.voice) : null
        if (!voice) return
        const previous = this.said || null
        this.said = (previous ? `${previous} ${text}` : text).slice(-SPEAK_CONTEXT_CHARS)
        try {
            await withSpeechSlot(async () => {
                if (this.signal.aborted) return
                const reader = (await speechStream(text, voice, callSpeechLanguage(this.call.language), previous, AbortSignal.any([this.signal, AbortSignal.timeout(SPEECH_TIMEOUT_MS)]))).getReader()
                for (;;) {
                    const { done, value } = await reader.read()
                    if (done) break
                    this.send('audio', { index, data: Buffer.from(value).toString('base64') })
                }
                countSpeech({ workspaceId: this.call.workspaceId, source: 'api', callId: this.call.callId }, text, voice)
            })
        } catch (err) {
            if (this.signal.aborted) return
            console.warn('[voice-api] speech failed', err instanceof Error ? err.message : err)
            this.send('speech-failed', { index })
        }
    }
}

// The answer of the engine, read as it streams: each sentence is handed to the voice once whole.
async function speakAnswer(res: Response, answer: SpokenAnswer, signal: AbortSignal): Promise<'completed' | 'failed' | 'interrupted'> {
    if (!res.body) return 'failed'
    const reader = parseJsonEventStream({ stream: res.body, schema: uiMessageChunkSchema }).getReader()
    const stop = () => bestEffort(reader.cancel(), 'voice api answer stop')
    signal.addEventListener('abort', stop, { once: true })
    let text = ''
    let offset = 0
    let first = true
    let status: 'completed' | 'failed' | 'interrupted' = 'completed'
    try {
        for (;;) {
            const { done, value } = await reader.read()
            if (done || signal.aborted) break
            if (!value.success) continue
            const chunk = value.value
            if (chunk.type === 'text-delta') text += chunk.delta
            // A text part closed ends its sentence even without a terminator: a tool call comes next.
            else if (chunk.type === 'text-end') text += '\n'
            else if (chunk.type === 'error') status = 'failed'
            else if (chunk.type === 'abort') status = 'interrupted'
            const { sentences, next } = takeSentences(text, offset, first)
            offset = next
            if (sentences.length) first = false
            sentences.flatMap(sentence => speakablePieces(sentence)).forEach(piece => answer.say(piece))
        }
    } catch (err) {
        if (!signal.aborted) throw err
    } finally {
        signal.removeEventListener('abort', stop)
    }
    if (signal.aborted) return 'interrupted'
    speakablePieces(spokenText(text.slice(offset))).forEach(piece => answer.say(piece))
    return status
}

const SSE_HEADERS = { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' }

// One turn of the call, answered as a stream of events: `heard`, `turn`, then `sentence` and `audio`
// for each sentence, and `done` last. A turn sent while the previous one still answers cuts it off.
// `resumes`: the conversationId the caller sent back, for a hub that no longer holds the call's.
export async function callTurnResponse(caller: Caller, input: CallTurnInput, requestSignal: AbortSignal, resumes: string | null = null): Promise<Response> {
    const live = liveCall(caller.call)
    if (!live) return refuse(429, 'too_many_calls', `This workspace already holds ${MAX_LIVE_CALLS_PER_WORKSPACE} calls: end one first.`)
    const retryAfter = callTurns.retryAfterSeconds(caller.call.callId)
    if (retryAfter !== null) return refuse(429, 'too_many_turns', tooManyCalls(retryAfter))

    stopTurn(live)
    const turn: LiveTurn = { abort: new AbortController(), cancel: null }
    live.turn = turn
    live.lastAt = Date.now()
    const signal = AbortSignal.any([turn.abort.signal, requestSignal])
    const encoder = new TextEncoder()

    const body = new ReadableStream<Uint8Array>({
        start: async controller => {
            let open = true
            // The caller may have hung up the request: nothing is written to a stream it closed.
            const send: Send = (event, data) => {
                if (!open || (signal.aborted && event !== 'done')) return
                try {
                    controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`))
                } catch {
                    open = false
                }
            }
            const status = await runTurn(caller, live, turn, input, resumes, send, signal).catch((err: unknown) => {
                if (signal.aborted) return 'interrupted' as const
                send('error', { code: 'turn_failed', message: err instanceof Error ? err.message : 'The turn failed' })
                return 'failed' as const
            })
            if (live.turn === turn) live.turn = null
            live.lastAt = Date.now()
            send('done', { status })
            if (open) controller.close()
        },
        cancel: () => {
            if (live.turn === turn) stopTurn(live)
        },
    })
    return new Response(body, { headers: SSE_HEADERS })
}

async function runTurn(caller: Caller, live: LiveCall, turn: LiveTurn, input: CallTurnInput, resumes: string | null, send: Send, signal: AbortSignal): Promise<'completed' | 'failed' | 'interrupted' | 'nothing_heard'> {
    let message = CALL_PICK_UP_MARKER
    if (input.kind === 'text') message = input.text
    else if (input.kind === 'audio') {
        try {
            message = await transcribeAudio(input.audio, input.format, signal, await workspaceAiRegion(caller.call.workspaceId))
        } catch (err) {
            if (signal.aborted) return 'interrupted'
            send('error', { code: 'transcription_failed', message: err instanceof Error ? err.message : 'Transcription failed' })
            return 'failed'
        }
        if (!message) return 'nothing_heard'
    }
    if (input.kind !== 'pickUp') send('heard', { text: message })
    if (signal.aborted) return 'interrupted'

    const started = await startTurn(caller, live, message, resumes, signal)
    turn.cancel = started.cancel
    if (signal.aborted) {
        discardBody(started.res)
        await started.cancel().catch(error => reportBestEffortFailure(error, 'voice api turn cancel'))
        return 'interrupted'
    }
    send('turn', { conversationId: started.conversationId, runId: started.runId })
    const answer = new SpokenAnswer(caller.call, send, signal)
    const status = await speakAnswer(started.res, answer, signal)
    // The run is over: cutting off the rest of its voice has nothing left to cancel.
    turn.cancel = null
    await answer.finished()
    return signal.aborted ? 'interrupted' : status
}
