import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { PublishedEntry } from '@/lib/published/gate'

const published = vi.hoisted(() => ({ entry: null as unknown }))
const storage = vi.hoisted(() => ({ asStream: vi.fn(), whole: vi.fn() }))

vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }))
vi.mock('@/lib/published/gate', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/published/gate')>()), loadPublished: async () => published.entry }))
vi.mock('@/supabase/serviceRole', () => ({
    createServiceRoleClient: () => ({
        storage: {
            from: () => ({
                // As the storage client does it: awaited, the whole file; `asStream()`, its bytes as they come.
                download: () => ({ asStream: storage.asStream, then: (resolve: (value: unknown) => void) => resolve(storage.whole()) }),
            }),
        },
    }),
}))

import { GET } from './route'

const entry = (extra: Partial<PublishedEntry> = {}): PublishedEntry =>
    ({ id: 'p1', slug: 'demo', workspace_id: 7, agent_id: 'a1', source_path: 'reports/q3.pdf', kind: 'file', content_type: 'application/pdf', size: 3, storage_key: 'k/q3.pdf', files: null, title: 'Q3', access: 'public', invited: null, password_hash: null, access_version: 1, thumbnail_key: null, updated_at: '2026-12-07T09:00:00Z', data_tables: null, ...extra }) as PublishedEntry

const bytes = () => new Response(new Uint8Array([1, 2, 3])).body

const open = (path: string[]) => GET(new Request(`https://demo.rerun.site/${path.join('/')}`, { headers: { host: 'demo.rerun.site' } }), { params: Promise.resolve({ slug: 'demo', path }) })

beforeEach(() => {
    vi.stubEnv('PUBLISH_HOST', 'rerun.site')
    published.entry = entry()
    storage.asStream.mockReset().mockImplementation(async () => ({ data: bytes(), error: null }))
    storage.whole.mockReset().mockReturnValue({ data: null, error: null })
})

// A published file can weigh 25 MB: loaded whole for each request, it was memory the app's server
// shares with everything else it runs.
describe('a published file', () => {
    it('is passed on as Storage sends it, never loaded whole', async () => {
        const response = await open([])

        expect(response.status).toBe(200)
        expect(response.headers.get('Content-Type')).toBe('application/pdf')
        expect(response.headers.get('Cache-Control')).toBe('public, max-age=300')
        expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]))
        expect(storage.whole).not.toHaveBeenCalled()
    })

    it('comes down the same way as a download, under its own name', async () => {
        const response = await GET(new Request('https://demo.rerun.site/__rerun/raw?download', { headers: { host: 'demo.rerun.site' } }), { params: Promise.resolve({ slug: 'demo', path: ['__rerun', 'raw'] }) })

        expect(response.status).toBe(200)
        expect(response.headers.get('Content-Disposition')).toContain('filename="q3.pdf"')
        expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]))
        expect(storage.whole).not.toHaveBeenCalled()
    })

    it('answers 404 when Storage has nothing under its key', async () => {
        storage.asStream.mockResolvedValue({ data: null, error: { message: 'not found' } })

        expect((await open([])).status).toBe(404)
    })

    it('stays closed to a visitor who may not open the link, before Storage is asked anything', async () => {
        published.entry = entry({ access: 'workspace' })

        expect((await open([])).status).toBe(404)
        expect(storage.asStream).not.toHaveBeenCalled()
    })
})
