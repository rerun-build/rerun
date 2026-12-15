import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { UseCase } from './use-cases'

const embed = vi.hoisted(() => ({
    query: [1, 0] as number[] | null,
    vectors: new Map<string, number[]>(),
    batches: [] as string[][],
}))

vi.mock('@/lib/services/embed', () => ({
    embedText: async () => embed.query,
    embedTexts: async (texts: string[]) => {
        embed.batches.push(texts)
        return embed.query && texts.map(text => embed.vectors.get(text.split('\n')[0])!)
    },
}))

const library = vi.hoisted(() => ({ reads: 0 }))
vi.mock('./library-scope', () => ({
    libraryRowsInScope: async () => {
        library.reads += 1
        return []
    },
}))

const { libraryUseCases, rankUseCases } = await import('./use-case-search')

// A use case whose embedding sits at `angle` degrees from the query: its similarity is cos(angle).
function useCase(name: string, angle: number): UseCase {
    const radians = (angle * Math.PI) / 180
    embed.vectors.set(name, [Math.cos(radians), Math.sin(radians)])
    return { id: name, name, summary: '', agent: { name: 'Agent', role: '' }, connectors: [] } as unknown as UseCase
}

beforeEach(() => {
    embed.query = [1, 0]
    embed.batches = []
})

describe('rankUseCases', () => {
    it('lists the closest first and drops what is unrelated or far behind the best', async () => {
        const useCases = [useCase('far', 80), useCase('close', 10), useCase('closest', 0), useCase('behind', 50)]
        // cos 80° = 0.17 is under the floor, cos 50° = 0.64 under 70% of the best (1).
        expect(await rankUseCases(useCases, 'find leads')).toEqual([
            { id: 'closest', score: expect.closeTo(1) },
            { id: 'close', score: expect.closeTo(Math.cos(Math.PI / 18)) },
        ])
    })

    it('finds nothing for a query that means nothing', async () => {
        expect(await rankUseCases([useCase('a', 75), useCase('b', 85)], 'xyzzy')).toEqual([])
    })

    it('embeds a use case once, whatever the number of searches', async () => {
        const useCases = [useCase('once-a', 0), useCase('once-b', 20)]
        await rankUseCases(useCases, 'first')
        await rankUseCases(useCases, 'second')
        expect(embed.batches).toEqual([[expect.stringMatching(/^once-a/), expect.stringMatching(/^once-b/)]])
    })

    it('gives up without an embedding key, so the library keeps its word-for-word search', async () => {
        embed.query = null
        expect(await rankUseCases([useCase('keyless', 0)], 'find leads')).toBeNull()
    })

    it('asks nothing for an empty query', async () => {
        expect(await rankUseCases([useCase('idle', 0)], '  ')).toEqual([])
        expect(embed.batches).toEqual([])
    })
})

describe('rankUseCases at the cap of kept vectors', () => {
    it('keeps the vectors this search already had when the cap clears the rest', async () => {
        const known = useCase('cap-known', 0)
        await rankUseCases([known], 'first')
        await rankUseCases(Array.from({ length: 5_000 }, (_, index) => useCase(`cap-filler-${index}`, 89)), 'fill')
        expect(await rankUseCases([known, useCase('cap-new', 10)], 'after the cap')).toEqual([
            { id: 'cap-known', score: expect.closeTo(1) },
            { id: 'cap-new', score: expect.closeTo(Math.cos(Math.PI / 18)) },
        ])
    })
})

describe('libraryUseCases', () => {
    it('reads the library of a scope once a minute, whatever the number of searches', async () => {
        const scope = { workspaceId: 7, organizationId: null, organizationStaff: false, rerunTemplates: true }
        library.reads = 0
        await libraryUseCases({} as never, scope, ['published'])
        await libraryUseCases({} as never, scope, ['published'])
        expect(library.reads).toBe(1)
        await libraryUseCases({} as never, { ...scope, workspaceId: 8 }, ['published'])
        expect(library.reads).toBe(2)
    })
})
