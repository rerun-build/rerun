import { describe, expect, it } from 'vitest'

import { IDS_PER_READ, idChunks, readFolderPage, readUntilFull, threadsOfFolder } from './filed-threads'

type Thread = { id: string; at: string }

const thread = (id: string, at: string): Thread => ({ id, at })

describe('readUntilFull', () => {
    // Newest first, three to a page; a page cut at `before` reads the threads at or before it.
    const threads = [thread('a', '09'), thread('b', '08'), thread('c', '07'), thread('d', '06'), thread('e', '05'), thread('f', '04'), thread('g', '03')]
    const read = async (before?: string) => {
        const from = threads.filter(item => !before || item.at <= before).slice(0, 3)
        return { items: from, before: from.length === 3 ? from[2].at : null }
    }

    it('reads older pages until the filed threads it leaves out are made up for', async () => {
        const filed = new Set(['a', 'b', 'c', 'd'])
        const page = await readUntilFull(
            read,
            item => !filed.has(item.id),
            item => item.id,
            3
        )
        expect(page.items.map(item => item.id)).toEqual(['e', 'f', 'g'])
    })

    it('keeps the thread on the edge of two pages once', async () => {
        const page = await readUntilFull(
            read,
            item => item.id !== 'a',
            item => item.id,
            4
        )
        expect(page.items.map(item => item.id)).toEqual(['b', 'c', 'd', 'e'])
    })
})

describe('readFolderPage', () => {
    it('merges the chunks of a folder newest first, and cuts the page with a cursor', async () => {
        const ids = Array.from({ length: IDS_PER_READ + 2 }, (_, index) => `s${index}`)
        expect(idChunks(ids).map(chunk => chunk.length)).toEqual([IDS_PER_READ, 2])
        const page = await readFolderPage(
            ids,
            async chunk => ({ items: chunk.slice(0, 2).map((id, index) => thread(id, `${chunk.length === 2 ? '20' : '10'}-${index}`)), before: null }),
            item => item.at,
            3
        )
        expect(page.items.map(item => item.id)).toEqual([`s${IDS_PER_READ + 1}`, `s${IDS_PER_READ}`, 's1'])
        expect(page.before).toBe('10-1')
    })
})

it('lists the sessions filed in one folder', () => {
    expect(
        threadsOfFolder(
            new Map([
                ['s1', 'f1'],
                ['s2', 'f2'],
                ['s3', 'f1'],
            ]),
            'f1'
        )
    ).toEqual(['s1', 's3'])
})
