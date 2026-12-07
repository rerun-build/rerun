import { engineMessageIdOf } from '@rerun/contracts'
import { DefaultChatTransport, generateId, type HttpChatTransportInitOptions, type UIMessage, type UIMessageChunk } from 'ai'

type ReconnectOptions<M extends UIMessage> = Parameters<DefaultChatTransport<M>['reconnectToStream']>[0]

// The conversation without the reply this tab was streaming when its stream dropped: the assistant
// messages the SDK named after the last message of the user. A reply read back from the engine
// belongs to a finished turn and stays.
export function withoutStreamedReply<M extends UIMessage>(messages: M[]): M[] {
    let end = messages.length
    while (end > 0 && messages[end - 1].role === 'assistant' && !engineMessageIdOf(messages[end - 1].id)) end -= 1
    return end === messages.length ? messages : messages.slice(0, end)
}

function namingFirstStart(messageId: string): TransformStream<UIMessageChunk, UIMessageChunk> {
    let named = false
    return new TransformStream({
        transform(chunk, controller) {
            if (!named && chunk.type === 'start') {
                named = true
                controller.enqueue({ ...chunk, messageId })
                return
            }
            controller.enqueue(chunk)
        },
    })
}

/**
 * The engine replays a run from its start to a stream picked up again, and the AI SDK never learns it:
 * `useChat` wraps the transport in an object without `resumeStreamIsReplay`. So the replay is written
 * after what the dropped stream had drawn, in the same reply on Chrome ("network error") or in a second
 * one after "Load failed" (Safari) and any other error (RER-813).
 *
 * Once a replay arrives, the reply it redraws leaves the screen and the replay opens a message of its
 * own, under a new id: the SDK then starts it empty, whatever the drop was. A resume that brings nothing
 * back takes nothing away.
 */
export class ReplayChatTransport<M extends UIMessage> extends DefaultChatTransport<M> {
    // A ref: the chat that holds the reply is made with this transport, so it is only known afterwards.
    private readonly dropStreamedReply: { readonly current: () => void }

    constructor(dropStreamedReply: { readonly current: () => void }, options: HttpChatTransportInitOptions<M>) {
        super(options)
        this.dropStreamedReply = dropStreamedReply
    }

    override async reconnectToStream(options: ReconnectOptions<M>): Promise<ReadableStream<UIMessageChunk> | null> {
        const stream = await super.reconnectToStream(options)
        if (!stream) return null
        this.dropStreamedReply.current()
        return stream.pipeThrough(namingFirstStart(generateId()))
    }
}
