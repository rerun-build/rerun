import { beforeEach, describe, expect, it, vi } from 'vitest'

import { GET } from './route'

const mocks = vi.hoisted(() => ({ entry: null as unknown, origin: null as string | null, readForVisitor: vi.fn() }))
vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }))
vi.mock('@/lib/published/gate', () => ({ loadPublished: async () => mocks.entry }))
vi.mock('@/lib/published/origin', () => ({ publishedOriginOf: async () => mocks.origin }))
vi.mock('@/lib/published/source', () => ({ readForVisitor: mocks.readForVisitor }))
vi.mock('@/supabase/server', () => ({ createClient: async () => ({}) }))
vi.mock('@/lib/auth/two-step/gate', () => ({ readSettledUser: async () => null }))

const entry = (contentType: string, extra: object = {}) => ({ slug: 'demo', kind: 'file', access: 'public', workspace_id: 7, source_path: 'reports/q3', storage_key: 'demo/1/0', content_type: contentType, ...extra })
const open = () => GET(new Request('https://hub.test/p/demo'), { params: Promise.resolve({ slug: 'demo' }) })

beforeEach(() => {
    mocks.origin = null
    mocks.readForVisitor.mockReset().mockImplementation(async () => ({ state: 'ok', response: new Response('bytes') }))
})

// Without a publish host, the link opens on the app's own origin.
describe('GET /p/<slug>', () => {
    it('leads to the link’s own host where there is one', async () => {
        mocks.entry = entry('application/pdf')
        mocks.origin = 'https://demo.rerun.site'

        const response = await open()

        expect(response.status).toBe(302)
        expect(response.headers.get('Location')).toBe('https://demo.rerun.site/')
        expect(mocks.readForVisitor).not.toHaveBeenCalled()
    })

    it('passes a public file on', async () => {
        mocks.entry = entry('image/png')
        const response = await open()

        expect(response.status).toBe(200)
        expect(response.headers.get('Content-Type')).toBe('image/png')
        expect(await response.text()).toBe('bytes')
    })

    it.each(['text/html', 'image/svg+xml'])('never runs a coworker’s %s on the origin of the app', async contentType => {
        mocks.entry = entry(contentType)
        const response = await open()

        expect(response.headers.get('Content-Type')).toBe('application/octet-stream')
        expect(response.headers.get('Content-Disposition')).toContain('attachment')
        expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff')
    })

    it('keeps the file of a workspace from who is not one of its members, before its machine is asked', async () => {
        mocks.entry = entry('image/png', { access: 'workspace' })

        expect((await open()).status).toBe(404)
        expect(mocks.readForVisitor).not.toHaveBeenCalled()
    })

    it('says when to come back while the machine is away', async () => {
        mocks.entry = entry('image/png')
        mocks.readForVisitor.mockResolvedValue({ state: 'waiting' })
        const response = await open()

        expect(response.status).toBe(503)
        expect(response.headers.get('Retry-After')).toBe('3')
        expect(response.headers.get('Refresh')).toBe('3')
    })
})
