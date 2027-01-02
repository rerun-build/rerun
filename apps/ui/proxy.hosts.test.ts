import { RERUN_BRAND } from '@rerun/contracts'
import { NextRequest, NextResponse } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ updateSession: vi.fn(), organizationOfHost: vi.fn(), organizationOfPagesHost: vi.fn(), pagesHostOfWorkspace: vi.fn(), loadPublished: vi.fn(), pageOfDomainHost: vi.fn(), pageHostsOfWorkspace: vi.fn(), whiteLabelWorkspaces: new Set<number>() }))
vi.mock('@rerun/cloud/page-domains.server', () => ({ pageOfDomainHost: mocks.pageOfDomainHost, pageHostsOfWorkspace: mocks.pageHostsOfWorkspace }))
vi.mock('@/supabase/middleware', () => ({ updateSession: mocks.updateSession }))
vi.mock('@rerun/cloud/organizations', () => ({ ORGANIZATIONS_ENABLED: true }))
vi.mock('@rerun/cloud/organizations.server', () => ({ organizationOfHost: mocks.organizationOfHost, organizationOfPagesHost: mocks.organizationOfPagesHost, pagesHostOfWorkspace: mocks.pagesHostOfWorkspace }))
vi.mock('@/lib/brand/workspace', () => ({ workspaceBrand: async (workspaceId: number) => ({ organizationId: mocks.whiteLabelWorkspaces.has(workspaceId) ? 'org-n' : null }) }))
vi.mock('@/lib/published/gate', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/published/gate')>()), loadPublished: mocks.loadPublished, frameAncestorsPolicy: async () => null }))
vi.mock('@/lib/app-url', () => ({ APP_URL: 'https://app.rerun.build' }))

const { proxy } = await import('./proxy')

const NORDLYS = { brand: { ...RERUN_BRAND, organizationId: 'org-n', name: 'Nordlys' }, organizationId: 'org-n', suspended: false }
const HAVRE = { brand: { ...RERUN_BRAND, organizationId: 'org-h', name: 'Havre' }, organizationId: 'org-h', suspended: true }

const request = (host: string, path = '/', init: { method?: string; headers?: Record<string, string> } = {}) => new NextRequest(`https://${host}${path}`, { method: init.method, headers: { host, 'sec-fetch-dest': 'document', ...init.headers } })

beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('ORGANIZATION_ROOT_DOMAIN', 'rerun.work')
    vi.stubEnv('PUBLISH_HOST', 'rerun.site')
    mocks.updateSession.mockImplementation(async () => NextResponse.next())
    mocks.organizationOfPagesHost.mockResolvedValue(null)
    mocks.pagesHostOfWorkspace.mockResolvedValue(null)
    mocks.pageOfDomainHost.mockResolvedValue(null)
    mocks.pageHostsOfWorkspace.mockResolvedValue(new Map())
    mocks.loadPublished.mockResolvedValue(null)
    mocks.whiteLabelWorkspaces.clear()
    mocks.organizationOfHost.mockImplementation(async (address: { slug?: string; hostname?: string }) => (address.slug === 'nordlys' || address.hostname === 'app.nordlys.no' ? NORDLYS : address.slug === 'havre' ? HAVRE : null))
})
afterEach(() => vi.unstubAllEnvs())

describe('a host that is nobody’s', () => {
    it.each(['stranger.com', 'nobody.rerun.work', 'rerun.work', 'x.y.rerun.work'])('%s answers 404 and never reads a session', async host => {
        const response = await proxy(request(host, '/auth'))
        expect(response.status).toBe(404)
        expect(mocks.updateSession).not.toHaveBeenCalled()
    })

    it('is the forwarded one only under a name no visitor types', async () => {
        expect((await proxy(request('app.rerun.build', '/', { headers: { 'x-forwarded-host': 'stranger.com' } }))).status).not.toBe(404)
        expect((await proxy(request('rerun-ui:3000', '/', { headers: { 'x-forwarded-host': 'stranger.com' } }))).status).toBe(404)
    })
})

describe('an organization’s address', () => {
    it.each(['nordlys.rerun.work', 'app.nordlys.no'])('%s hands its own site to the session, and is not framed by others', async host => {
        const response = await proxy(request(host, '/'))
        expect(mocks.updateSession).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ kind: 'organization', organizationId: 'org-n' }))
        expect(response.headers.get('content-security-policy')).toBe("frame-ancestors 'self'")
    })

    it.each(['/auth/callback', '/auth/desktop', '/i/abc', '/redeem', '/welcome', '/render/lab', '/api/webhooks/linkup'])('has no %s', async path => {
        expect((await proxy(request('nordlys.rerun.work', path))).status).toBe(404)
        expect(mocks.updateSession).not.toHaveBeenCalled()
    })

    it('takes the calls of the Slack coworkers of its clients', async () => {
        const response = await proxy(request('nordlys.rerun.work', '/api/webhooks/slack/conn-1', { method: 'POST' }))
        expect(response.status).not.toBe(404)
        expect(mocks.updateSession).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ kind: 'organization' }))
    })

    it('starts the sign-in of an app connected from the mobile or desktop app', async () => {
        const response = await proxy(request('nordlys.rerun.work', '/api/oauth/mobile/start?t=x'))
        expect(response.status).not.toBe(404)
        expect(mocks.updateSession).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ kind: 'organization' }))
    })

    it('says a page is a page, and only a page', async () => {
        await proxy(request('nordlys.rerun.work', '/', { headers: { 'x-rerun-page': 'forged' } }))
        expect((mocks.updateSession.mock.calls[0][0] as NextRequest).headers.get('x-rerun-page')).toBe('1')
        await proxy(request('nordlys.rerun.work', '/', { method: 'POST', headers: { 'x-rerun-page': 'forged' } }))
        expect((mocks.updateSession.mock.calls[1][0] as NextRequest).headers.get('x-rerun-page')).toBeNull()
        await proxy(request('nordlys.rerun.work', '/api/chat', { headers: { 'x-rerun-page': 'forged' } }))
        expect((mocks.updateSession.mock.calls[2][0] as NextRequest).headers.get('x-rerun-page')).toBeNull()
    })
})

describe('a suspended organization’s address', () => {
    it('shows its page and nothing else, sign-in included', async () => {
        for (const path of ['/', '/auth', '/organization']) {
            const response = await proxy(request('havre.rerun.work', path))
            expect(response.status).toBe(403)
            expect(response.headers.get('x-middleware-rewrite')).toContain('/host-unavailable')
        }
        expect((await proxy(request('havre.rerun.work', '/api/chat', { method: 'POST' }))).status).toBe(403)
        expect(mocks.updateSession).not.toHaveBeenCalled()
    })
})

describe('Rerun’s own address', () => {
    it.each(['app.rerun.build', 'staging.rerun.build', 'localhost:3050'])('%s is framed by itself alone, without a lookup', async host => {
        const response = await proxy(request(host, '/'))
        expect(response.headers.get('content-security-policy')).toBe("frame-ancestors 'self'")
        expect(mocks.organizationOfHost).not.toHaveBeenCalled()
        expect(mocks.updateSession).toHaveBeenCalledWith(expect.anything(), { kind: 'rerun' })
    })

    it('lets the portals a self-hosted install names frame it, and nothing that is not an origin', async () => {
        vi.stubEnv('RERUN_FRAME_ANCESTORS', 'https://intranet.example.com/home, javascript:alert(1) not-a-url http://portal.local:8080')
        const response = await proxy(request('app.rerun.build', '/settings'))
        expect(response.headers.get('content-security-policy')).toBe("frame-ancestors 'self' https://intranet.example.com http://portal.local:8080")
    })

    it('sets no frame rule on the API', async () => {
        expect((await proxy(request('app.rerun.build', '/api/chat', { method: 'POST' }))).headers.get('content-security-policy')).toBeNull()
    })

    it('marks no page where organizations have no address', async () => {
        vi.stubEnv('ORGANIZATION_ROOT_DOMAIN', '')
        await proxy(request('nordlys.rerun.work', '/', { headers: { 'x-rerun-page': 'forged' } }))
        expect((mocks.updateSession.mock.calls[0][0] as NextRequest).headers.get('x-rerun-page')).toBe('forged')
        expect(mocks.organizationOfHost).not.toHaveBeenCalled()
    })

    it('fails closed when the organization of a host cannot be read', async () => {
        mocks.organizationOfHost.mockRejectedValue(new Error('down'))
        await expect(proxy(request('nordlys.rerun.work', '/'))).rejects.toThrow('down')
    })
})

describe('the public demos', () => {
    it.each(['/demo/app', '/demo/console', '/demo/console/steps', '/demo/console/preview/app'])('%s are framed by rerun.build and read no session', async path => {
        const response = await proxy(request('app.rerun.build', path))
        expect(response.status).toBe(200)
        expect(response.headers.get('content-security-policy')).toBe("frame-ancestors 'self' https://rerun.build http://localhost:*")
        expect(response.headers.get('x-robots-tag')).toBe('noindex, nofollow')
        expect(mocks.updateSession).not.toHaveBeenCalled()
    })

    it('are framed by no local port in production', async () => {
        vi.stubEnv('NODE_ENV', 'production')
        expect((await proxy(request('app.rerun.build', '/demo/app'))).headers.get('content-security-policy')).toBe("frame-ancestors 'self' https://rerun.build")
    })

    it('open before the staging password', async () => {
        vi.stubEnv('STAGING_PASSWORD', 'secret')
        expect((await proxy(request('staging.rerun.build', '/demo/console'))).status).toBe(200)
        expect((await proxy(request('staging.rerun.build', '/'))).status).toBe(401)
    })

    it('send a post the usual way, its session read', async () => {
        await proxy(request('app.rerun.build', '/demo/app', { method: 'POST', headers: { 'next-action': 'abc' } }))
        expect(mocks.updateSession).toHaveBeenCalled()
    })

    it('do not exist on an organization’s address', async () => {
        expect((await proxy(request('nordlys.rerun.work', '/demo/app'))).status).toBe(404)
    })
})

describe('the former root of the organizations', () => {
    beforeEach(() => {
        vi.stubEnv('ORGANIZATION_ROOT_DOMAIN', 'teamhq.cloud')
        vi.stubEnv('ORGANIZATION_LEGACY_ROOT_DOMAINS', 'rerun.work')
    })

    it('sends an organization’s former address on for good, path and query kept', async () => {
        const response = await proxy(request('nordlys.rerun.work', '/i/abc?next=%2Fchat'))
        expect(response.status).toBe(308)
        expect(response.headers.get('location')).toBe('https://nordlys.teamhq.cloud/i/abc?next=%2Fchat')
        expect(mocks.updateSession).not.toHaveBeenCalled()
    })

    it('knows no former address of an organization that does not exist', async () => {
        expect((await proxy(request('nobody.rerun.work', '/'))).status).toBe(404)
    })
})

describe('a published page asked off its own host', () => {
    const SLUG = 'q1-report-k3m9xqw7pt'
    const entry = (workspaceId: number) => ({ slug: SLUG, workspace_id: workspaceId, access: 'public', kind: 'site', content_type: 'text/html', files: [], access_version: 1 })

    beforeEach(() => vi.stubEnv('WHITE_LABEL_PUBLISH_HOST', 'sharedpage.space'))

    it('moves a white label page from Rerun’s host to the shared white label one', async () => {
        mocks.whiteLabelWorkspaces.add(7)
        mocks.loadPublished.mockResolvedValue(entry(7))
        const response = await proxy(request(`${SLUG}.rerun.site`, '/deck/2?x=1'))
        expect(response.status).toBe(308)
        expect(response.headers.get('location')).toBe(`https://${SLUG}.sharedpage.space/deck/2?x=1`)
    })

    it('moves it again to the agency’s pages domain once proven', async () => {
        mocks.whiteLabelWorkspaces.add(7)
        mocks.pagesHostOfWorkspace.mockResolvedValue('pages.acme.com')
        mocks.loadPublished.mockResolvedValue(entry(7))
        expect((await proxy(request(`${SLUG}.sharedpage.space`, '/'))).headers.get('location')).toBe(`https://${SLUG}.pages.acme.com/`)
    })

    it.each(['wow.senna.rocks', 'acme-pages.co.uk'])('opens on an agency’s pages domain named %s, images included', async parent => {
        mocks.whiteLabelWorkspaces.add(7)
        mocks.pagesHostOfWorkspace.mockResolvedValue(parent)
        mocks.organizationOfPagesHost.mockResolvedValue({ organizationId: 'org-n', slug: SLUG })
        mocks.loadPublished.mockResolvedValue(entry(7))
        for (const path of ['/', '/logo.png', '/favicon.ico']) {
            const response = await proxy(request(`${SLUG}.${parent}`, path, { headers: { 'x-rerun-edge': '1' } }))
            expect(response.status).toBe(200)
            expect(response.headers.get('x-middleware-rewrite')).toBe(`https://${SLUG}.${parent}/published-site/${SLUG}${path === '/' ? '' : path}`)
        }
        expect(mocks.updateSession).not.toHaveBeenCalled()
    })

    it('does not exist on another agency’s pages domain', async () => {
        mocks.organizationOfPagesHost.mockResolvedValue({ organizationId: 'org-h', slug: SLUG })
        mocks.loadPublished.mockResolvedValue(entry(8))
        const response = await proxy(request(`${SLUG}.pages.havre.io`, '/'))
        expect(response.status).toBe(404)
        expect(response.headers.get('x-middleware-rewrite')).toContain('/published-gate/')
    })

    it('opens where it belongs', async () => {
        mocks.loadPublished.mockResolvedValue(entry(8))
        const response = await proxy(request(`${SLUG}.rerun.site`, '/'))
        expect(response.status).toBe(200)
        expect(response.headers.get('x-middleware-rewrite')).toContain(`/published-site/${SLUG}`)
    })
})

describe('a published page on a domain of its own', () => {
    const SLUG = 'portal-k3m9xqw7pt'
    const HOST = 'portal.acme.com'
    const entry = { slug: SLUG, workspace_id: 7, access: 'public', kind: 'site', content_type: 'text/html', files: [], access_version: 1 }

    beforeEach(() => {
        mocks.loadPublished.mockResolvedValue(entry)
        mocks.pageOfDomainHost.mockImplementation(async (hostname: string) => (hostname === HOST ? { slug: SLUG, workspaceId: 7 } : null))
        mocks.pageHostsOfWorkspace.mockResolvedValue(new Map([[SLUG, HOST]]))
    })

    it('opens there, without a session, images included', async () => {
        for (const path of ['/', '/logo.png']) {
            const response = await proxy(request(HOST, path, { headers: { 'x-rerun-edge': '1' } }))
            expect(response.status).toBe(200)
            expect(response.headers.get('x-middleware-rewrite')).toBe(`https://${HOST}/published-site/${SLUG}${path === '/' ? '' : path}`)
        }
        expect(mocks.updateSession).not.toHaveBeenCalled()
    })

    it('moves there from its shared address, for now: a browser keeps a 308 for good', async () => {
        const response = await proxy(request(`${SLUG}.rerun.site`, '/deck?x=1'))
        expect(response.status).toBe(307)
        expect(response.headers.get('location')).toBe(`https://${HOST}/deck?x=1`)
    })

    it('moves there from its agency’s pages domain too', async () => {
        mocks.pagesHostOfWorkspace.mockResolvedValue('pages.nordlys.no')
        mocks.organizationOfPagesHost.mockResolvedValue({ organizationId: 'org-n', slug: SLUG })
        expect((await proxy(request(`${SLUG}.pages.nordlys.no`, '/'))).headers.get('location')).toBe(`https://${HOST}/`)
    })

    it('goes back to its shared address once the domain stops pointing here', async () => {
        mocks.pageHostsOfWorkspace.mockResolvedValue(new Map())
        const response = await proxy(request(`${SLUG}.rerun.site`, '/'))
        expect(response.status).toBe(200)
        const back = await proxy(request(HOST, '/'))
        expect(back.status).toBe(307)
        expect(back.headers.get('location')).toBe(`https://${SLUG}.rerun.site/`)
    })

    it('is nobody’s once disconnected', async () => {
        mocks.pageOfDomainHost.mockResolvedValue(null)
        expect((await proxy(request(HOST, '/'))).status).toBe(404)
    })
})

describe('a request the edge marks, on an organization’s address', () => {
    const edge = { headers: { 'x-rerun-edge': '1' } }

    it.each(['/p/report-x1y2z3w4v5', '/rewind/abc', '/c/k7f3q2', '/desktop-view', '/terminal-view', '/logo.png', '/_next/static/chunk.js'])('goes on to %s untouched, as without the mark', async path => {
        const response = await proxy(request('nordlys.rerun.work', path, edge))
        expect(response.headers.get('x-middleware-next')).toBe('1')
        expect(mocks.updateSession).not.toHaveBeenCalled()
    })

    it('reads the session of the app’s own pages, and keeps the labs closed', async () => {
        await proxy(request('nordlys.rerun.work', '/', edge))
        expect(mocks.updateSession).toHaveBeenCalledTimes(1)
        expect((await proxy(request('nordlys.rerun.work', '/render/lab/x', edge))).status).toBe(404)
        vi.stubEnv('NODE_ENV', 'production')
        vi.stubEnv('BRAND_GATE_TOKEN', 'secret')
        expect((await proxy(request('app.rerun.build', '/render/lab/x', edge))).status).toBe(404)
    })
})

// What the page of a link frames while the machine that holds its files is away, or gone.
describe('the screens of a page out of reach', () => {
    const PAGE = { slug: 'demo-k3m9', workspace_id: 7, access: 'public', kind: 'site', files: ['index.html'], content_type: 'text/html' }

    it.each([['waiting', 503], ['unavailable', 404]])('/__rerun/%s is the gate, under %i', async (state, status) => {
        mocks.loadPublished.mockResolvedValue(PAGE)
        const response = await proxy(request('demo-k3m9.rerun.site', `/__rerun/${state}`))

        expect(response.status).toBe(status)
        const rewritten = new URL(response.headers.get('x-middleware-rewrite')!)
        expect(rewritten.pathname).toBe('/published-gate/demo-k3m9')
        expect(rewritten.searchParams.get('gate')).toBe(state)
    })
})
