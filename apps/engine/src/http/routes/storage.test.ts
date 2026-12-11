import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-storage-route-'))
process.env.HOME = mkdtempSync(resolve(tmpdir(), 'rerun-storage-route-home-'))
process.env.RERUN_API_KEY = 'secret'

const { describe, expect, it } = await import('vitest')
const { createServer } = await import('../server.js')
const { settleStorage } = await import('../../runtime/resources/storage.js')

mkdirSync(resolve(process.env.RERUN_DATA_DIR, 'agents/ada/workspace'), { recursive: true })
writeFileSync(resolve(process.env.RERUN_DATA_DIR, 'agents/ada/config.json'), JSON.stringify({ name: 'Ada' }))

const app = createServer()
const headers = { authorization: 'Bearer secret', 'content-type': 'application/json' }

describe('/storage', () => {
    it('asks for the API key', async () => {
        expect((await app.request('/storage')).status).toBe(401)
    })

    it('starts a measure, then answers with it', async () => {
        expect(await (await app.request('/storage', { headers })).json()).toEqual({ storage: null, measuring: true })
        await settleStorage()
        const answer = (await (await app.request('/storage', { headers })).json()) as { storage: { places: { id: string }[] }; measuring: boolean }
        expect(answer.measuring).toBe(false)
        expect(answer.storage.places.map(place => place.id)).toContain('coworker:ada')
    })

    it('measures again on fresh=1', async () => {
        expect(((await (await app.request('/storage?fresh=1', { headers })).json()) as { measuring: boolean }).measuring).toBe(true)
        await settleStorage()
    })

    it('measures once more when fresh=1 comes during a measure, so a freed file is not counted', async () => {
        const read = async (query = '') => (await (await app.request(`/storage${query}`, { headers })).json()) as { storage: { measuredAt: string; places: { id: string; largest: { path: string }[] }[] }; measuring: boolean }
        const big = resolve(process.env.RERUN_DATA_DIR!, 'agents/ada/workspace/export.bin')
        writeFileSync(big, Buffer.alloc(2 * 1024 ** 2, 1))
        expect((await read('?fresh=1')).measuring).toBe(true)
        rmSync(big)
        expect((await read('?fresh=1')).measuring).toBe(true)
        await settleStorage()
        const after = await read()
        expect(after.measuring).toBe(false)
        expect(after.storage.places.find(place => place.id === 'coworker:ada')!.largest.map(item => item.path)).not.toContain('workspace/export.bin')
    })

    it('clears only a cache it knows', async () => {
        expect((await app.request('/storage/clear', { method: 'POST', headers, body: JSON.stringify({ target: 'caches', cache: '../shared' }) })).status).toBe(400)
        expect((await app.request('/storage/clear', { method: 'POST', headers, body: JSON.stringify({ target: 'everything' }) })).status).toBe(400)
        const res = await app.request('/storage/clear', { method: 'POST', headers, body: JSON.stringify({ target: 'caches', cache: '.cache/pip' }) })
        expect(res.status).toBe(200)
        expect(await res.json()).toEqual({ freedBytes: expect.any(Number) })
        await settleStorage()
    })
})
