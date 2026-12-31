import { mkdtempSync } from 'node:fs'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-archive-http-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_HUB_BASE_URL = ''

const { afterAll, beforeAll, describe, expect, it } = await import('vitest')
const { mkdir, readdir, writeFile } = await import('node:fs/promises')
const { serve } = await import('@hono/node-server')
const { extract } = await import('tar')
const { createServer } = await import('../server.js')
const { migrate } = await import('../../db/migrate.js')
const { createAgent } = await import('../../agents/factory.js')
const { workspaceDir } = await import('../../config/paths.js')

// Through a real HTTP server: `app.request` skips Node's parser, which is what refuses a long address.

const LEFT_BEHIND = Array.from({ length: 15_000 }, (_, i) => `workspace/repo/apps/web/src/components/section-${i}.tsx`)

let server: Server
let base = ''
let id = ''

const post = (path: string, body: string) => fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body })

beforeAll(async () => {
    await migrate()
    id = (await createAgent({ config: { name: 'builder' } })).id
    const components = resolve(workspaceDir(id), 'repo/apps/web/src/components')
    await mkdir(components, { recursive: true })
    await writeFile(resolve(components, 'section-0.tsx'), 'export {}\n')
    await writeFile(resolve(workspaceDir(id), 'report.md'), 'Kept.\n')
    server = await new Promise<Server>(done => {
        const started = serve({ fetch: createServer().fetch, port: 0, hostname: '127.0.0.1' }, () => done(started as Server))
    })
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterAll(async () => {
    server.closeAllConnections()
    await new Promise(done => server.close(done))
})

describe('an archive that leaves thousands of files behind', () => {
    it('is planned without them', async () => {
        const res = await post(`/agents/${id}/archive/plan`, JSON.stringify({ exclude: LEFT_BEHIND }))

        expect(res.status).toBe(200)
        const paths = ((await res.json()) as { files: { path: string }[] }).files.map(file => file.path)
        expect(paths).toContain('workspace/report.md')
        expect(paths).not.toContain(LEFT_BEHIND[0])
    })

    it('is built without them', async () => {
        const res = await post(`/agents/${id}/archive`, JSON.stringify({ exclude: LEFT_BEHIND }))

        expect(res.status).toBe(200)
        const unpacked = mkdtempSync(resolve(tmpdir(), 'rerun-archive-http-out-'))
        const file = resolve(unpacked, 'archive.tar.gz')
        await writeFile(file, Buffer.from(await res.arrayBuffer()))
        await extract({ file, cwd: unpacked })
        expect(await readdir(resolve(unpacked, 'workspace'))).toContain('report.md')
        expect(await readdir(resolve(unpacked, 'workspace'), { recursive: true })).not.toContain('repo/apps/web/src/components/section-0.tsx')
    })

    it('is refused when the list is not one of paths', async () => {
        expect((await post(`/agents/${id}/archive/plan`, JSON.stringify({ exclude: 'workspace' }))).status).toBe(400)
    })

    it('answers 404 for a coworker that is not there', async () => {
        expect((await post('/agents/ghost/archive/plan', '{}')).status).toBe(404)
    })
})
