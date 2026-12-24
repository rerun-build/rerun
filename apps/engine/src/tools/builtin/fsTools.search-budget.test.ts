import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'
import { runTool } from '../__fixtures__/run-tool.js'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-fstools-budget-'))

const { describe, expect, it } = await import('vitest')

const searchText = vi.hoisted(() => vi.fn())
vi.mock('../../files/store.js', async importOriginal => ({ ...(await importOriginal<typeof import('../../files/store.js')>()), searchText }))

const { makeFsTools } = await import('./fsTools.js')

const root = mkdtempSync(resolve(tmpdir(), 'rerun-fstools-budget-root-'))
const tools = makeFsTools({ prefix: 'box', label: 'test root', rootDir: root })
const search = async () => (await runTool(tools.box_search, { pattern: 'x', path: '.', maxResults: 10 }, { toolCallId: 'c', messages: [] })) as string

describe('box_search out of time', () => {
    it('tells the coworker the search stopped, after what it found', async () => {
        searchText.mockResolvedValueOnce({ hits: ['a.txt:1: x'], outOfTime: true, cutLines: 0 })
        expect(await search()).toBe('a.txt:1: x\n(search stopped after 20 s: narrow the path or the pattern)')
    })

    it('does not call a search that stopped before any match "No matches."', async () => {
        searchText.mockResolvedValueOnce({ hits: [], outOfTime: true, cutLines: 0 })
        expect(await search()).toBe('(search stopped after 20 s: narrow the path or the pattern)')
    })
})

describe('box_search on long lines', () => {
    it('says how many lines were searched on their start only, after what it found', async () => {
        searchText.mockResolvedValueOnce({ hits: ['a.txt:1: x'], outOfTime: false, cutLines: 2 })
        expect(await search()).toBe('a.txt:1: x\n(2 lines over 2,000 characters were searched on their first 2,000 only)')
    })

    it('says it after "No matches." too', async () => {
        searchText.mockResolvedValueOnce({ hits: [], outOfTime: false, cutLines: 1 })
        expect(await search()).toBe('No matches.\n(1 line over 2,000 characters was searched on its first 2,000 only)')
    })
})
