import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-brain-files-'))
process.env.RERUN_API_KEY = ''

const { describe, expect, it, beforeEach } = await import('vitest')
const { mkdir, rm, stat, utimes, writeFile } = await import('node:fs/promises')
const { sleep } = await import('@rerun/contracts')
const { sharedDir } = await import('../config/paths.js')
const { getBrainDb } = await import('../db/brainDb.js')
const files = await import('./files.js')
const { agentSpaceId, setAgentBoxes } = await import('./boxes.js')

async function touch(path: string) {
    const full = resolve(sharedDir(), path)
    await mkdir(resolve(full, '..'), { recursive: true })
    await writeFile(full, 'x')
}

beforeEach(async () => {
    const client = await getBrainDb()
    await client.execute('DELETE FROM brain_files')
})

describe('filing the shared folder', () => {
    it('files an import: tags and Box on every path, the person as author, the folder as one', async () => {
        await touch('brand-kit/logo.svg')
        await touch('brand-kit/fonts/Inter.ttf')
        await files.setFileMeta({ paths: ['brand-kit', './brand-kit/logo.svg', 'brand-kit/fonts/Inter.ttf'], tags: ['#Brand'], spaceId: 'box-marketing', author: 'user:theo' })
        expect(await files.listFileMeta()).toEqual([
            expect.objectContaining({ path: 'brand-kit', tags: ['brand'], spaceId: 'box-marketing', createdBy: 'user:theo' }),
            expect.objectContaining({ path: 'brand-kit/fonts/Inter.ttf' }),
            expect.objectContaining({ path: 'brand-kit/logo.svg' }),
        ])
    })

    it('changes only what is sent, and keeps the first author', async () => {
        await touch('pipeline.csv')
        await files.setFileMeta({ paths: ['pipeline.csv'], tags: ['pipeline'], spaceId: 'box-sales', author: 'user:theo' })
        await files.setFileMeta({ paths: ['pipeline.csv'], spaceId: null, author: 'user:clement' })
        expect(await files.listFileMeta()).toEqual([expect.objectContaining({ path: 'pipeline.csv', tags: ['pipeline'], spaceId: null, createdBy: 'user:theo' })])
    })

    it('keeps a coworker as the author of a file it wrote, without overwriting a filed one', async () => {
        await touch('notes.md')
        await files.recordFileCreated('notes.md', 'agent:scout', 'box-sales')
        await files.recordFileCreated('notes.md', 'agent:other', null)
        expect(await files.listFileMeta()).toEqual([expect.objectContaining({ path: 'notes.md', createdBy: 'agent:scout', spaceId: 'box-sales' })])
    })

    it('follows a folder that moves and forgets one that is deleted, without touching a neighbour with the same prefix', async () => {
        await touch('acme/contract.pdf')
        await touch('acme-old/contract.pdf')
        await files.setFileMeta({ paths: ['acme', 'acme/contract.pdf', 'acme-old/contract.pdf'], tags: ['acme'] })
        await files.moveFileMeta('acme', 'clients/acme')
        await touch('clients/acme/contract.pdf')
        expect((await files.listFileMeta()).map(file => file.path)).toEqual(['acme-old/contract.pdf', 'clients/acme', 'clients/acme/contract.pdf'])
        await files.removeFileMeta('clients/acme')
        expect((await files.listFileMeta()).map(file => file.path)).toEqual(['acme-old/contract.pdf'])
    })

    it('says whether a filed path is a folder, even with nothing filed inside it', async () => {
        await touch('contracts/2024/acme.pdf')
        await touch('pricing.pdf')
        await files.setFileMeta({ paths: ['contracts', 'pricing.pdf'], spaceId: 'box-sales' })
        expect((await files.listFileMeta()).map(({ path, kind }) => ({ path, kind }))).toEqual([
            { path: 'contracts', kind: 'dir' },
            { path: 'pricing.pdf', kind: 'file' },
        ])
    })

    it('never files a path outside the shared folder, nor the folder itself', async () => {
        await files.setFileMeta({ paths: ['../../etc/hostname', '.', 'a/../../b'], tags: ['x'] })
        await files.recordFileCreated('../outside.md', 'agent:scout', null)
        const client = await getBrainDb()
        expect((await client.execute('SELECT count(*) AS n FROM brain_files')).rows[0].n).toBe(0)
    })

    it('hides a path whose file is not there yet, and forgets it only after a day', async () => {
        await files.setFileMeta({ paths: ['incoming.pdf'], tags: ['x'] })
        expect(await files.listFileMeta()).toEqual([])
        const client = await getBrainDb()
        expect((await client.execute("SELECT count(*) AS n FROM brain_files WHERE path = 'incoming.pdf'")).rows[0].n).toBe(1)
        await client.execute("UPDATE brain_files SET created_at = '2020-01-01T00:00:00.000Z' WHERE path = 'incoming.pdf'")
        await files.listFileMeta()
        expect((await client.execute("SELECT count(*) AS n FROM brain_files WHERE path = 'incoming.pdf'")).rows[0].n).toBe(0)
    })
})

const birthTimeKept = await (async () => {
    const probe = resolve(process.env.RERUN_DATA_DIR!, 'birth-probe')
    await writeFile(probe, 'x')
    return (await stat(probe)).birthtimeMs > 0
})()

describe('filing what a run wrote by path', () => {
    const dayAgo = new Date(Date.now() - 24 * 60 * 60_000)

    beforeEach(async () => {
        await rm(sharedDir(), { recursive: true, force: true })
    })

    async function touchBefore(path: string) {
        await touch(path)
        await utimes(resolve(sharedDir(), path), dayAgo, dayAgo)
    }

    // A file made before the run: past the coarse clock the disk stamps it with, then the run starts.
    async function startAfterSetup(): Promise<number> {
        await sleep(50)
        return Date.now() - 10
    }

    it('files the files changed since the run started under its author and Box, and leaves the older ones', async () => {
        await touchBefore('old/report.csv')
        const startedAt = await startAfterSetup()
        await touch('exports/weekly.csv')
        await setAgentBoxes({ a1: 'box-sales' })
        await files.fileRunWrites({ agentId: 'a1', author: 'agent:ada', sinceMs: startedAt })
        expect(await files.listFileMeta()).toEqual([expect.objectContaining({ path: 'exports/weekly.csv', createdBy: 'agent:ada', spaceId: 'box-sales' })])
    })

    it('keeps the author of a file already filed, and skips hidden folders and installed packages', async () => {
        const startedAt = Date.now() - 1000
        await touch('notes.md')
        await files.recordFileCreated('notes.md', 'agent:scout', 'box-sales')
        await touch('.cache/tmp.bin')
        await touch('tool/node_modules/lib/index.js')
        await touch('tool/run.sh')
        await files.fileRunWrites({ agentId: 'a1', author: 'agent:ada', sinceMs: startedAt })
        expect((await files.listFileMeta()).map(({ path, createdBy }) => ({ path, createdBy }))).toEqual([
            { path: 'notes.md', createdBy: 'agent:scout' },
            { path: 'tool/run.sh', createdBy: 'agent:ada' },
        ])
    })

    it('leaves a file the hub sent to the person who sent it, even when a run ends meanwhile', async () => {
        const startedAt = Date.now() - 1000
        await touch('upload.pdf')
        await files.recordFileSent('upload.pdf')
        await files.fileRunWrites({ agentId: 'a1', author: 'agent:ada', sinceMs: startedAt })
        expect(await files.listFileMeta()).toEqual([expect.objectContaining({ path: 'upload.pdf', createdBy: null })])
        await files.setFileMeta({ paths: ['upload.pdf'], author: 'user:theo' })
        expect(await files.listFileMeta()).toEqual([expect.objectContaining({ path: 'upload.pdf', createdBy: 'user:theo' })])
    })

    it.skipIf(!birthTimeKept)('files a file copied with its old date kept, by when it landed', async () => {
        const startedAt = Date.now() - 1000
        await touchBefore('downloads/data.zip')
        await files.fileRunWrites({ agentId: 'a1', author: 'agent:ada', sinceMs: startedAt })
        expect(await files.listFileMeta()).toEqual([expect.objectContaining({ path: 'downloads/data.zip', createdBy: 'agent:ada' })])
    })

    it('files what lands in a filed folder the way the folder is filed, the author of a sent file included', async () => {
        await touch('brand/guide.pdf')
        await files.setFileMeta({ paths: ['brand'], tags: ['acme'], spaceId: 'box-marketing', author: 'user:theo' })
        await setAgentBoxes({ a1: 'box-sales' })
        const startedAt = await startAfterSetup()
        await touch('brand/logos/logo.svg')
        await files.recordFileSent('brand/logos/logo.svg')
        await touch('brand/new.csv')
        await files.fileRunWrites({ agentId: 'a1', author: 'agent:ada', sinceMs: startedAt })
        const filed = (await files.listFileMeta()).map(({ path, createdBy, spaceId, tags }) => ({ path, createdBy, spaceId, tags }))
        expect(filed).toEqual([
            { path: 'brand', createdBy: 'user:theo', spaceId: 'box-marketing', tags: ['acme'] },
            { path: 'brand/logos/logo.svg', createdBy: 'user:theo', spaceId: 'box-marketing', tags: ['acme'] },
            { path: 'brand/new.csv', createdBy: 'agent:ada', spaceId: 'box-marketing', tags: ['acme'] },
        ])
    })

    it('files what a routine wrote under the routine', () => {
        expect(files.fileAuthorOf('ada')).toBe('agent:ada')
        expect(files.fileAuthorOf('ada', 'Weekly export')).toBe('routine:ada:Weekly export')
    })

    it('follows a coworker that is renamed, its routines included', async () => {
        await touch('a.csv')
        await touch('b.csv')
        await touch('c.csv')
        await files.recordFileCreated('a.csv', 'agent:ada', null)
        await files.recordFileCreated('b.csv', 'routine:ada:Weekly export', null)
        await files.recordFileCreated('c.csv', 'routine:adam:Daily', null)
        await files.reattributeFiles('agent:ada', 'agent:grace')
        expect((await files.listFileMeta()).map(file => file.createdBy)).toEqual(['agent:grace', 'routine:grace:Weekly export', 'routine:adam:Daily'])
    })
})

describe('the Boxes of the coworkers', () => {
    it('replaces the whole map each time the hub sends it', async () => {
        await setAgentBoxes({ a1: 'box-sales', a2: 'box-support' })
        await setAgentBoxes({ a1: 'box-marketing' })
        expect(await agentSpaceId('a1')).toBe('box-marketing')
        expect(await agentSpaceId('a2')).toBeNull()
    })
})
