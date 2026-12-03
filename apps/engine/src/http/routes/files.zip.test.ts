import { mkdtempSync, type ReadStream } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'

// Every file stream the zipper opens, to see that a cancelled download closes the one it was reading.
const opened = vi.hoisted(() => [] as ReadStream[])
vi.mock('node:fs', async importOriginal => {
    const actual = await importOriginal<typeof import('node:fs')>()
    return {
        ...actual,
        createReadStream: (...args: Parameters<typeof actual.createReadStream>) => {
            const stream = actual.createReadStream(...args)
            opened.push(stream)
            return stream
        },
    }
})

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-files-zip-'))
process.env.RERUN_API_KEY = ''

const { describe, expect, it, beforeAll } = await import('vitest')
const { chmod, mkdir, rm, symlink, utimes, writeFile } = await import('node:fs/promises')
const { unzipSync } = await import('fflate')
const { createServer } = await import('../server.js')
const { listFolderForZip, zipStream } = await import('../../files/zip.js')
const { agentConfigSchema } = await import('../../agents/types.js')
const { writeAgentConfig } = await import('../../agents/config-write.js')
const { agentDir, sharedDir, workspaceDir } = await import('../../config/paths.js')

const id = 'zipagent'
const app = createServer()
const BIG_BYTES = 30 * 1024 * 1024
const big = Buffer.alloc(BIG_BYTES)
for (let index = 0; index < BIG_BYTES; index += 1) big[index] = (index * 31) % 251
const outside = mkdtempSync(resolve(tmpdir(), 'rerun-files-zip-outside-'))

function folder(...parts: string[]): string {
    return resolve(workspaceDir(id), 'export', ...parts)
}

async function unzipped(res: Response): Promise<Record<string, Uint8Array>> {
    return unzipSync(new Uint8Array(await res.arrayBuffer()))
}

beforeAll(async () => {
    await mkdir(agentDir(id), { recursive: true })
    await writeAgentConfig(id, agentConfigSchema.parse({ name: 'zip agent' }))
    await mkdir(folder('notes'), { recursive: true })
    await mkdir(folder('node_modules', 'left'), { recursive: true })
    await writeFile(folder('clip.mp4'), big)
    await writeFile(folder('notes', 'a.md'), '# Notes\n')
    await writeFile(folder('notes', 'old.txt'), 'from 1970')
    await utimes(folder('notes', 'old.txt'), 0, 0)
    await writeFile(folder('node_modules', 'left', 'index.js'), 'module.exports = 1')
    await writeFile(resolve(outside, 'secret.txt'), 'not yours')
    await symlink(outside, folder('linked'))
    await writeFile(resolve(workspaceDir(id), 'single.txt'), 'one file')
    await mkdir(resolve(workspaceDir(id), 'vanishing'), { recursive: true })
    await writeFile(resolve(workspaceDir(id), 'vanishing', 'kept.md'), 'kept')
    await writeFile(resolve(workspaceDir(id), 'vanishing', 'gone.tmp'), 'gone')
    await mkdir(resolve(workspaceDir(id), 'scripts'), { recursive: true })
    await writeFile(resolve(workspaceDir(id), 'scripts', 'run.sh'), '#!/bin/sh\necho hi\n')
    await chmod(resolve(workspaceDir(id), 'scripts', 'run.sh'), 0o755)
    await mkdir(resolve(sharedDir(), 'handoff'), { recursive: true })
    await writeFile(resolve(sharedDir(), 'handoff', 'brief.md'), 'shared brief')
})

describe('downloading a folder as a ZIP', () => {
    it('streams a folder larger than 25 MB as one archive, attached under the folder name', async () => {
        const res = await app.request(`/agents/${id}/files/zip?path=export`)
        expect(res.status).toBe(200)
        expect(res.headers.get('content-type')).toBe('application/zip')
        expect(res.headers.get('content-disposition')).toBe("attachment; filename*=UTF-8''export.zip")

        const files = await unzipped(res)
        expect(Object.keys(files).sort()).toEqual(['clip.mp4', 'notes/a.md', 'notes/old.txt'])
        // Compared as bytes: a deep `toEqual` walks the 30 million indexes as object keys and runs out of memory.
        expect(Buffer.from(files['clip.mp4']).equals(big)).toBe(true)
        expect(new TextDecoder().decode(files['notes/a.md'])).toBe('# Notes\n')
        expect(new TextDecoder().decode(files['notes/old.txt'])).toBe('from 1970')
    })

    it('zips a folder of the shared space', async () => {
        const res = await app.request('/shared/files/zip?path=handoff')
        expect(res.status).toBe(200)
        expect(new TextDecoder().decode((await unzipped(res))['brief.md'])).toBe('shared brief')
    })

    it('refuses a path that leaves the folder, a file and a folder that is not there', async () => {
        expect((await app.request(`/agents/${id}/files/zip?path=../..`)).status).toBe(400)
        expect((await app.request(`/agents/${id}/files/zip?path=export/linked`)).status).toBe(400)
        expect((await app.request(`/agents/${id}/files/zip?path=single.txt`)).status).toBe(400)
        expect((await app.request(`/agents/${id}/files/zip?path=nowhere`)).status).toBe(404)
        expect((await app.request(`/agents/${id}/files/zip`)).status).toBe(400)
    })

    it('refuses a folder past the limits of one ZIP before sending a byte', async () => {
        const root = workspaceDir(id)
        await expect(listFolderForZip(root, 'export', { maxEntries: 2, maxBytes: Infinity })).rejects.toMatchObject({ status: 413 })
        await expect(listFolderForZip(root, 'export', { maxEntries: 100, maxBytes: BIG_BYTES - 1 })).rejects.toMatchObject({ status: 413, message: expect.stringContaining('subfolders') })
    })

    it('stops reading the disk when the download is cancelled', async () => {
        opened.length = 0
        const reader = zipStream(await listFolderForZip(workspaceDir(id), 'export')).getReader()
        expect((await reader.read()).done).toBe(false)
        const reading = opened.at(-1)
        expect(reading?.destroyed).toBe(false)
        await reader.cancel()
        await vi.waitFor(() => expect(reading?.destroyed).toBe(true))
    })

    it('leaves out a file removed after the folder was listed, and keeps the archive whole', async () => {
        const entries = await listFolderForZip(workspaceDir(id), 'vanishing')
        expect(entries.map(entry => entry.name).sort()).toEqual(['gone.tmp', 'kept.md'])
        await rm(resolve(workspaceDir(id), 'vanishing', 'gone.tmp'))

        const files = unzipSync(new Uint8Array(await new Response(zipStream(entries)).arrayBuffer()))
        expect(Object.keys(files)).toEqual(['kept.md'])
        expect(new TextDecoder().decode(files['kept.md'])).toBe('kept')
    })

    it('writes the Unix mode of each file, so a script stays executable once unzipped', async () => {
        const bytes = new Uint8Array(await (await app.request(`/agents/${id}/files/zip?path=scripts`)).arrayBuffer())
        // fflate's unzip does not read attributes back: the central directory record says it.
        const view = new DataView(bytes.buffer)
        const central = bytes.findIndex((_, index) => index + 4 <= bytes.length && view.getUint32(index, true) === 0x02014b50)
        expect(central).toBeGreaterThan(0)
        expect(bytes[central + 5]).toBe(3)
        expect((view.getUint32(central + 38, true) >>> 16) & 0o777).toBe(0o755)
    })
})
