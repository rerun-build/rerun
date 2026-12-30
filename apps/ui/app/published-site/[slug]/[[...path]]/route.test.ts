import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { PublishedEntry } from '@/lib/published/gate'

const published = vi.hoisted(() => ({ entry: null as unknown }))
const storage = vi.hoisted(() => ({ asStream: vi.fn(), whole: vi.fn() }))
const members = vi.hoisted(() => ({ rows: [] as { user_id: string; workspace_id: number }[] }))
const answerDataRequest = vi.hoisted(() => vi.fn(async () => Response.json({ rows: [] })))

vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }))
vi.mock('@/lib/brand/root-domain', () => ({ organizationRootDomain: () => null }))
vi.mock('@/lib/published/gate', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/published/gate')>()), loadPublished: async () => published.entry }))
vi.mock('@/lib/published/data-api', () => ({ answerDataRequest }))
vi.mock('@/supabase/serviceRole', async () => {
    const { fakeSupabase, tableResolver } = await import('@/test/supabase-fake')
    const { client } = fakeSupabase((table, calls) => tableResolver({ workspace_members: members.rows })(table, calls))
    return {
    createServiceRoleClient: () => ({
        from: client.from,
        storage: {
            from: () => ({
                // As the storage client does it: awaited, the whole file; `asStream()`, its bytes as they come.
                download: () => ({ asStream: storage.asStream, then: (resolve: (value: unknown) => void) => resolve(storage.whole()) }),
            }),
        },
    }),
    }
})

import { mintAccessCookie, mintAccessTicket } from '@/lib/published/access-ticket'

import { GET, PATCH, POST } from './route'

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

describe('a page kept for the members of its workspace', () => {
    const visit = (path: string[], grant: 'member' | 'password' = 'member', call = GET, method = 'GET') => {
        const cookie = `__Host-rr_access=${mintAccessCookie({ slug: 'demo', v: 1, grant, sub: 'u1' })}`
        return call(new Request(`https://demo.rerun.site/${path.join('/')}`, { method, headers: { host: 'demo.rerun.site', cookie } }), { params: Promise.resolve({ slug: 'demo', path }) })
    }
    const data = ['__rerun', 'data', 'orders']

    beforeEach(() => {
        vi.stubEnv('PUBLISHED_ACCESS_SECRET', 'test-secret')
        answerDataRequest.mockClear()
        members.rows = [{ user_id: 'u1', workspace_id: 7 }]
        storage.whole.mockReturnValue({ data: new Blob(['<p>Orders</p>']), error: null })
        published.entry = entry({ access: 'workspace', kind: 'page', content_type: 'text/html', files: null })
    })

    it('opens to a member, with its data', async () => {
        expect((await visit([])).status).toBe(200)
        expect((await visit(data)).status).toBe(200)
        expect(answerDataRequest).toHaveBeenCalledTimes(1)
    })

    it('closes with their membership: the page, its data, what they would write in it', async () => {
        members.rows = []
        expect((await visit([])).status).toBe(404)
        expect((await visit(data)).status).toBe(404)
        expect((await visit(data, 'member', POST, 'POST')).status).toBe(404)
        expect((await visit(data, 'member', PATCH, 'PATCH')).status).toBe(404)
        expect(answerDataRequest).not.toHaveBeenCalled()
        expect(storage.whole).not.toHaveBeenCalled()
    })

    it('stays open to who came in with its password, a member or not', async () => {
        members.rows = []
        published.entry = entry({ access: 'password', kind: 'page', content_type: 'text/html' })
        expect((await visit([], 'password')).status).toBe(200)
    })
})

// The chat shows a page inside the app, another site: its cookie has to be one a frame may carry.
describe('a ticket redeemed for a page shown inside the app', () => {
    beforeEach(() => vi.stubEnv('PUBLISHED_ACCESS_SECRET', 'test-secret'))

    const mint = () => mintAccessTicket({ slug: 'demo', v: 1, grant: 'member', sub: 'u1' })
    const redeem = (framed: boolean, ticket = mint()) => {
        const query = `ticket=${encodeURIComponent(ticket)}&next=%2Fboard${framed ? '&frame=1' : ''}`
        return GET(new Request(`https://demo.rerun.site/__rerun/auth?${query}`, { headers: { host: 'demo.rerun.site' } }), { params: Promise.resolve({ slug: 'demo', path: ['__rerun', 'auth'] }) })
    }

    it('sets a partitioned cookie on a page of its own, framed by the app only', async () => {
        published.entry = entry({ access: 'workspace', kind: 'site', content_type: 'text/html' })
        const response = await redeem(true)

        expect(response.status).toBe(200)
        expect(response.headers.get('set-cookie')).toContain('Partitioned')
        expect(response.headers.get('content-security-policy')).toMatch(/^frame-ancestors 'self' /)
        expect(await response.text()).toContain('url=https://demo.rerun.site/board')
    })

    it('keeps the plain redirect and its Lax cookie in a tab', async () => {
        published.entry = entry({ access: 'workspace', kind: 'site', content_type: 'text/html' })
        const response = await redeem(false)

        expect(response.status).toBe(303)
        expect(response.headers.get('set-cookie')).toContain('SameSite=Lax')
    })

    it('leaves a public page free to frame', async () => {
        published.entry = entry({ access: 'public', kind: 'site', content_type: 'text/html' })

        expect((await redeem(true)).headers.get('content-security-policy')).toBeNull()
    })

    // The app moves a coworker's chat back to the front, and the browser reloads its frames with the
    // ticket of their first load. Desktop builds shipped before the fix of RER-948 hand any redirect of
    // a frame to the system's browser, so a ticket run out never answers with one there.
    describe('with a ticket that has run out', () => {
        beforeEach(() => {
            published.entry = entry({ access: 'workspace', kind: 'site', content_type: 'text/html' })
            vi.useFakeTimers({ toFake: ['Date'] })
        })
        afterEach(() => vi.useRealTimers())

        const runOut = () => {
            const ticket = mint()
            vi.setSystemTime(Date.now() + 61_000)
            return ticket
        }

        it('answers the frame with the page, never a redirect, and grants nothing', async () => {
            const response = await redeem(true, runOut())

            expect(response.status).toBe(200)
            expect(response.headers.get('location')).toBeNull()
            expect(response.headers.get('set-cookie')).toBeNull()
            expect(response.headers.get('content-security-policy')).toMatch(/^frame-ancestors 'self' /)
            expect(await response.text()).toContain('url=https://demo.rerun.site/board')
        })

        it('keeps the redirect in a tab', async () => {
            const response = await redeem(false, runOut())

            expect(response.status).toBe(303)
            expect(response.headers.get('set-cookie')).toBeNull()
        })
    })
})
