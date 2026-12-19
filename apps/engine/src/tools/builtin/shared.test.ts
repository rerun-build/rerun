import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import type { RunContext } from '../../runtime/context.js'
import { runTool } from '../__fixtures__/run-tool.js'

const dataDir = mkdtempSync(resolve(tmpdir(), 'rerun-shared-'))
process.env.RERUN_DATA_DIR = dataDir

const { describe, expect, it } = await import('vitest')
const { sharedTools } = await import('./shared.js')

const toolsA = sharedTools({ agent: { id: 'agent-a' } } as any)
const toolsB = sharedTools({ agent: { id: 'agent-b' } } as any)

async function run(tools: any, name: string, args: Record<string, unknown>): Promise<string> {
    return (await runTool(tools[name], args, {})) as string
}

describe('shared tools', () => {
    it('shares files between agents', async () => {
        await run(toolsA, 'shared_write', { path: 'handoff/data.txt', content: 'from a' })
        const read = await run(toolsB, 'shared_read', { path: 'handoff/data.txt' })
        expect(read).toBe('from a')
    })

    it('lists shared entries', async () => {
        const list = await run(toolsB, 'shared_list', { path: '.' })
        expect(list).toContain('handoff/')
    })

    it('edits a shared file', async () => {
        const res = await run(toolsB, 'shared_edit', { path: 'handoff/data.txt', oldString: 'from a', newString: 'edited by b' })
        expect(res).toContain('Edited')
        expect(await run(toolsA, 'shared_read', { path: 'handoff/data.txt' })).toBe('edited by b')
    })

    it('files what it writes under the coworker, or under the routine that runs it', async () => {
        const { listFileMeta } = await import('../../brain/files.js')
        const ada = (routine?: string) => ({ agent: { id: 'agent-ada', config: { name: 'ada' } }, routine }) as unknown as RunContext
        await run(sharedTools(ada()), 'shared_write', { path: 'ada/notes.md', content: 'x' })
        await run(sharedTools(ada('Weekly export')), 'shared_write', { path: 'exports/weekly.csv', content: 'x' })
        const authors = Object.fromEntries((await listFileMeta()).map(file => [file.path, file.createdBy]))
        expect(authors).toMatchObject({ 'ada/notes.md': 'agent:ada', 'exports/weekly.csv': 'routine:ada:Weekly export' })
    })

    it('blocks paths that escape the shared root', async () => {
        await expect(run(toolsA, 'shared_write', { path: '../escape.txt', content: 'x' })).rejects.toThrow('Path escapes the root')
    })
})
