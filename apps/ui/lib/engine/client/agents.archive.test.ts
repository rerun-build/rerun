// @vitest-environment node
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { EngineConnection } from '../types'
import { fetchAgentArchive, planAgentArchive } from './agents'

// A real HTTP server with Node's own limits, the ones the engine runs with: past 16 KB of request line
// and headers it answers 431 before any route sees the call.

const PLAN = { agentId: 'a1', name: 'builder', provider: 'anthropic', model: 'claude', totalBytes: 0 }

type Received = { method: string | undefined; path: string; exclude: string[] }

let server: Server
let conn: EngineConnection
let received: Received[] = []

beforeAll(async () => {
    server = createServer(async (req, res) => {
        const url = new URL(req.url ?? '/', 'http://engine')
        const chunks: Buffer[] = []
        for await (const chunk of req) chunks.push(chunk as Buffer)
        const body = Buffer.concat(chunks).toString('utf8')
        const exclude = body ? (JSON.parse(body) as { exclude: string[] }).exclude : url.searchParams.getAll('exclude')
        received.push({ method: req.method, path: url.pathname, exclude })
        res.setHeader('content-type', 'application/json')
        res.end(JSON.stringify(PLAN))
    })
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
    conn = { baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, apiKey: 'key' } as EngineConnection
})

afterAll(async () => {
    server.closeAllConnections()
    await new Promise(done => server.close(done))
})

beforeEach(() => {
    received = []
})

const paths = (count: number) => Array.from({ length: count }, (_, i) => `workspace/repo/apps/web/src/components/section-${i}.tsx`)

describe('the exclusions of an archive', () => {
    it.each([250, 15_000])('reach the engine whole when %i files stay behind', async count => {
        const exclude = paths(count)

        await expect(planAgentArchive(conn, 'a1', exclude)).resolves.toMatchObject({ agentId: 'a1' })
        const archive = await fetchAgentArchive(conn, 'a1', exclude)

        expect(archive.status).toBe(200)
        expect(received).toEqual([
            { method: 'POST', path: '/agents/a1/archive/plan', exclude },
            { method: 'POST', path: '/agents/a1/archive', exclude },
        ])
    })

    it.each([20, 190])('stay in the address when %i files fit in it, which an older engine reads', async count => {
        const exclude = paths(count)

        await planAgentArchive(conn, 'a1', exclude)
        const archive = await fetchAgentArchive(conn, 'a1', exclude)

        expect(archive.status).toBe(200)
        expect(received).toEqual([
            { method: 'GET', path: '/agents/a1/archive/plan', exclude },
            { method: 'GET', path: '/agents/a1/archive', exclude },
        ])
    })
})
