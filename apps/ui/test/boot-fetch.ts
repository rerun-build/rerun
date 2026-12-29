import { vi } from 'vitest'

// `/api/bootstrap` for a test that lets the reads go through the real batching (`vi.unmock` of
// `@/lib/boot/read-boot-part`): each part answers what `answer` gives for its key, as soon as it is
// ready. Returns the parts of each GET, one list per GET.
export function answerBootParts(answer: (key: string) => unknown): string[][] {
    const asked: string[][] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async input => {
        const url = new URL(String(input), 'http://hub.test')
        if (url.pathname !== '/api/bootstrap') throw new Error(`unexpected request to ${url.pathname}`)
        const keys = url.searchParams.get('parts')?.split(',') ?? []
        asked.push(keys)
        const body = new ReadableStream<Uint8Array>({
            async start(controller) {
                await Promise.all(keys.map(async key => controller.enqueue(new TextEncoder().encode(`${JSON.stringify({ key, data: (await answer(key)) ?? null })}\n`))))
                controller.close()
            },
        })
        return new Response(body, { headers: { 'content-type': 'application/x-ndjson' } })
    })
    return asked
}
