import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { PublishedEntry } from '@/lib/published/gate'

const published = vi.hoisted(() => ({ entry: null as unknown }))
const source = vi.hoisted(() => ({ readForVisitor: vi.fn(), readInPassing: vi.fn() }))
const members = vi.hoisted(() => ({ rows: [] as { user_id: string; workspace_id: number }[] }))
const answerDataRequest = vi.hoisted(() => vi.fn(async () => Response.json({ rows: [] })))

vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }))
vi.mock('@/lib/brand/root-domain', () => ({ organizationRootDomain: () => null }))
vi.mock('@/lib/published/gate', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/published/gate')>()), loadPublished: async () => published.entry }))
vi.mock('@/lib/published/data-api', () => ({ answerDataRequest }))
vi.mock('@/lib/published/source', () => source)
vi.mock('@/supabase/serviceRole', async () => {
    const { fakeSupabase, tableResolver } = await import('@/test/supabase-fake')
    const { client } = fakeSupabase((table, calls) => tableResolver({ workspace_members: members.rows })(table, calls))
    return { createServiceRoleClient: () => ({ from: client.from }) }
})

import { mintAccessCookie, mintAccessTicket } from '@/lib/published/access-ticket'

import { GET, PATCH, POST } from './route'

const entry = (extra: Partial<PublishedEntry> = {}): PublishedEntry =>
    ({ id: 'p1', slug: 'demo', workspace_id: 7, agent_id: 'a1', source_path: 'reports/q3.pdf', kind: 'file', content_type: 'application/pdf', size: 3, storage_key: 'k/q3.pdf', files: null, title: 'Q3', access: 'public', invited: null, password_hash: null, access_version: 1, thumbnail_key: null, updated_at: '2026-12-07T09:00:00Z', data_tables: null, stored_on: 'machine', last_visited_on: null, ...extra }) as PublishedEntry

const served = (body: BodyInit | null, init?: ResponseInit) => ({ state: 'ok', response: new Response(body, init) })

const open = (path: string[], headers: Record<string, string> = {}) => GET(new Request(`https://demo.rerun.site/${path.join('/')}`, { headers: { host: 'demo.rerun.site', ...headers } }), { params: Promise.resolve({ slug: 'demo', path }) })

beforeEach(() => {
    vi.stubEnv('PUBLISH_HOST', 'rerun.site')
    published.entry = entry()
    source.readForVisitor.mockReset().mockImplementation(async () => served(new Uint8Array([1, 2, 3]), { headers: { 'Content-Type': 'text/html', 'Content-Length': '3' } }))
    source.readInPassing.mockReset().mockResolvedValue(null)
})

describe('a published file', () => {
    it('is passed on as it comes, under the type the hub gives it', async () => {
        const response = await open([])

        expect(response.status).toBe(200)
        expect(response.headers.get('Content-Type')).toBe('application/pdf')
        expect(response.headers.get('Cache-Control')).toBe('public, max-age=300')
        expect(response.headers.get('Content-Length')).toBe('3')
        expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]))
    })

    it('comes down the same way as a download, under its own name', async () => {
        const response = await GET(new Request('https://demo.rerun.site/__rerun/raw?download', { headers: { host: 'demo.rerun.site' } }), { params: Promise.resolve({ slug: 'demo', path: ['__rerun', 'raw'] }) })

        expect(response.status).toBe(200)
        expect(response.headers.get('Content-Disposition')).toContain('filename="q3.pdf"')
        expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]))
    })

    it('answers 404 when nothing is left to serve', async () => {
        source.readForVisitor.mockResolvedValue({ state: 'unavailable' })

        expect((await open([])).status).toBe(404)
    })

    it('stays closed to a visitor who may not open the link, before its machine is asked anything', async () => {
        published.entry = entry({ access: 'workspace' })

        expect((await open([])).status).toBe(404)
        expect(source.readForVisitor).not.toHaveBeenCalled()
    })
})

describe('a video', () => {
    beforeEach(() => {
        published.entry = entry({ source_path: 'videos/launch.mp4', content_type: 'video/mp4' })
    })

    it('gives a player the byte range it asks for', async () => {
        source.readForVisitor.mockResolvedValue(served(new Uint8Array([1, 2]), { status: 206, headers: { 'Content-Range': 'bytes 0-1/1000', 'Content-Length': '2' } }))

        const response = await open(['__rerun', 'raw'], { range: 'bytes=0-1' })

        expect(source.readForVisitor).toHaveBeenCalledWith(published.entry, 'k/q3.pdf', 'bytes=0-1')
        expect(response.status).toBe(206)
        expect(response.headers.get('Content-Range')).toBe('bytes 0-1/1000')
        expect(response.headers.get('Accept-Ranges')).toBe('bytes')
    })

    it('says so when the range is past its end', async () => {
        source.readForVisitor.mockResolvedValue(served(null, { status: 416, headers: { 'Content-Range': 'bytes */1000' } }))

        const response = await open(['__rerun', 'raw'], { range: 'bytes=5000-' })

        expect(response.status).toBe(416)
        expect(response.headers.get('Content-Range')).toBe('bytes */1000')
    })
})

// The machine that holds the files is restarting, waking up, or gone with its workspace.
describe('a page whose files are out of reach', () => {
    beforeEach(() => {
        published.entry = entry({ kind: 'site', content_type: 'text/html', storage_key: 'demo/1', files: ['index.html', 'app.js'] })
        source.readForVisitor.mockResolvedValue({ state: 'waiting' })
    })

    it('waits at its own address, and asks again on its own', async () => {
        const response = await open([])

        expect(response.status).toBe(503)
        expect(response.headers.get('Location')).toBeNull()
        expect(response.headers.get('Retry-After')).toBe('3')
        const page = await response.text()
        expect(page).toContain('<meta http-equiv="refresh" content="3">')
        expect(page).toContain('src="/__rerun/waiting"')
    })

    it('stops asking once there is nothing to wait for', async () => {
        source.readForVisitor.mockResolvedValue({ state: 'unavailable' })
        const response = await open([])

        expect(response.status).toBe(404)
        const page = await response.text()
        expect(page).not.toContain('http-equiv="refresh"')
        expect(page).toContain('src="/__rerun/unavailable"')
    })

    it('tells a script of the page to come back, without a page in its place', async () => {
        const response = await open(['app.js'], { 'sec-fetch-dest': 'script' })

        expect(response.status).toBe(503)
        expect(response.headers.get('Retry-After')).toBe('3')
        expect(await response.text()).toBe('waiting')
    })

    it('shows the page to who opens one of its files in a tab', async () => {
        const response = await open(['app.js'], { 'sec-fetch-dest': 'document' })

        expect(response.status).toBe(503)
        expect(await response.text()).toContain('src="/__rerun/waiting"')
    })

    it('keeps a protected page to the frames of the app', async () => {
        vi.stubEnv('PUBLISHED_ACCESS_SECRET', 'test-secret')
        published.entry = entry({ access: 'password', kind: 'page', content_type: 'text/html' })
        const response = await open([], { cookie: `__Host-rr_access=${mintAccessCookie({ slug: 'demo', v: 1, grant: 'password', sub: 'password' })}` })

        expect(response.headers.get('content-security-policy')).toMatch(/^frame-ancestors 'self' /)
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
        source.readForVisitor.mockImplementation(async () => served('<p>Orders</p>'))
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
        expect(source.readForVisitor).not.toHaveBeenCalled()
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
