import type { heldCallMiddleware } from '../held-wire.js'

// What the loop receives of the parts a model streamed through a wire, and what the model is sent of a
// conversation.
export function wireOf(wire: ReturnType<typeof heldCallMiddleware>) {
    async function received(parts: unknown[]): Promise<unknown[]> {
        const doStream = async () => ({
            stream: new ReadableStream({
                start(controller) {
                    for (const part of parts) controller.enqueue(part)
                    controller.close()
                },
            }),
        })
        const { stream } = await (wire.wrapStream as unknown as (options: { doStream: typeof doStream }) => Promise<{ stream: ReadableStream<unknown> }>)({ doStream })
        const out: unknown[] = []
        for await (const part of stream as unknown as AsyncIterable<unknown>) out.push(part)
        return out
    }

    async function sent(prompt: unknown[]): Promise<unknown[]> {
        const transform = wire.transformParams as unknown as (options: { params: { prompt: unknown[] } }) => Promise<{ prompt: unknown[] }>
        return (await transform({ params: { prompt } })).prompt
    }

    return { received, sent }
}
