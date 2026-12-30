import { vi } from 'vitest'

// The hub never answers this read: its request hangs until the client gives up on it.
export const BLOCKED = Symbol('blocked')

type Line = { data: unknown } | { error: string }

// `/api/bootstrap` and `/api/reads` for a test that renders a screen on the real request (`vi.unmock` of
// `read-boot-part` and `read-from-hub`). `answer` is given the name of each read and its arguments: what
// it returns is the data, what it throws is a failed read, `BLOCKED` a request left without an answer.
export function answerHub(answer: (read: string, ...args: unknown[]) => unknown) {
    const lineOf = async (read: string, args: unknown[]): Promise<Line | typeof BLOCKED> => {
        try {
            const data = await answer(read, ...args)
            return data === BLOCKED ? BLOCKED : { data: data ?? null }
        } catch {
            return { error: 'generic' }
        }
    }
    const untilAborted = (signal: AbortSignal | null | undefined) => new Promise<never>((_, reject) => signal?.addEventListener('abort', () => reject(signal.reason)))

    return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
        const url = new URL(String(input), 'http://hub.test')
        if (url.pathname === '/api/reads') {
            const { name, args } = JSON.parse(String(init?.body)) as { name: string; args: unknown[] }
            const line = await lineOf(name, args)
            return line === BLOCKED ? untilAborted(init?.signal) : Response.json(line)
        }
        if (url.pathname !== '/api/bootstrap') throw new Error(`unexpected request to ${url.pathname}`)
        const keys = url.searchParams.get('parts')?.split(',') ?? []
        const body = new ReadableStream<Uint8Array>({
            async start(controller) {
                init?.signal?.addEventListener('abort', () => controller.error(init.signal?.reason))
                const lines = await Promise.all(
                    keys.map(async key => {
                        const [part, id] = key.split(':')
                        const line = await lineOf(part, id === undefined ? [] : [id])
                        if (line !== BLOCKED) controller.enqueue(new TextEncoder().encode(`${JSON.stringify({ key, ...line })}\n`))
                        return line
                    })
                )
                if (!lines.includes(BLOCKED)) controller.close()
            },
        })
        return new Response(body, { headers: { 'content-type': 'application/x-ndjson' } })
    })
}
