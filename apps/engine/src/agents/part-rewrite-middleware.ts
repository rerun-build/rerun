import type { LanguageModelMiddleware } from 'ai'

export type PartRewrite = <Part extends { type: string }>(part: Part) => Promise<Part>

// Runs every part of a turn, streamed or generated, through one rewrite made afresh for that turn, so
// a rewrite may remember what it saw earlier in the same turn.
export function partRewriteMiddleware(rewriteForTurn: () => PartRewrite): LanguageModelMiddleware {
    return {
        specificationVersion: 'v3',
        async wrapStream({ doStream }) {
            const result = await doStream()
            type Part = typeof result.stream extends ReadableStream<infer P> ? P : never
            const rewrite = rewriteForTurn()
            return {
                ...result,
                stream: result.stream.pipeThrough(
                    new TransformStream<Part, Part>({
                        async transform(part, controller) {
                            controller.enqueue(await rewrite(part))
                        },
                    })
                ),
            }
        },
        async wrapGenerate({ doGenerate }) {
            const result = await doGenerate()
            const rewrite = rewriteForTurn()
            const content = []
            for (const part of result.content) content.push(await rewrite(part))
            return { ...result, content }
        },
    }
}
