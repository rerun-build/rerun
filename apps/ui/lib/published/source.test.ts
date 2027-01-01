import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { findWorkspaceEngine } from '@/app/api/_services/workspace-engine.service'
import { wakeIfAsleep } from '@/app/api/_services/workspace-sleep.service'
import { EngineUnreachableError, fetchRawFile } from '@/lib/engine/client'
import { fakeSupabase } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'

import { readForVisitor, readInPassing } from './source'

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/app/api/_services/workspace-engine.service', () => ({ findWorkspaceEngine: vi.fn() }))
vi.mock('@/app/api/_services/workspace-sleep.service', () => ({ wakeIfAsleep: vi.fn() }))
vi.mock('@/lib/engine/client', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/engine/client')>()), fetchRawFile: vi.fn() }))

const NOW = new Date('2026-12-31T09:00:00Z')
const CONN = { baseUrl: 'http://engine.test', apiKey: 'key' }
const KEY = 'demo/1700000000000/0'
const link = (extra: { stored_on?: string; last_visited_on?: string | null } = {}) => ({ id: 'link-1', workspace_id: 7, agent_id: 'agent-ops', stored_on: 'machine', last_visited_on: null, ...extra })
const silent = () => new EngineUnreachableError(new Error('connect ECONNREFUSED'))

function database() {
    const db = fakeSupabase(table => (table === 'agents' ? { data: { engine_agent_id: 'engine-agent' } } : undefined))
    const createSignedUrl = vi.fn(async () => ({ data: { signedUrl: 'https://storage.test/signed' } }))
    Object.assign(db.client, { storage: { from: () => ({ createSignedUrl }) } })
    return Object.assign(withServiceRole(db), { createSignedUrl })
}

let db: ReturnType<typeof database>

beforeEach(() => {
    vi.useFakeTimers({ now: NOW })
    vi.clearAllMocks()
    db = database()
    vi.mocked(findWorkspaceEngine).mockResolvedValue({ conn: CONN } as never)
    vi.mocked(wakeIfAsleep).mockResolvedValue(false)
    vi.mocked(fetchRawFile).mockImplementation(async () => new Response('page'))
})
afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

describe('a visitor who opens a link', () => {
    it('reads its file on the machine of the workspace, by the range it asks', async () => {
        const read = await readForVisitor(link(), KEY, 'bytes=0-9')

        expect(read.state).toBe('ok')
        expect(vi.mocked(fetchRawFile).mock.calls[0].slice(0, 4)).toEqual([CONN, '/agents/engine-agent/published', KEY, 'bytes=0-9'])
        expect(db.createSignedUrl).not.toHaveBeenCalled()
    })

    it('waits out a machine that restarts', async () => {
        vi.mocked(fetchRawFile).mockRejectedValueOnce(silent()).mockResolvedValueOnce(new Response(null, { status: 502 }))

        const read = readForVisitor(link(), KEY)
        await vi.advanceTimersByTimeAsync(3_000)

        expect((await read).state).toBe('ok')
        expect(fetchRawFile).toHaveBeenCalledTimes(3)
    })

    it('is told to wait once the machine has been silent for 15 s, and nothing is woken', async () => {
        vi.mocked(fetchRawFile).mockRejectedValue(silent())

        const read = readForVisitor(link(), KEY)
        await vi.advanceTimersByTimeAsync(16_000)

        expect(await read).toEqual({ state: 'waiting' })
        expect(wakeIfAsleep).not.toHaveBeenCalled()
    })

    it('wakes a workspace asleep, and waits for it', async () => {
        vi.mocked(findWorkspaceEngine).mockResolvedValue(null as never)
        vi.mocked(wakeIfAsleep).mockResolvedValue(true)

        expect(await readForVisitor(link(), KEY)).toEqual({ state: 'waiting' })
        expect(wakeIfAsleep).toHaveBeenCalledWith(7)
    })

    it('still waits while the machine is back without its data', async () => {
        vi.mocked(fetchRawFile).mockResolvedValue(new Response(null, { status: 404 }))
        vi.mocked(wakeIfAsleep).mockResolvedValue(true)

        expect(await readForVisitor(link(), KEY)).toEqual({ state: 'waiting' })
    })

    it('has nothing to wait for on a workspace without a machine', async () => {
        vi.mocked(findWorkspaceEngine).mockResolvedValue(null as never)

        expect(await readForVisitor(link(), KEY)).toEqual({ state: 'unavailable' })
    })

    it('counts as activity of the workspace once a day', async () => {
        await readForVisitor(link({ last_visited_on: '2026-12-30' }), KEY)
        await readForVisitor(link({ last_visited_on: '2026-12-31' }), KEY)

        expect(db.writes('published_files').map(write => write.payload)).toEqual([{ last_visited_on: '2026-12-31' }])
    })
})

describe('a list or a preview card', () => {
    it('asks a silent machine once, wakes nothing and counts for nothing', async () => {
        vi.mocked(fetchRawFile).mockRejectedValue(silent())

        expect(await readInPassing(link(), KEY)).toBeNull()
        expect(fetchRawFile).toHaveBeenCalledTimes(1)

        vi.mocked(findWorkspaceEngine).mockResolvedValue(null as never)
        expect(await readInPassing(link(), KEY)).toBeNull()
        expect(wakeIfAsleep).not.toHaveBeenCalled()
        expect(db.writes('published_files')).toEqual([])
    })
})

describe('a link still in the bucket', () => {
    it('is read there, whatever its machine does', async () => {
        const fetched = vi.fn(async () => new Response('page', { status: 206 }))
        vi.stubGlobal('fetch', fetched)

        const read = await readForVisitor(link({ stored_on: 'bucket' }), '7/demo/page.html', 'bytes=0-3')

        expect(read.state).toBe('ok')
        expect(db.createSignedUrl).toHaveBeenCalledWith('7/demo/page.html', 60)
        expect(fetched).toHaveBeenCalledWith('https://storage.test/signed', { headers: { Range: 'bytes=0-3' } })
        expect(findWorkspaceEngine).not.toHaveBeenCalled()
    })

    it('is unavailable once its file is gone', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 400 })))

        expect(await readForVisitor(link({ stored_on: 'bucket' }), '7/demo/page.html')).toEqual({ state: 'unavailable' })
    })
})
