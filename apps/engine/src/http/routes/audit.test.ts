import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-audit-'))
process.env.RERUN_API_KEY = ''

const { describe, expect, it } = await import('vitest')
const { createServer } = await import('../server.js')

const app = createServer()

const post = (body: unknown) => app.request('/audit/events', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

async function read(from: string, to: string) {
    const res = await app.request(`/audit/events?${new URLSearchParams({ from, to })}`)
    return { status: res.status, body: (await res.json()) as { events: { id: string; action: string; actor: Record<string, unknown>; target: string; before: string | null; after: string | null; box: string | null; source: string }[]; truncated: boolean } }
}

const day = 86_400_000
const window = () => ({ from: new Date(Date.now() - day).toISOString(), to: new Date(Date.now() + day).toISOString() })

describe('audit log', () => {
    it('keeps what a member, a coworker and Rerun did, the latest first, with who did it', async () => {
        expect((await post({ action: 'roleChanged', actor: { kind: 'member', id: 'u1', name: 'Ana', email: 'ana@acme.com' }, target: 'Ben', before: 'Member', after: 'Admin', source: 'app' })).status).toBe(201)
        expect((await post({ action: 'pagePublished', actor: { kind: 'coworker', id: 'nova', name: 'Nova' }, target: 'Pricing', box: 'Marketing', source: 'run' })).status).toBe(201)
        expect((await post({ action: 'vaultAppRemoved', actor: { kind: 'rerun' }, target: 'Notion', source: 'api' })).status).toBe(201)

        const { status, body } = await read(window().from, window().to)
        expect(status).toBe(200)
        expect(body.truncated).toBe(false)
        expect(body.events.map(event => event.action)).toEqual(['vaultAppRemoved', 'pagePublished', 'roleChanged'])
        expect(body.events[2]).toMatchObject({ actor: { kind: 'member', id: 'u1', name: 'Ana', email: 'ana@acme.com' }, target: 'Ben', before: 'Member', after: 'Admin', box: null, source: 'app' })
        expect(body.events[1]).toMatchObject({ actor: { kind: 'coworker', id: 'nova', name: 'Nova' }, box: 'Marketing', source: 'run' })
        expect(body.events[0].actor).toEqual({ kind: 'rerun' })
    })

    it('names an API key with no member behind it, and refuses a text too long to keep', async () => {
        expect((await post({ action: 'vaultAppAdded', actor: { kind: 'apiKey', id: 'k1', name: 'Zapier' }, target: 'Notion', source: 'api' })).status).toBe(201)
        expect((await post({ action: 'actionApproved', actor: { kind: 'rerun' }, target: 'x'.repeat(501), source: 'app' })).status).toBe(400)
        const { body } = await read(window().from, window().to)
        expect(body.events[0]).toMatchObject({ action: 'vaultAppAdded', actor: { kind: 'apiKey', id: 'k1', name: 'Zapier' }, source: 'api' })
    })

    it('reads only the period asked for', async () => {
        const { body } = await read(new Date(Date.now() - 3 * day).toISOString(), new Date(Date.now() - 2 * day).toISOString())
        expect(body.events).toEqual([])
    })

    it('refuses an action it does not know and a period upside down', async () => {
        expect((await post({ action: 'somethingElse', actor: { kind: 'rerun' }, target: 'x', source: 'app' })).status).toBe(400)
        expect((await read(window().to, window().from)).status).toBe(400)
    })
})
