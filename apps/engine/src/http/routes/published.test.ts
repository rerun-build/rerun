import { mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-published-'))
process.env.RERUN_API_KEY = ''

const { beforeAll, describe, expect, it } = await import('vitest')
const { createServer } = await import('../server.js')
const { agentConfigSchema } = await import('../../agents/types.js')
const { writeAgentConfig } = await import('../../agents/config-write.js')
const { mkdir, symlink, writeFile } = await import('node:fs/promises')
const { agentDir, publishedDir, sharedDir, workspaceDir } = await import('../../config/paths.js')
const { MAX_PUBLISHED_FILE_BYTES, MAX_UPLOAD_FILE_BYTES } = await import('@rerun/contracts')

const id = 'publisher'
const app = createServer()

const copy = (body: Record<string, unknown>, agent = id) =>
    app.request(`/agents/${agent}/published/copy`, { method: 'POST', body: JSON.stringify({ scope: 'agent', slug: 'site-k3', version: '100', ...body }), headers: { 'Content-Type': 'application/json' } })

const online = (path: string) => app.request(`/agents/${id}/published/raw?path=${encodeURIComponent(path)}`)

beforeAll(async () => {
    await mkdir(agentDir(id), { recursive: true })
    await mkdir(resolve(workspaceDir(id), 'site/css'), { recursive: true })
    await mkdir(sharedDir(), { recursive: true })
    await writeAgentConfig(id, agentConfigSchema.parse({ name: 'publisher' }))
    await writeFile(resolve(workspaceDir(id), 'site/index.html'), '<h1>one</h1>')
    await writeFile(resolve(workspaceDir(id), 'site/css/main.css'), 'body{}')
    await writeFile(resolve(sharedDir(), 'report.txt'), 'shared')
})

describe('copying a published version', () => {
    it('puts each file under its index and says what it weighs', async () => {
        const res = await copy({ paths: ['site/index.html', 'site/css/main.css'] })
        expect(res.status).toBe(201)
        expect(await res.json()).toEqual({ sizes: [12, 6] })
        expect(readdirSync(resolve(publishedDir(id), 'site-k3/100')).sort()).toEqual(['0', '1'])
        expect(await (await online('site-k3/100/1')).text()).toBe('body{}')
    })

    it('keeps serving the published bytes once the source changed', async () => {
        await copy({ paths: ['site/index.html'], version: '101' })
        await writeFile(resolve(workspaceDir(id), 'site/index.html'), '<h1>two</h1>')
        expect(await (await online('site-k3/101/0')).text()).toBe('<h1>one</h1>')
    })

    it('copies from the shared folder', async () => {
        await copy({ scope: 'shared', paths: ['report.txt'], slug: 'report-k3' })
        expect(readFileSync(resolve(publishedDir(id), 'report-k3/100/0'), 'utf8')).toBe('shared')
    })

    it('leaves nothing behind when a file is missing', async () => {
        const res = await copy({ paths: ['site/css/main.css', 'site/gone.js'], slug: 'broken-k3' })
        expect(res.status).toBe(404)
        expect(readdirSync(resolve(publishedDir(id), 'broken-k3'))).toEqual([])
    })

    it('refuses a path or a link that leaves the folder', async () => {
        await symlink(resolve(agentDir(id), 'config.json'), resolve(workspaceDir(id), 'config-link'))
        expect((await copy({ paths: ['../config.json'], version: '102' })).status).toBe(400)
        expect((await copy({ paths: ['config-link'], version: '102' })).status).toBe(400)
        expect((await copy({ paths: ['site/index.html'], slug: '../workspace' })).status).toBe(400)
        expect((await copy({ paths: ['site/index.html'], version: '..' })).status).toBe(400)
    })

    it('refuses a folder, and a coworker that is not there', async () => {
        expect((await copy({ paths: ['site'], version: '103' })).status).toBe(400)
        expect((await copy({ paths: ['site/index.html'] }, 'nobody')).status).toBe(404)
    })
})

describe('the published folder', () => {
    it('serves a byte range, which a video needs', async () => {
        const res = await app.request(`/agents/${id}/published/raw?path=site-k3/100/1`, { headers: { Range: 'bytes=0-3' } })
        expect(res.status).toBe(206)
        expect(await res.text()).toBe('body')
    })

    it('takes a file larger than an upload may be, up to the publish limit', async () => {
        const put = (size: number) => app.request(`/agents/${id}/published/raw?dir=video-k3/100&name=0&size=${size}`, { method: 'PUT', body: new Blob(['x']).stream(), duplex: 'half' } as RequestInit)
        expect((await put(MAX_UPLOAD_FILE_BYTES + 1)).status).toBe(201)
        expect((await put(MAX_PUBLISHED_FILE_BYTES + 1)).status).toBe(400)
    })

    it('goes away link by link', async () => {
        expect((await app.request(`/agents/${id}/published?path=report-k3`, { method: 'DELETE' })).status).toBe(200)
        expect((await online('report-k3/100/0')).status).toBe(404)
    })
})
