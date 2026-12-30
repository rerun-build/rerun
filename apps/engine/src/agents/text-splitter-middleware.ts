import type { LanguageModelMiddleware } from 'ai'

/** Cuts the text of one model call as it streams: what may go out now, block by block, then what was held back at its end. */
export type TextSplitter = { delta(id: string, delta: string): string[]; end(id: string): string[] }

type StreamPart = { type: string; id?: string; delta?: string; text?: string }

// Runs the text of a model call, streamed or generated, through a splitter made afresh for that call.
// `dropEmptied`: a generated text the splitter left nothing of goes away instead of staying empty.
export function textSplitterMiddleware(splitterForCall: () => TextSplitter, { dropEmptied }: { dropEmptied: boolean }): LanguageModelMiddleware {
    return {
        specificationVersion: 'v3',
        async wrapStream({ doStream }) {
            const result = await doStream()
            const split = splitterForCall()
            return {
                ...result,
                stream: result.stream.pipeThrough(
                    new TransformStream<StreamPart, StreamPart>({
                        transform(part, controller) {
                            if (part.type === 'text-delta' && typeof part.id === 'string' && typeof part.delta === 'string') {
                                for (const delta of split.delta(part.id, part.delta)) controller.enqueue({ ...part, delta })
                                return
                            }
                            if (part.type === 'text-end' && typeof part.id === 'string') {
                                for (const delta of split.end(part.id)) controller.enqueue({ type: 'text-delta', id: part.id, delta })
                            }
                            controller.enqueue(part)
                        },
                    }) as TransformStream,
                ),
            }
        },
        async wrapGenerate({ doGenerate }) {
            const result = await doGenerate()
            const split = splitterForCall()
            const content = result.content.flatMap((part, index): (typeof result.content)[number][] => {
                if (part.type !== 'text') return [part]
                const id = String(index)
                const text = [...split.delta(id, part.text), ...split.end(id)].join('')
                if (text === part.text) return [part]
                return text || !dropEmptied ? [{ ...part, text }] : []
            })
            return { ...result, content }
        },
    }
}
