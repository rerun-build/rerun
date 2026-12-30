import { vi } from 'vitest'

// The panels' reads go out through `POST /api/reads`. In a test there is no route to answer: each read
// calls the action it stands for directly, as `boot-parts.ts` does for the parts. The tests of the
// request itself `vi.unmock` this module.
vi.mock('@/lib/reads/read-from-hub', () => ({
    readFromHub: async (name: string, ...args: unknown[]) => {
        const { parseHubRead } = await import('@/app/api/reads/reads')
        const read = parseHubRead(JSON.parse(JSON.stringify({ name, args })))
        if (!read) throw new Error(`Unknown hub read ${name}`)
        return read.run()
    },
}))
