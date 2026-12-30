// @vitest-environment happy-dom
import { beforeAll, describe, expect, it, vi } from 'vitest'

// In the browser a server action is a reference whose id `encodeReply` writes; here each takes its name.
vi.mock('react-server-dom-webpack/client', () => ({
    encodeReply: async (action: { name: string }) => {
        const reply = new FormData()
        reply.set('1', JSON.stringify({ id: action.name, bound: null }))
        return reply
    },
}))

vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://supabase.test')
;(window as unknown as { happyDOM: { setURL: (url: string) => void } }).happyDOM.setURL('http://localhost:3050/demo/app')

const { answering, installDemoBackend } = await import('./backend')

const readUsage = async (query: { from: string; since?: string }) => query
const ROWS = [
    { id: 'a', name: 'Ada', box: 'growth', at: '2026-12-01' },
    { id: 'b', name: 'Bo', box: 'growth', at: '2026-12-03' },
    { id: 'c', name: 'Cy', box: 'ops', at: '2026-12-02' },
]

beforeAll(() => {
    installDemoBackend({
        tables: { agents: ROWS },
        writes: { reads: rows => rows.map(row => ({ ...row, at: 'now' })) },
        rpc: { previews: args => ({ asked: args }) },
        routes: { '/api/agents/:id/general': ({ params }) => ({ id: params.id }), 'POST /api/chat': ({ body }) => ({ sent: body }) },
        actions: [answering(readUsage, query => ({ ...query, read: true }))],
    })
})

const rest = (path: string, init?: RequestInit) => fetch(`http://supabase.test/rest/v1/${path}`, init)

describe('the demo backend', () => {
    it('reads its tables as PostgREST would: filters, order, range', async () => {
        const response = await rest('agents?select=id&box=eq.growth&order=at.desc&limit=1')
        expect(await response.json()).toEqual([ROWS[1]])
        expect(response.headers.get('content-range')).toBe('0-0/2')
        expect(await (await rest('agents?id=in.(a,c)&box=not.eq.ops')).json()).toEqual([ROWS[0]])
    })

    it('answers one row, or refuses as PostgREST does', async () => {
        const object = { headers: { accept: 'application/vnd.pgrst.object+json' } }
        expect(await (await rest('agents?id=eq.c', object)).json()).toEqual(ROWS[2])
        expect((await rest('agents?box=eq.growth', object)).status).toBe(406)
    })

    it('keeps its rows through a write', async () => {
        expect((await rest('agents', { method: 'POST', body: JSON.stringify({ id: 'd' }) })).status).toBe(204)
        expect(await (await rest('agents?select=id')).json()).toHaveLength(3)
    })

    it('answers a write with what its table makes of it, or with the rows sent', async () => {
        const write = async (table: string, body: unknown) => (await rest(table, { method: 'POST', headers: { prefer: 'return=representation' }, body: JSON.stringify(body) })).json()
        expect(await write('reads', { id: 'a' })).toEqual([{ id: 'a', at: 'now' }])
        expect(await write('agents', [{ id: 'd' }])).toEqual([{ id: 'd' }])
    })

    it('answers its functions and routes, and lists what it does not', async () => {
        expect(await (await rest('rpc/previews', { method: 'POST', body: JSON.stringify({ ws: 1 }) })).json()).toEqual({ asked: { ws: 1 } })
        expect(await (await fetch('/api/agents/a%20b/general')).json()).toEqual({ id: 'a b' })
        expect((await fetch('/api/nowhere')).status).toBe(503)
        expect(await (await fetch('/api/chat', { method: 'POST', body: JSON.stringify({ text: 'hi' }) })).json()).toEqual({ sent: { text: 'hi' } })
        expect((await fetch('/api/chat')).status).toBe(503)
        expect((await fetch('/api/agents/a/general', { method: 'POST' })).status).toBe(503)
        expect((await fetch('https://elsewhere.test/x')).status).toBe(503)
        expect(window.__demoUnanswered).toEqual([
            { kind: 'route', what: 'GET /api/nowhere' },
            { kind: 'route', what: 'GET /api/chat' },
            { kind: 'route', what: 'POST /api/agents/a/general' },
            { kind: 'outside', what: 'https://elsewhere.test' },
        ])
    })

    it('reads the arguments of an action as React writes them, and answers in Flight', async () => {
        const response = await fetch('/demo/app', { method: 'POST', headers: { 'next-action': 'readUsage' }, body: JSON.stringify([{ from: '$$x', since: '$undefined' }]) })
        expect(response.headers.get('content-type')).toBe('text/x-component')
        expect(await response.text()).toBe(`0:${JSON.stringify({ a: { from: '$$x', read: true } })}\n`)
    })
})
