import { vi } from 'vitest'

// The board's reads go out through `/api/bootstrap`, one batch of parts per GET. In a test there is
// no route to answer: each part calls the action it stands for directly, so a test keeps mocking the
// action it is about. The tests of the batching itself `vi.unmock` this module.
vi.mock('@/lib/boot/read-boot-part', async () => {
    const { parseBootPart, readPart } = await import('@/app/api/bootstrap/parts')
    const read = (key: string) => {
        const part = parseBootPart(key)
        if (!part) throw new Error(`Unknown boot part ${key}`)
        return readPart(part)
    }
    return {
        readBootPart: (part: string) => read(part),
        readBootPartFor: (part: string, id: string) => read(`${part}:${id}`),
    }
})
