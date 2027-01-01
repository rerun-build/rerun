import { beforeEach, describe, expect, it, vi } from 'vitest'

import { deleteFile, uploadFileStream } from '@/lib/engine/client'
import { fakeSupabase } from '@/test/supabase-fake'

import { moveLink, planLink, purgeAllowed, transfersOf, type BucketLink } from './published-to-engine'

vi.mock('@/lib/engine/client', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/engine/client')>()), deleteFile: vi.fn(), uploadFileStream: vi.fn() }))

const link = (extra: Partial<BucketLink> = {}): BucketLink => ({ id: 'link-1', workspace_id: 7, agent_id: 'agent-ops', slug: 'demo', kind: 'file', storage_key: '7/demo/q3.pdf', files: null, thumbnail_key: '7/demo/thumb-1.png', content_type: 'application/pdf', updated_at: '2026-12-01T10:00:00.000Z', ...extra })
const site = link({ kind: 'site', storage_key: '7/demo/site-1', files: ['index.html', 'app.js', 'gone.css'], thumbnail_key: null })
const VERSION = Date.parse('2026-12-01T10:00:00.000Z')
const SIZES = new Map([
    ['7/demo/q3.pdf', 4000],
    ['7/demo/thumb-1.png', 96],
    ['7/demo/site-1/0', 10],
    ['7/demo/site-1/1', 20],
])

describe('planLink', () => {
    it('copies a link whose machine keeps published files, its thumbnail counted', () => {
        expect(planLink(link(), 'ready', SIZES)).toMatchObject({ kind: 'copy', bytes: 4096 })
    })

    it.each(['outdated', 'unreachable', 'asleep'] as const)('holds a link whose machine is %s', machine => {
        expect(planLink(link(), machine, SIZES)).toMatchObject({ kind: 'held', why: machine })
    })

    it('drops a link whose workspace has no machine', () => {
        expect(planLink(link(), 'none', SIZES).kind).toBe('drop')
    })

    it('counts a link as lost when only its thumbnail is left', () => {
        expect(planLink(link(), 'ready', new Map([['7/demo/thumb-1.png', 96]])).kind).toBe('lost')
    })
})

describe('transfersOf', () => {
    it('puts a file and its thumbnail in the folder of their version', () => {
        expect(transfersOf(link(), SIZES)).toEqual({
            storageKey: `demo/${VERSION}/0`,
            files: [{ from: '7/demo/q3.pdf', to: `demo/${VERSION}/0` }],
            thumbnail: { from: '7/demo/thumb-1.png', to: `demo/${VERSION}/thumb.png` },
        })
    })

    it('keeps the number of each file of a site, one missing from the bucket left out', () => {
        expect(transfersOf(site, SIZES)).toEqual({
            storageKey: `demo/${VERSION}`,
            files: [
                { from: '7/demo/site-1/0', to: `demo/${VERSION}/0` },
                { from: '7/demo/site-1/1', to: `demo/${VERSION}/1` },
            ],
            thumbnail: null,
        })
    })
})

describe('moveLink', () => {
    const MACHINE = { conn: { baseUrl: 'http://engine.test', apiKey: 'key', workspaceId: 7 }, engineAgentId: 'engine-agent' }

    // `turned`: the rows the update found still in the bucket. `now`: the row as it is read after.
    function world(turned: { id: string }[], now: { data?: { storage_key: string } | null; error?: { message: string } } = {}) {
        const db = fakeSupabase((_table, calls) => (calls.some(call => call.method === 'update') ? { data: turned } : now))
        Object.assign(db.client, { storage: { from: () => ({ download: () => ({ asStream: async () => ({ data: new ReadableStream(), error: null }) }) }) } })
        return db.client
    }

    beforeEach(() => {
        vi.mocked(deleteFile).mockReset().mockResolvedValue(undefined)
        vi.mocked(uploadFileStream).mockReset().mockImplementation(async (_conn, _base, input) => ({ path: input.name, bytes: input.size ?? 0 }))
    })

    it('turns the row to the copy', async () => {
        expect(await moveLink(world([{ id: 'link-1' }]), MACHINE, link(), SIZES)).toBe('moved')
        expect(uploadFileStream).toHaveBeenCalledTimes(2)
        expect(deleteFile).not.toHaveBeenCalled()
    })

    it('keeps the folder another run has just put online', async () => {
        expect(await moveLink(world([], { data: { storage_key: `demo/${VERSION}/0` } }), MACHINE, link(), SIZES)).toBe('moved')
        expect(deleteFile).not.toHaveBeenCalled()
    })

    it.each([
        ['published again', { storage_key: 'demo/1800000000000/0' }],
        ['unpublished', null],
    ])('removes the copy of a link %s meanwhile', async (_what, data) => {
        expect(await moveLink(world([], { data }), MACHINE, link(), SIZES)).toBe('republished')
        expect(deleteFile).toHaveBeenCalledExactlyOnceWith(MACHINE.conn, '/agents/engine-agent/published', `demo/${VERSION}`)
    })

    it('removes nothing when it cannot tell what is online', async () => {
        await expect(moveLink(world([], { error: { message: 'timeout' } }), MACHINE, link(), SIZES)).rejects.toThrow('timeout')
        expect(deleteFile).not.toHaveBeenCalled()
    })
})

describe('purgeAllowed', () => {
    it('waits for every link that has a machine, or will have one again', () => {
        expect(purgeAllowed([planLink(link(), 'none', SIZES), planLink(link(), 'ready', new Map())])).toBe(true)
        for (const machine of ['ready', 'outdated', 'unreachable', 'asleep'] as const) expect(purgeAllowed([planLink(link(), machine, SIZES)])).toBe(false)
    })
})
