import { hubPath, mobileApi, STREAM_DROPPED } from '@rerun/contracts'
import { DefaultChatTransport, isTextUIPart, type HttpChatTransportInitOptions, type UIMessage, type UIMessageChunk } from 'ai'
import { fetch as expoFetch } from 'expo/fetch'
import type { RefObject } from 'react'

import { clientHeader, hubHeaders, type Caller } from '@/api/client'
import { environment } from '@/config/environment'
import { healthReader } from '@/health/reader'

import type { ChatEndpoints } from './endpoints'

// Read when a send leaves, not when the transport is built: the conversation can be born from the first
// send, and the token can be refreshed between two.
export type ChatLink = {
    endpoints: ChatEndpoints
    sessionRef: RefObject<string | null>
    runRef: RefObject<string | null>
    callerRef: RefObject<Caller | null>
    onSessionRef: RefObject<(sessionId: string) => void>
    // Told the run a send started, for what waits behind the run in flight to wait behind this one.
    onRunRef?: RefObject<(runId: string) => void>
    // The message a stream let go on the way out left on screen, for the next replay to land on.
    resumeOntoRef: RefObject<string | null>
    // Set when the last reconnect could not reach the hub at all, for the hook to fall back on the transcript.
    reconnectFailedRef: RefObject<boolean>
    // Set when the network cut a stream the phone was reading, as against an error the engine wrote in it:
    // the run goes on, so the hook follows it again (RER-1648).
    streamDroppedRef: RefObject<boolean>
}

// A coworker may ask for the phone's health data only where its card can be answered.
const HEALTH_CARD = healthReader ? { healthCard: true } : {}

// The engine keeps the conversation, so a send carries only the text of the new message, as on the web.
export function lastUserText(messages: UIMessage[]): string {
    const last = messages[messages.length - 1]
    if (!last || last.role !== 'user') return ''
    return last.parts
        .filter(isTextUIPart)
        .map(part => part.text)
        .join('')
}

// The engine's stream opens without a message id, so a replay would add its run as a new message
// next to the one already on screen. Naming that message in the opening chunk makes it take its place.
export function withStartMessageId(stream: ReadableStream<UIMessageChunk>, messageId: string): ReadableStream<UIMessageChunk> {
    let named = false
    return stream.pipeThrough(
        new TransformStream<UIMessageChunk, UIMessageChunk>({
            transform(chunk, controller) {
                if (named || chunk.type !== 'start') return controller.enqueue(chunk)
                named = true
                controller.enqueue({ ...chunk, messageId })
            },
        })
    )
}

class ChatTransport extends DefaultChatTransport<UIMessage> {
    constructor(
        private readonly link: Pick<ChatLink, 'resumeOntoRef' | 'reconnectFailedRef' | 'streamDroppedRef'>,
        options: HttpChatTransportInitOptions<UIMessage>
    ) {
        super(options)
    }

    override async reconnectToStream(options: Parameters<DefaultChatTransport<UIMessage>['reconnectToStream']>[0]) {
        const messageId = this.link.resumeOntoRef.current
        this.link.resumeOntoRef.current = null
        this.link.reconnectFailedRef.current = false
        this.link.streamDroppedRef.current = false
        let stream: Awaited<ReturnType<DefaultChatTransport<UIMessage>['reconnectToStream']>>
        try {
            stream = await super.reconnectToStream(options)
        } catch (error) {
            if (!options.abortSignal?.aborted) this.link.reconnectFailedRef.current = true
            throw error
        }
        return stream && messageId ? withStartMessageId(stream, messageId) : stream
    }

    protected override processResponseStream(stream: ReadableStream<Uint8Array>) {
        return super.processResponseStream(markingDrop(stream, this.link.streamDroppedRef))
    }
}

// The engine ends every stream it writes with this event, the hub passes it on as it is.
const STREAM_END = new TextEncoder().encode('data: [DONE]')

function holds(bytes: Uint8Array, needle: Uint8Array): boolean {
    outer: for (let start = 0; start <= bytes.length - needle.length; start++) {
        for (let i = 0; i < needle.length; i++) if (bytes[start + i] !== needle[i]) continue outer
        return true
    }
    return false
}

// A read that fails is the socket giving way, and so is a stream that ends before the engine's last
// event: some networks close the socket cleanly as they go. A stop of the person's own aborts the read
// and is no drop.
function markingDrop(stream: ReadableStream<Uint8Array>, droppedRef: RefObject<boolean>): ReadableStream<Uint8Array> {
    const reader = stream.getReader()
    let ended = false
    // Set when the chat lets go of the stream itself (a stop, the way out to the background): whatever
    // the read then gives is no drop.
    let cancelled = false
    // The end of what came so far, for the closing event to be found across two chunks.
    let tail = new Uint8Array(0)
    return new ReadableStream<Uint8Array>({
        async pull(controller) {
            try {
                const next = await reader.read()
                if (cancelled) return
                if (!next.done) {
                    if (!ended) {
                        const seen = new Uint8Array(tail.length + next.value.length)
                        seen.set(tail)
                        seen.set(next.value, tail.length)
                        ended = holds(seen, STREAM_END)
                        tail = seen.slice(-(STREAM_END.length - 1))
                    }
                    controller.enqueue(next.value)
                    return
                }
                if (ended) return controller.close()
                droppedRef.current = true
                controller.error(new Error(STREAM_DROPPED))
            } catch (error) {
                if (cancelled) return
                // On Hermes the abort of expo/fetch may come as a bare object, not an Error.
                if ((error as { name?: unknown } | null)?.name !== 'AbortError') droppedRef.current = true
                controller.error(error)
            }
        },
        cancel: reason => {
            cancelled = true
            return reader.cancel(reason)
        },
    })
}

// The hub streams the engine's UI message stream as it comes; expo/fetch is the fetch that hands a
// React Native app the body as a stream. A send names the run in a response header.
export function createChatTransport(link: ChatLink) {
    const headers = () => {
        const caller = link.callerRef.current
        return hubHeaders(clientHeader, { accessToken: caller?.accessToken, workspaceId: caller?.workspaceId })
    }
    const streamingFetch = (async (input: string, init?: RequestInit) => {
        const response = await expoFetch(input, init as Parameters<typeof expoFetch>[1])
        const sessionId = init?.method === 'POST' && !link.sessionRef.current ? link.endpoints.bornSessionOf(response as unknown as Response) : null
        const runId = response.headers.get('X-Run-Id')
        if (sessionId) link.onSessionRef.current(sessionId)
        if (runId) {
            link.runRef.current = runId
            link.onRunRef?.current(runId)
        }
        return response
    }) as unknown as typeof globalThis.fetch

    return new ChatTransport(link, {
        api: `${environment.apiUrl}${link.endpoints.sendPath}`,
        headers,
        fetch: streamingFetch,
        // `queued` tells the hub the text waited behind a run: it retries the engine instead of dropping it.
        // `replaceFrom`: the message this one replaces in the engine, with everything after it (an edit, a reply asked again).
        prepareSendMessagesRequest: ({ messages, body }) => ({ body: { ...HEALTH_CARD, ...link.endpoints.sendBody(link.sessionRef.current, lastUserText(messages)), ...(body?.queued === true && { queued: true }), ...(typeof body?.replaceFrom === 'string' && { replaceFrom: body.replaceFrom }), ...(typeof body?.answering === 'string' && { answering: body.answering }) } }),
        prepareReconnectToStreamRequest: () => ({ api: `${environment.apiUrl}${hubPath(mobileApi.resumeChat, {}, { agentId: link.endpoints.agentId, runId: link.runRef.current ?? '' })}`, headers: headers() }),
    })
}
