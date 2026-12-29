import { mkdtempSync } from 'node:fs'
import { chmod, lstat, mkdir, readdir, readFile, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

const dataDir = mkdtempSync(resolve(tmpdir(), 'rerun-store-'))
process.env.RERUN_DATA_DIR = dataDir

const { beforeAll, describe, expect, it } = await import('vitest')
const store = await import('./store.js')

const root = resolve(dataDir, 'root')

describe('files store', () => {
    it('round-trips text and bytes', async () => {
        await store.writeText(root, 'a/b.txt', 'hello')
        expect(await store.readText(root, 'a/b.txt')).toBe('hello')
        await store.writeBytes(root, 'a/c.bin', new Uint8Array([1, 2, 3]))
        expect(Array.from(new Uint8Array(await new Response(await store.readByteStream(root, 'a/c.bin')).arrayBuffer()))).toEqual([1, 2, 3])
        expect(await store.fileSize(root, 'a/c.bin')).toBe(3)
    })

    it('lists entries with type and metadata', async () => {
        const entries = await store.listEntries(root, 'a')
        const names = entries.map(e => e.name)
        expect(names).toContain('b.txt')
        expect(entries.find(e => e.name === 'b.txt')?.type).toBe('file')
    })

    it('returns empty list for a missing directory', async () => {
        expect(await store.listEntries(root, 'does-not-exist')).toEqual([])
    })

    it('moves and removes entries', async () => {
        await store.move(root, 'a/b.txt', 'a/renamed.txt')
        expect(await store.readText(root, 'a/renamed.txt')).toBe('hello')
        await store.remove(root, 'a/renamed.txt')
        expect(await store.listEntries(root, 'a')).not.toContainEqual(expect.objectContaining({ name: 'renamed.txt' }))
    })

    it('throws on paths escaping the root', async () => {
        await expect(store.readText(root, '../../etc/passwd')).rejects.toThrow('Path escapes the root')
        await expect(store.writeText(root, '../escape.txt', 'x')).rejects.toThrow('Path escapes the root')
    })

    it('overwrites an existing file without leaving a temp file behind', async () => {
        await store.writeText(root, 'atomic/note.txt', 'first')
        await store.writeText(root, 'atomic/note.txt', 'second')
        expect(await store.readText(root, 'atomic/note.txt')).toBe('second')
        expect(await readdir(resolve(root, 'atomic'))).toEqual(['note.txt'])
    })

    it('keeps the executable bit of an existing file', async () => {
        await store.writeText(root, 'atomic/run.sh', 'echo old')
        await chmod(resolve(root, 'atomic/run.sh'), 0o755)
        await store.writeText(root, 'atomic/run.sh', 'echo new')
        const info = await stat(resolve(root, 'atomic/run.sh'))
        expect(info.mode & 0o111).toBe(0o111)
    })

    it('writes through a symlink instead of replacing it', async () => {
        await mkdir(resolve(root, 'linked'), { recursive: true })
        await writeFile(resolve(root, 'linked/target.txt'), 'old')
        await symlink(resolve(root, 'linked/target.txt'), resolve(root, 'linked/alias.txt'))
        await store.writeText(root, 'linked/alias.txt', 'new')
        expect((await lstat(resolve(root, 'linked/alias.txt'))).isSymbolicLink()).toBe(true)
        expect(await store.readText(root, 'linked/target.txt')).toBe('new')
    })

    it('searches file contents with path:line output', async () => {
        await store.writeText(root, 'src/x.txt', 'nothing\nTODO: fix\n')
        const { hits } = await store.searchText(root, '.', 'TODO', 50)
        expect(hits.some(h => h.includes('src/x.txt:2:') && h.includes('TODO: fix'))).toBe(true)
    })

    it("leaves the engine's saved pages out of a search from above them, and searches them when asked", async () => {
        await store.writeText(root, 'notes/iban.md', 'IBAN of the company')
        await store.writeText(root, '.rerun/pages/x.com/a.served.html', 'IBAN of a page')
        expect((await store.searchText(root, '.', 'IBAN', 50)).hits).toEqual(['notes/iban.md:1: IBAN of the company'])
        expect((await store.searchText(root, '.rerun/pages', 'IBAN', 50)).hits).toEqual(['.rerun/pages/x.com/a.served.html:1: IBAN of a page'])
    })
})

// RER-1674: a coworker's regex with an unanchored `.*X.*` costs O(L²) on a line that does not match,
// and a saved page holds JSON of millions of characters on one line.
describe('searchText on long lines', () => {
    const searchRoot = resolve(dataDir, 'long-lines')
    const coworkerPattern = String.raw`^(OI-53a|OI-53b|Exact resume \(RERUN-53).*|.*(append (landed|receipt)|ledger-append batch|BATCH-\d).*`

    beforeAll(async () => {
        await mkdir(resolve(searchRoot, 'exports'), { recursive: true })
        for (let i = 0; i < 3; i++) await writeFile(resolve(searchRoot, `exports/page-${i}.served.json`), `{"files":[${'x'.repeat(200_000)}]}`)
        await writeFile(resolve(searchRoot, 'notes.md'), `## RERUN-53\n${'y'.repeat(5_000)} BATCH-1 lost past the start\nBATCH-7 landed\n`)
    })

    it('returns at once on a line of 200k characters the pattern cannot match', async () => {
        const started = Date.now()
        const { hits, outOfTime, cutLines } = await store.searchText(searchRoot, '.', coworkerPattern, 20)
        expect(Date.now() - started).toBeLessThan(2_000)
        expect(outOfTime).toBe(false)
        expect(hits).toEqual(['notes.md:3: BATCH-7 landed'])
        expect(cutLines).toBe(4)
    })

    // 100 lines of 2,000 characters cost the pattern ~600 ms: without yielding, the timer would wait that long.
    it('keeps the event loop answering while it searches', async () => {
        const lagRoot = resolve(dataDir, 'long-lines-lag')
        await mkdir(lagRoot, { recursive: true })
        await writeFile(resolve(lagRoot, 'rows.txt'), Array.from({ length: 100 }, () => 'x'.repeat(2_000)).join('\n'))
        let worstLag = 0
        let last = Date.now()
        const timer = setInterval(() => {
            worstLag = Math.max(worstLag, Date.now() - last - 20)
            last = Date.now()
        }, 20)
        await store.searchText(lagRoot, '.', coworkerPattern, 20)
        clearInterval(timer)
        expect(worstLag).toBeLessThan(250)
    })

    it('stops at its budget and says so', async () => {
        expect(await store.searchText(searchRoot, '.', 'BATCH', 20, 0)).toEqual({ hits: [], outOfTime: true, cutLines: 0 })
    })

    it('stops at its budget among files it leaves out', async () => {
        const binRoot = resolve(dataDir, 'only-binaries')
        await mkdir(binRoot, { recursive: true })
        for (let i = 0; i < 3; i++) await writeFile(resolve(binRoot, `image-${i}.png`), Buffer.from([0x89, 0x50, 0x00, 0x01]))
        expect((await store.searchText(binRoot, '.', 'x', 20, 0)).outOfTime).toBe(true)
    })

    it('leaves out binary files and files over 1 MiB', async () => {
        const skipRoot = resolve(dataDir, 'skipped')
        await mkdir(skipRoot, { recursive: true })
        await writeFile(resolve(skipRoot, 'blob.bin'), Buffer.from([0x4e, 0x45, 0x45, 0x44, 0x4c, 0x45, 0x00, 0x01]))
        await writeFile(resolve(skipRoot, 'huge.log'), `NEEDLE\n${'z'.repeat(1024 * 1024)}`)
        await writeFile(resolve(skipRoot, 'small.txt'), 'NEEDLE here')
        expect((await store.searchText(skipRoot, '.', 'NEEDLE', 20)).hits).toEqual(['small.txt:1: NEEDLE here'])
    })
})

// `outside/` sits next to `root/`: `links/dir` points at it and `links/file` at the file in it.
describe('symlinks', () => {
    const outside = resolve(dataDir, 'outside')
    const bytes = () => new ReadableStream<Uint8Array>({ start: c => (c.enqueue(new Uint8Array([1])), c.close()) })

    beforeAll(async () => {
        await mkdir(outside, { recursive: true })
        await writeFile(resolve(outside, 'secret.txt'), 'TOP SECRET')
        await mkdir(resolve(root, 'links'), { recursive: true })
        await writeFile(resolve(root, 'links/own.txt'), 'mine')
        await symlink(outside, resolve(root, 'links/dir'))
        await symlink(resolve(outside, 'secret.txt'), resolve(root, 'links/file'))
    })

    it.each<[string, () => Promise<unknown>]>([
        ['readText through a file link', () => store.readText(root, 'links/file')],
        ['readText through a folder link', () => store.readText(root, 'links/dir/secret.txt')],
        ['readByteStream', () => store.readByteStream(root, 'links/file')],
        ['listEntries', () => store.listEntries(root, 'links/dir')],
        ['fileSize', () => store.fileSize(root, 'links/file')],
        ['stat', () => store.stat(root, 'links/dir/secret.txt')],
        ['searchText', () => store.searchText(root, 'links/dir', 'SECRET', 10)],
        ['writeText through a file link', () => store.writeText(root, 'links/file', 'overwritten')],
        ['writeText under a folder link', () => store.writeText(root, 'links/dir/pwned.txt', 'x')],
        ['writeBytes', () => store.writeBytes(root, 'links/dir/pwned.bin', new Uint8Array([1]))],
        ['writeStream', () => store.writeStream(root, 'links/dir/pwned.up', bytes(), 100)],
        ['ensureDir', () => store.ensureDir(root, 'links/dir/new')],
        ['move out of the link', () => store.move(root, 'links/dir/secret.txt', 'stolen.txt')],
        ['move into the link', () => store.move(root, 'links/own.txt', 'links/dir/moved.txt')],
    ])('%s refuses a link that leaves the root', async (_label, run) => {
        await expect(run()).rejects.toThrow('Path escapes the root')
        expect(await readdir(outside)).toEqual(['secret.txt'])
        expect(await readFile(resolve(outside, 'secret.txt'), 'utf8')).toBe('TOP SECRET')
    })

    it('removes an outgoing link itself and leaves its target alone', async () => {
        await symlink(resolve(outside, 'secret.txt'), resolve(root, 'links/doomed'))
        await store.remove(root, 'links/doomed')
        expect(await lstat(resolve(root, 'links/doomed')).catch(() => null)).toBeNull()
        expect(await readFile(resolve(outside, 'secret.txt'), 'utf8')).toBe('TOP SECRET')
    })

    it('moves an outgoing link itself and leaves its target alone', async () => {
        await symlink(outside, resolve(root, 'links/dir-moving'))
        await store.move(root, 'links/dir-moving', 'links/dir-moved')
        expect((await lstat(resolve(root, 'links/dir-moved'))).isSymbolicLink()).toBe(true)
        expect(await readdir(outside)).toEqual(['secret.txt'])
    })
})
