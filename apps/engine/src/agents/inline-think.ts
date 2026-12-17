import { extractReasoningMiddleware, type LanguageModelMiddleware } from 'ai'

type WrapStream = NonNullable<LanguageModelMiddleware['wrapStream']>
type StreamResult = Awaited<ReturnType<Parameters<WrapStream>[0]['doStream']>>
type StreamPart = StreamResult['stream'] extends ReadableStream<infer Part> ? Part : never
type TextStart = Extract<StreamPart, { type: 'text-start' }>
type WrapGenerate = NonNullable<LanguageModelMiddleware['wrapGenerate']>
type GeneratePart = Awaited<ReturnType<Parameters<WrapGenerate>[0]['doGenerate']>>['content'][number]

// The SDK cuts the tags out but keeps what follows them: a step that thinks and then calls a tool
// would keep a text of blank lines, which the chat draws as a message between its steps.
const blankAfterThoughtMiddleware: LanguageModelMiddleware = {
    specificationVersion: 'v3',
    wrapGenerate: async ({ doGenerate }) => {
        const result = await doGenerate()
        const content = result.content.flatMap((part, i): GeneratePart[] => {
            if (part.type !== 'text') return [part]
            const text = result.content[i - 1]?.type === 'reasoning' ? part.text.trimStart() : part.text
            return text ? [{ ...part, text }] : []
        })
        return { ...result, content }
    },
    wrapStream: async ({ doStream }) => {
        const result = await doStream()
        const heldStarts = new Map<string, TextStart>()
        let afterThought = false
        return {
            ...result,
            stream: result.stream.pipeThrough(
                new TransformStream<StreamPart, StreamPart>({
                    transform(part, controller) {
                        if (part.type === 'reasoning-end') afterThought = true
                        if (part.type === 'text-start') {
                            heldStarts.set(part.id, part)
                            return
                        }
                        if (part.type === 'text-end' && heldStarts.delete(part.id)) return
                        if (part.type === 'text-delta') {
                            const delta = afterThought ? part.delta.trimStart() : part.delta
                            if (!delta) return
                            afterThought = false
                            const start = heldStarts.get(part.id)
                            if (start) {
                                controller.enqueue(start)
                                heldStarts.delete(part.id)
                            }
                            controller.enqueue({ ...part, delta })
                            return
                        }
                        controller.enqueue(part)
                    },
                }),
            ),
        }
    },
}

/**
 * MiniMax writes its thought into the answer itself, between <think> tags, unless the request asks
 * for `reasoning_split` (RER-1320). The thought is not sent back on the next step, as DeepSeek's is
 * not on this path: MiniMax would want it back inside `content`, and `reasoning_content` in a
 * request can make other servers of the same path refuse it.
 */
export const inlineThinkMiddleware: LanguageModelMiddleware[] = [blankAfterThoughtMiddleware, extractReasoningMiddleware({ tagName: 'think' })]
