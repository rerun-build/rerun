import { createHmac } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeSupabase, keeps, tableResolver, writeMethodOf, type SupabaseCall } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/lib/rate-limit/attempts', () => ({ claimAttempt: vi.fn(async () => true) }))
vi.mock('@rerun/cloud/email', () => ({ sendPublishedAccessCodeEmail: vi.fn() }))
vi.mock('@/lib/brand/workspace', () => ({ workspaceBrand: vi.fn() }))
vi.mock('@/lib/i18n/recipient-locale', () => ({ workspaceLocale: vi.fn() }))
vi.mock('@/lib/published/gate', () => ({ loadWorkspaceBrand: vi.fn() }))

const { verifyAccessCode } = await import('./codes')

const SECRET = 'test-published-secret'
const EMAIL = 'guest@example.com'
const CODE = '482913'
const ENTRY = { id: 'file-1', slug: 'report-abc', access: 'invited', invited: [EMAIL] } as unknown as Parameters<typeof verifyAccessCode>[0]

type CodeRow = { id: string; published_file_id: string; email: string; code_hash: string; attempts: number; expires_at: string }

let rows: CodeRow[]

function hashOf(code: string): string {
    return createHmac('sha256', SECRET).update(`${ENTRY.id}:${EMAIL}:${code}`).digest('base64url')
}

// A memory table that applies the writes of `verifyAccessCode`, so a second call reads what the first left.
function codesTable(table: string, calls: readonly SupabaseCall[]) {
    if (table !== 'published_access_codes') return undefined
    const filters = calls.filter(call => call.method !== 'from')
    if (writeMethodOf(calls) === 'update') {
        const payload = calls.find(call => call.method === 'update')!.args[0] as Partial<CodeRow>
        rows = rows.map(row => (filters.every(call => keeps(row, call)) ? { ...row, ...payload } : row))
    }
    return tableResolver({ published_access_codes: rows })(table, calls)
}

beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-18T11:56:30Z'))
    vi.stubEnv('PUBLISHED_ACCESS_SECRET', SECRET)
    rows = [{ id: 'code-1', published_file_id: ENTRY.id, email: EMAIL, code_hash: hashOf(CODE), attempts: 0, expires_at: '2026-12-18T12:06:02Z' }]
    withServiceRole(fakeSupabase(codesTable))
})

afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllEnvs()
})

describe('verifyAccessCode', () => {
    it('opens for the right code sent twice in a row, as a form posted twice does (RER-1416)', async () => {
        await expect(verifyAccessCode(ENTRY, EMAIL, CODE, '1.2.3.4')).resolves.toBe('ok')
        vi.advanceTimersByTime(400)
        await expect(verifyAccessCode(ENTRY, EMAIL, CODE, '1.2.3.4')).resolves.toBe('ok')
    })

    it('refuses the code a minute after it first opened the page', async () => {
        await expect(verifyAccessCode(ENTRY, EMAIL, CODE, '1.2.3.4')).resolves.toBe('ok')
        vi.advanceTimersByTime(61_000)
        await expect(verifyAccessCode(ENTRY, EMAIL, CODE, '1.2.3.4')).resolves.toBe('wrong')
    })

    it('never makes a code live longer than it was sent for', async () => {
        rows[0].expires_at = '2026-12-18T11:56:40Z'
        await expect(verifyAccessCode(ENTRY, EMAIL, CODE, '1.2.3.4')).resolves.toBe('ok')
        expect(rows[0].expires_at).toBe('2026-12-18T11:56:40.000Z')
    })

    it('counts a wrong code, and refuses even the right one after five', async () => {
        await expect(verifyAccessCode(ENTRY, EMAIL, '000000', '1.2.3.4')).resolves.toBe('wrong')
        expect(rows[0].attempts).toBe(1)
        for (let i = 0; i < 4; i++) await verifyAccessCode(ENTRY, EMAIL, '000000', '1.2.3.4')
        await expect(verifyAccessCode(ENTRY, EMAIL, CODE, '1.2.3.4')).resolves.toBe('wrong')
    })
})
