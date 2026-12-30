import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeSupabase, tableResolver } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@rerun/cloud/email', () => ({ sendPublishedAccessCodeEmail: vi.fn() }))
vi.mock('@/lib/brand/workspace', () => ({ workspaceBrand: vi.fn() }))
vi.mock('@/lib/i18n/recipient-locale', () => ({ workspaceLocale: vi.fn() }))
vi.mock('@/lib/published/gate', () => ({ loadWorkspaceBrand: vi.fn() }))
vi.mock('@/app/api/_services/workspace-engine.service', async () => ({ getWorkspaceConnection: async () => ({}), ...(await import('@/app/api/_services/no-engine-error')) }))
vi.mock('@/app/api/_services/workspace-sleep.service', () => ({ wakeIfAsleep: async () => false }))

const ENGINE_MAX_ROWS = 500
const TABLES: Record<string, number> = { status: 195, products: 2271, archive: 2168, queue: 484, report: 50, dismissed: 148 }

vi.mock('@/lib/engine/client', async importOriginal => ({
    ...(await importOriginal<typeof import('@/lib/engine/client')>()),
    readDbTableRows: async (_conn: unknown, _base: string, table: string, { limit, offset }: { limit: number; offset: number }) => ({
        columns: ['id'],
        total: TABLES[table],
        rows: Array.from({ length: Math.max(0, Math.min(limit, ENGINE_MAX_ROWS, TABLES[table] - offset)) }, (_, index) => ({ id: offset + index })),
    }),
    insertDbTableRow: async () => ({ __rowid: 1 }),
}))

const { answerDataRequest } = await import('./data-api')

const ORIGIN = 'https://catalog.rerun.site'
const ENTRY = { slug: 'catalog', workspace_id: 12, data_tables: Object.keys(TABLES).map(table => ({ database: 'shared', table, grant: 'write' })) }

type Attempt = { scope: string; attempt_count: number; window_started_at: string }

let attempts: Attempt[]
let counterFails: boolean

// What `claim_published_gate_attempt` does in the database.
function claim({ p_scopes, p_max, p_window_seconds }: { p_scopes: string[]; p_max: number; p_window_seconds: number }): boolean {
    return p_scopes
        .map(scope => {
            attempts = attempts.filter(row => row.scope !== scope || Date.parse(row.window_started_at) >= Date.now() - p_window_seconds * 1000)
            const row = attempts.find(candidate => candidate.scope === scope) ?? { scope, attempt_count: 0, window_started_at: new Date().toISOString() }
            if (row.attempt_count === 0) attempts.push(row)
            return ++row.attempt_count <= p_max
        })
        .every(Boolean)
}

async function pageFetch(path: string, init: RequestInit = {}): Promise<Response> {
    const url = new URL(path, ORIGIN)
    const request = new Request(url, { ...init, headers: { ...(init.headers as Record<string, string>), origin: ORIGIN, 'x-real-ip': '203.0.113.7' } })
    return answerDataRequest(ENTRY, request, url.pathname.replace('/__rerun/data/', '').split('/'), ORIGIN)
}

const read = (table = 'report') => pageFetch(`/__rerun/data/tables/${table}/rows`)
const write = () => pageFetch('/__rerun/data/tables/queue/rows', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ values: { id: 1 } }) })

beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-30T10:17:35Z') })
    attempts = []
    counterFails = false
    withServiceRole(
        fakeSupabase((table, calls) => {
            if (table === 'rpc:claim_published_gate_attempt') return { data: claim(calls[0].args[1] as Parameters<typeof claim>[0]) }
            if (counterFails) return { error: { message: 'timeout' } }
            return tableResolver({ published_gate_attempts: attempts })(table, calls)
        })
    )
})

afterEach(() => vi.useRealTimers())

describe('the limits of a published page (RER-2003)', () => {
    it('says how many seconds are left before the next read', async () => {
        for (let count = 0; count < 120; count++) expect((await read()).status).toBe(200)
        vi.setSystemTime(Date.now() + 18_000)
        const refused = await read()
        expect(refused.status).toBe(429)
        expect(refused.headers.get('retry-after')).toBe('42')
        expect(await refused.json()).toEqual({ error: 'Too many reads from this page. Try again in 42 seconds.', retryAfter: 42 })

        vi.setSystemTime(Date.now() + 30_000)
        expect((await read()).headers.get('retry-after')).toBe('12')
        vi.setSystemTime(Date.now() + 12_001)
        expect((await read()).status).toBe(200)
    })

    it('announces the hour when the hourly share of changes is spent, not a minute', async () => {
        for (let count = 0; count < 120; count++) {
            expect((await write()).status).toBe(201)
            vi.setSystemTime(Date.now() + 10_000)
        }
        const refused = await write()
        expect(refused.status).toBe(429)
        expect(refused.headers.get('retry-after')).toBe('2400')
        expect(await refused.json()).toEqual({ error: 'Too many changes from this page. Try again in 40 minutes.', retryAfter: 2400 })

        vi.setSystemTime(Date.now() + 60_000)
        expect((await write()).status).toBe(429)
        vi.setSystemTime(Date.now() + 2_340_001)
        expect((await write()).status).toBe(201)
    })

    it('still answers a delay when the counter cannot be read back', async () => {
        for (let count = 0; count < 120; count++) await read()
        counterFails = true
        expect((await read()).headers.get('retry-after')).toBe('60')
    })
})
