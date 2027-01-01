import { beforeEach, describe, expect, it, vi } from 'vitest'

import { deleteFile, uploadFileStream } from '@/lib/engine/client'
import { loadPublished } from '@/lib/published/gate'
import { withServiceRole } from '@/test/service-role'
import { fakeSupabase } from '@/test/supabase-fake'

import { captureThumbnail } from './thumbnail'

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/lib/og/shot', () => ({ capturePage: vi.fn(async () => ({ body: Buffer.from('png') })) }))
vi.mock('@/lib/published/access-ticket', () => ({ mintAccessTicket: () => 'ticket' }))
vi.mock('@/lib/published/gate', () => ({ loadPublished: vi.fn(), opensInViewer: () => false }))
vi.mock('@/lib/published/origin', () => ({ publishedOriginOf: async () => 'https://demo.rerun.site' }))
vi.mock('@/lib/published/machine', () => ({ publishedMachineOf: async () => ({ conn: { baseUrl: 'http://engine.test' }, engineAgentId: 'engine-agent' }) }))
vi.mock('@/lib/published/source', () => ({ readInPassing: vi.fn() }))
vi.mock('@/lib/services/publish', () => ({ thumbnailKeyFor: () => '7/demo/thumb-2.png' }))
vi.mock('@/lib/engine/client', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/engine/client')>()), deleteFile: vi.fn(), uploadFileStream: vi.fn() }))

const ON_MACHINE = { id: 'link-1', workspace_id: 7, agent_id: 'agent-ops', slug: 'demo', kind: 'file', source_path: 'page.html', content_type: 'text/html', stored_on: 'machine', storage_key: 'demo/1700000000000/0', access_version: 1 }
const IN_BUCKET = { ...ON_MACHINE, stored_on: 'bucket', storage_key: '7/demo/page.html' }

// `updated`: the rows that still named the captured version when the thumbnail was recorded.
function world(entry: typeof ON_MACHINE, updated: { id: string }[]) {
    vi.mocked(loadPublished).mockResolvedValue(entry as never)
    const bucket = { upload: vi.fn(async () => ({ error: null })), remove: vi.fn(async () => ({ error: null })) }
    const db = withServiceRole(fakeSupabase(() => ({ data: updated })))
    Object.assign(db.client, { storage: { from: () => bucket } })
    return Object.assign(db, { bucket })
}

beforeEach(() => {
    vi.mocked(deleteFile).mockReset().mockResolvedValue(undefined)
    vi.mocked(uploadFileStream).mockReset().mockResolvedValue({ path: 'thumb.png', bytes: 3 })
})

describe('captureThumbnail', () => {
    it('puts the capture beside the version it shows', async () => {
        const db = world(ON_MACHINE, [{ id: 'link-1' }])

        await captureThumbnail('demo', 'https://app.rerun.build')

        expect(vi.mocked(uploadFileStream).mock.calls[0][2]).toMatchObject({ dir: 'demo/1700000000000', name: 'thumb.png' })
        expect(db.writes('published_files').map(write => write.payload)).toEqual([{ thumbnail_key: 'demo/1700000000000/thumb.png' }])
        expect(deleteFile).not.toHaveBeenCalled()
    })

    it('leaves no folder behind for a version replaced during the capture', async () => {
        world(ON_MACHINE, [])

        await captureThumbnail('demo', 'https://app.rerun.build')

        expect(vi.mocked(deleteFile).mock.calls.map(call => call.slice(1))).toEqual([['/agents/engine-agent/published', 'demo/1700000000000']])
    })

    it('removes only its own image from the bucket', async () => {
        const db = world(IN_BUCKET, [])

        await captureThumbnail('demo', 'https://app.rerun.build')

        expect(db.bucket.remove).toHaveBeenCalledExactlyOnceWith(['7/demo/thumb-2.png'])
        expect(deleteFile).not.toHaveBeenCalled()
    })
})
