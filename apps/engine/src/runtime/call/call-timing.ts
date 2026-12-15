import type { LanguageModelMiddleware } from 'ai'
import { logger } from '../../lib/logger.js'
import type { CallSession } from './call-session.js'

type WrapStream = NonNullable<LanguageModelMiddleware['wrapStream']>
type StreamResult = Awaited<ReturnType<Parameters<WrapStream>[0]['doStream']>>
type StreamPart = StreamResult['stream'] extends ReadableStream<infer Part> ? Part : never

export type CallTimingInput = { runId: string; agentId: string; receivedAt: number; preparedAt: number; call: CallSession | undefined }

// Where the time of a call's turn goes on the engine, logged at the turn's end, which is how a call is
// measured on a box: every offset counts from the moment the chat route received the message. The
// phone measures the rest, from the end of the caller's sentence to the first sound.
export function callTimingMiddleware(input: CallTimingInput): LanguageModelMiddleware {
    return {
        specificationVersion: 'v3',
        async wrapStream({ doStream }) {
            const modelAt = Date.now()
            const result = await doStream()
            let firstTextAt: number | null = null
            return {
                ...result,
                stream: result.stream.pipeThrough(
                    new TransformStream<StreamPart, StreamPart>({
                        transform(part, controller) {
                            const now = Date.now()
                            if (part.type === 'text-delta') firstTextAt ??= now
                            if (part.type === 'finish') {
                                const data = {
                                    prepMs: input.preparedAt - input.receivedAt,
                                    modelStartMs: modelAt - input.receivedAt,
                                    firstTextMs: firstTextAt && firstTextAt - input.receivedAt,
                                    endMs: now - input.receivedAt,
                                    warm: input.call?.timing?.warm ?? false,
                                    turn: input.call?.timing?.turnIndex ?? null,
                                }
                                logger.info({ agent: input.agentId, run: input.runId, ...data }, 'call turn timing')
                            }
                            controller.enqueue(part)
                        },
                    }),
                ),
            }
        },
    }
}
