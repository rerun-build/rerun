import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-thread-folders-'))
process.env.RERUN_API_KEY = ''

const { describe, expect, it, beforeAll } = await import('vitest')
const { mkdir } = await import('node:fs/promises')
const { createServer } = await import('../server.js')
const { agentConfigSchema } = await import('../../agents/types.js')
const { writeAgentConfig } = await import('../../agents/config-write.js')
const { agentDir } = await import('../../config/paths.js')
const { createSession } = await import('../../db/repos/sessions.js')

const id = 'folderagent'
const app = createServer()

type Folder = { id: string; name: string; parentId: string | null; sessionIds: string[] }

const json = (body: unknown) => ({ headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

async function create(name: string, parentId: string | null = null, owner?: string) {
    return app.request(`/agents/${id}/thread-folders${owner ? `?owner=${owner}` : ''}`, { method: 'POST', ...json({ name, parentId }) })
}

async function folderOf(name: string, parentId: string | null = null, owner?: string): Promise<Folder> {
    const res = await create(name, parentId, owner)
    expect(res.status).toBe(201)
    return (await res.json()) as Folder
}

async function listed(owner?: string): Promise<Folder[]> {
    const res = await app.request(`/agents/${id}/thread-folders${owner ? `?owner=${owner}` : ''}`)
    expect(res.status).toBe(200)
    return ((await res.json()) as { folders: Folder[] }).folders
}

const file = (sessionId: string, folderId: string | null, owner?: string) => app.request(`/agents/${id}/sessions/${sessionId}/folder${owner ? `?owner=${owner}` : ''}`, { method: 'PUT', ...json({ folderId }) })

beforeAll(async () => {
    await mkdir(agentDir(id), { recursive: true })
    await writeAgentConfig(id, agentConfigSchema.parse({ name: 'folders' }))
})

describe('thread folders', () => {
    it('files conversations in a folder and in its sub-folder, and lists where each one is', async () => {
        const clients = await folderOf('Clients')
        const acme = await folderOf('Acme', clients.id)
        const quote = await createSession(id, 'Quote for Acme')
        const kickoff = await createSession(id, 'Kickoff notes')

        expect((await file(quote.id, acme.id)).status).toBe(204)
        expect((await file(kickoff.id, clients.id)).status).toBe(204)

        const folders = await listed()
        expect(folders.find(folder => folder.id === acme.id)).toMatchObject({ name: 'Acme', parentId: clients.id, sessionIds: [quote.id] })
        expect(folders.find(folder => folder.id === clients.id)?.sessionIds).toEqual([kickoff.id])

        expect((await file(quote.id, null)).status).toBe(204)
        expect((await listed()).find(folder => folder.id === acme.id)?.sessionIds).toEqual([])
    })

    it('refuses a folder inside a sub-folder', async () => {
        const top = await folderOf('Top')
        const sub = await folderOf('Sub', top.id)
        const res = await create('Too deep', sub.id)
        expect(res.status).toBe(400)
        expect(await res.json()).toMatchObject({ code: 'folder_too_deep' })
    })

    it('renames a folder, and refuses an empty name', async () => {
        const folder = await folderOf('Drafts')
        const renamed = await app.request(`/agents/${id}/thread-folders/${folder.id}`, { method: 'PATCH', ...json({ name: 'Recruiting' }) })
        expect(renamed.status).toBe(204)
        expect((await listed()).find(candidate => candidate.id === folder.id)?.name).toBe('Recruiting')
        expect((await app.request(`/agents/${id}/thread-folders/${folder.id}`, { method: 'PATCH', ...json({ name: '  ' }) })).status).toBe(400)
    })

    it('deletes a folder with its sub-folders, and sends their conversations back out of every folder', async () => {
        const parent = await folderOf('Old clients')
        const child = await folderOf('Globex', parent.id)
        const run = await createSession(id, 'Globex follow-up')
        await file(run.id, child.id)

        expect((await app.request(`/agents/${id}/thread-folders/${parent.id}`, { method: 'DELETE' })).status).toBe(204)

        const left = await listed()
        expect(left.some(folder => folder.id === parent.id || folder.id === child.id)).toBe(false)
        expect(left.flatMap(folder => folder.sessionIds)).not.toContain(run.id)
    })

    it("keeps each member's folders to that member, apart from the shared ones", async () => {
        const mine = await folderOf('Mine', null, 'user-a')
        expect((await listed('user-a')).map(folder => folder.id)).toEqual([mine.id])
        expect((await listed('user-b')).map(folder => folder.id)).toEqual([])
        expect((await listed()).map(folder => folder.id)).not.toContain(mine.id)

        const session = await createSession(id, 'Private chat')
        expect((await file(session.id, mine.id, 'user-b')).status).toBe(404)
        expect((await create('Inside', mine.id, 'user-b')).status).toBe(404)
        expect((await app.request(`/agents/${id}/thread-folders/${mine.id}?owner=user-b`, { method: 'DELETE' })).status).toBe(404)
    })

    it('answers 404 for a conversation or a coworker it does not have', async () => {
        const folder = await folderOf('Somewhere')
        expect((await file('no-such-session', folder.id)).status).toBe(404)
        expect((await app.request('/agents/nobody/thread-folders')).status).toBe(404)
    })
})
