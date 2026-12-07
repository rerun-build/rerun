import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-row-files-'))
process.env.RERUN_API_KEY = ''

const { describe, expect, it, beforeAll } = await import('vitest')
const { existsSync } = await import('node:fs')
const { join } = await import('node:path')
const { mkdir } = await import('node:fs/promises')
const { createServer } = await import('../server.js')
const { agentConfigSchema } = await import('../../agents/types.js')
const { writeAgentConfig } = await import('../../agents/config-write.js')
const { agentDir, sharedDir, workspaceDir } = await import('../../config/paths.js')
const { readAgentDbSchema } = await import('../../db/agentDb.js')

type RowFile = { id: string; label: string; status: string; file: { path: string; name: string; size: number; mime: string } | null; uploadedBy: { id: string; name: string } | null; requestedBy: string | null }

const id = 'reelsagent'
const app = createServer()
const sarah = { id: 'user-sarah', name: 'Sarah' }

function send(method: string, path: string, body?: unknown) {
    return app.request(path, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
}

async function upload(filesBase: string, dir: string, name: string, bytes = 'x'.repeat(42)) {
    const res = await app.request(`${filesBase}/raw?dir=${encodeURIComponent(dir)}&name=${encodeURIComponent(name)}`, { method: 'PUT', body: bytes })
    expect(res.status).toBe(201)
    return { path: `${dir}/${name}`, name, size: bytes.length, mime: 'video/mp4' }
}

async function list(base: string, table: string, rowid: string | number): Promise<RowFile[]> {
    const res = await app.request(`${base}/tables/${table}/rows/${rowid}/files`)
    expect(res.status).toBe(200)
    return ((await res.json()) as { files: RowFile[] }).files
}

async function create(base: string, table: string, rowid: string | number, body: unknown): Promise<RowFile> {
    const res = await send('POST', `${base}/tables/${table}/rows/${rowid}/files`, body)
    expect(res.status).toBe(201)
    return ((await res.json()) as { file: RowFile }).file
}

beforeAll(async () => {
    await mkdir(agentDir(id), { recursive: true })
    await writeAgentConfig(id, agentConfigSchema.parse({ name: 'reels' }))
    await send('POST', `/agents/${id}/data/execute`, { sql: 'CREATE TABLE reels (id INTEGER PRIMARY KEY, title TEXT NOT NULL)' })
    await send('POST', `/agents/${id}/data/execute`, { sql: "INSERT INTO reels (id, title) VALUES (1, 'Morning routine'), (2, 'Unboxing'), (3, 'Q&A')" })
})

describe("the files of a coworker's row", () => {
    const base = `/agents/${id}/data`
    const files = `/agents/${id}/files`

    it('has none until a member adds one, and keeps its table out of the list', async () => {
        expect(await list(base, 'reels', 1)).toEqual([])
        const tables = (await (await app.request(`${base}/tables`)).json()) as { tables: { name: string }[] }
        expect(tables.tables.map(t => t.name)).toEqual(['reels'])
    })

    it('asks for a piece, fills it with a file, then verifies it', async () => {
        const requested = await create(base, 'reels', 1, { label: 'Cover photo', by: sarah })
        expect(requested).toMatchObject({ label: 'Cover photo', status: 'requested', file: null, requestedBy: 'Sarah' })

        const refused = await send('PATCH', `${base}/tables/reels/files/${requested.id}`, { status: 'verified', by: sarah })
        expect(refused.status).toBe(400)

        const cover = await upload(files, 'row-files/reels/1', 'cover.png')
        const filled = await send('PATCH', `${base}/tables/reels/files/${requested.id}`, { file: cover, by: sarah })
        expect(filled.status).toBe(200)
        expect(((await filled.json()) as { file: RowFile }).file).toMatchObject({ status: 'received', file: cover, uploadedBy: sarah })

        const verified = await send('PATCH', `${base}/tables/reels/files/${requested.id}`, { status: 'verified', by: sarah })
        expect(((await verified.json()) as { file: RowFile }).file.status).toBe('verified')
        expect((await list(base, 'reels', 1)).map(f => f.status)).toEqual(['verified'])
    })

    it('takes a dropped file as a received piece named after it', async () => {
        const recording = await upload(files, 'row-files/reels/1', 'screen recording.mov')
        const piece = await create(base, 'reels', 1, { file: recording, by: sarah })
        expect(piece).toMatchObject({ label: 'screen recording', status: 'received', uploadedBy: sarah })
    })

    it('refuses a file outside the folder of its row, a missing file and a missing row', async () => {
        const elsewhere = await upload(files, 'notes', 'secret.pdf')
        expect((await send('POST', `${base}/tables/reels/rows/1/files`, { file: elsewhere, by: sarah })).status).toBe(400)
        const climbing = { ...elsewhere, path: 'row-files/reels/1/../../../notes/secret.pdf' }
        expect((await send('POST', `${base}/tables/reels/rows/1/files`, { file: climbing, by: sarah })).status).toBe(400)
        expect(existsSync(join(workspaceDir(id), elsewhere.path))).toBe(true)
        const otherRow = await upload(files, 'row-files/reels/2', 'other.pdf')
        expect((await send('POST', `${base}/tables/reels/rows/1/files`, { file: otherRow, by: sarah })).status).toBe(400)
        expect((await send('POST', `${base}/tables/reels/rows/1/files`, { file: { ...otherRow, path: 'row-files/reels/1/ghost.pdf' }, by: sarah })).status).toBe(400)
        expect((await send('POST', `${base}/tables/reels/rows/99/files`, { label: 'Nope', by: sarah })).status).toBe(400)
        expect((await send('POST', `${base}/tables/missing/rows/1/files`, { label: 'Nope', by: sarah })).status).toBe(400)
    })

    it('deletes the file of a piece it removes, and of one it replaces', async () => {
        const first = await upload(files, 'row-files/reels/2', 'take-1.mp4')
        const piece = await create(base, 'reels', 2, { file: first, by: sarah })
        const second = await upload(files, 'row-files/reels/2', 'take-2.mp4')
        await send('PATCH', `${base}/tables/reels/files/${piece.id}`, { file: second, by: sarah })
        expect(existsSync(join(workspaceDir(id), first.path))).toBe(false)

        expect((await send('DELETE', `${base}/tables/reels/files/${piece.id}`)).status).toBe(204)
        expect(existsSync(join(workspaceDir(id), second.path))).toBe(false)
        expect((await send('DELETE', `${base}/tables/reels/files/${piece.id}`)).status).toBe(400)
    })

    it('tells the coworker where the files of its rows are', async () => {
        const schema = await readAgentDbSchema(id)
        expect(schema).toContain('reels(')
        expect(schema).toContain('_rerun_row_files(')
        expect(schema).toContain('your workspace folder')
    })

    it('lets the coworker ask for a piece with a bare INSERT', async () => {
        const res = await send('POST', `${base}/execute`, { sql: "INSERT INTO _rerun_row_files (table_name, row_key, label, requested_by) VALUES ('reels', '3', 'B-roll', 'reels')" })
        expect(res.status).toBe(200)
        expect(await list(base, 'reels', 3)).toMatchObject([{ label: 'B-roll', status: 'requested', file: null, requestedBy: 'reels' }])
        const invalid = await send('POST', `${base}/execute`, { sql: "INSERT INTO _rerun_row_files (table_name, row_key, label, status) VALUES ('reels', '3', 'Bad', 'received')" })
        expect(invalid.status).toBe(400)
    })

    it('never hands the files of a row the coworker deleted in SQL to the row that takes its rowid', async () => {
        const take = await upload(files, 'row-files/reels/2', 'take-3.mp4')
        await create(base, 'reels', 2, { file: take, by: sarah })
        expect((await send('POST', `${base}/execute`, { sql: 'DELETE FROM reels WHERE id = 2' })).status).toBe(200)
        expect((await send('POST', `${base}/execute`, { sql: "INSERT INTO reels (id, title) VALUES (2, 'Behind the scenes')" })).status).toBe(200)
        expect(await list(base, 'reels', 2)).toEqual([])
        expect(existsSync(join(workspaceDir(id), take.path))).toBe(false)
        expect((await list(base, 'reels', 1)).length).toBeGreaterThan(0)
    })

    it('forgets the files of the rows and tables it deletes', async () => {
        const doomed = await upload(files, 'row-files/reels/3', 'doomed.pdf')
        await create(base, 'reels', 3, { file: doomed, by: sarah })
        expect((await send('DELETE', `${base}/tables/reels/rows`, { rowids: [3] })).status).toBe(200)
        expect(await list(base, 'reels', 3)).toEqual([])
        expect(existsSync(join(workspaceDir(id), doomed.path))).toBe(false)

        const kept = (await list(base, 'reels', 1))[0]!.file!.path
        expect((await send('DELETE', `${base}/tables/reels`)).status).toBe(204)
        expect(await list(base, 'reels', 1)).toEqual([])
        expect(existsSync(join(workspaceDir(id), kept))).toBe(false)
    })
})

describe('the files of a row of the shared database', () => {
    it('go to the shared folder', async () => {
        await send('POST', '/shared/data/execute', { sql: 'CREATE TABLE briefs (title TEXT)' })
        await send('POST', '/shared/data/execute', { sql: "INSERT INTO briefs (title) VALUES ('Launch')" })
        const brief = await upload('/shared/files', 'row-files/briefs/1', 'brief.pdf')
        const piece = await create('/shared/data', 'briefs', 1, { file: brief, by: sarah })
        expect(piece.status).toBe('received')
        expect(existsSync(join(sharedDir(), brief.path))).toBe(true)

        const tables = (await (await app.request('/shared/data/tables')).json()) as { tables: { name: string }[] }
        expect(tables.tables.map(t => t.name)).toEqual(['briefs'])

        await send('POST', '/shared/data/tables/briefs/purge')
        expect(await list('/shared/data', 'briefs', 1)).toEqual([])
        expect(existsSync(join(sharedDir(), brief.path))).toBe(false)
    })

    it('leave with a table a coworker drops in SQL', async () => {
        await send('POST', '/shared/data/execute', { sql: 'CREATE TABLE drafts (title TEXT)' })
        await send('POST', '/shared/data/execute', { sql: "INSERT INTO drafts (title) VALUES ('First')" })
        const draft = await upload('/shared/files', 'row-files/drafts/1', 'draft.pdf')
        await create('/shared/data', 'drafts', 1, { file: draft, by: sarah })
        expect((await send('POST', '/shared/data/execute', { sql: 'DROP TABLE drafts' })).status).toBe(200)
        await send('POST', '/shared/data/execute', { sql: 'CREATE TABLE drafts (title TEXT)' })
        await send('POST', '/shared/data/execute', { sql: "INSERT INTO drafts (title) VALUES ('Second')" })
        expect(await list('/shared/data', 'drafts', 1)).toEqual([])
        expect(existsSync(join(sharedDir(), draft.path))).toBe(false)
    })
})
