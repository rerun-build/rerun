import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeSupabase } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'
import { mintAccessCookie } from './access-ticket'
import { accessCookieHeader, clearAccessCookieHeaders, mayOpenWithCookies, safeNextPath, siteFileExists } from './gate'

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))

const SLUG = 'weekly-kpis-p8d2hs0qva'
const WORKSPACE_ID = 7

let members: { user_id: string; workspace_id: number }[]
beforeEach(() => {
    members = [{ user_id: 'someone', workspace_id: WORKSPACE_ID }]
    withServiceRole(
        fakeSupabase((table, calls) => {
            if (table !== 'workspace_members') return undefined
            const asked = Object.fromEntries(calls.filter(call => call.method === 'eq').map(call => call.args as [string, unknown]))
            return { data: members.find(member => member.user_id === asked.user_id && member.workspace_id === asked.workspace_id) ?? null }
        }),
    )
})

function cookieFor(grant: 'member' | 'password' | 'invite' | 'shot', v = 3, slug = SLUG): string {
    return mintAccessCookie({ slug, v, grant, sub: 'someone' })
}

// The cookie a request carries, as the gate reads it on a secure host.
function mayOpen(link: { slug: string; access: 'public' | 'workspace' | 'password' | 'invited'; access_version: number; workspace_id: number }, cookie: string | null): Promise<boolean> {
    return mayOpenWithCookies(link, cookie === null ? null : `__Host-rr_access=${cookie}`, true)
}

describe('mayOpen', () => {
    beforeEach(() => vi.stubEnv('PUBLISHED_ACCESS_SECRET', 'test-secret'))
    afterEach(() => vi.unstubAllEnvs())

    const link = (access: 'public' | 'workspace' | 'password' | 'invited') => ({ slug: SLUG, access, access_version: 3, workspace_id: WORKSPACE_ID })

    it('opens a public link to anyone', async () => {
        expect(await mayOpen(link('public'), null)).toBe(true)
    })

    it('keeps every other link shut without a cookie', async () => {
        expect(await mayOpen(link('workspace'), null)).toBe(false)
        expect(await mayOpen(link('password'), null)).toBe(false)
        expect(await mayOpen(link('invited'), null)).toBe(false)
    })

    it('opens any link to a member', async () => {
        for (const access of ['workspace', 'password', 'invited'] as const) expect(await mayOpen(link(access), cookieFor('member'))).toBe(true)
    })

    it('stops opening to someone who is not a member any more, whatever the link, and to a member of another workspace', async () => {
        const cookie = cookieFor('member')
        expect(await mayOpen(link('workspace'), cookie)).toBe(true)
        members = []
        for (const access of ['workspace', 'password', 'invited'] as const) expect(await mayOpen(link(access), cookie)).toBe(false)
        members = [{ user_id: 'someone', workspace_id: 8 }]
        expect(await mayOpen(link('workspace'), cookie)).toBe(false)
    })

    it('asks nothing of the members for a password, an invitation or the capture of the page', async () => {
        members = []
        expect(await mayOpen(link('password'), cookieFor('password'))).toBe(true)
        expect(await mayOpen(link('invited'), cookieFor('invite'))).toBe(true)
        expect(await mayOpen(link('workspace'), cookieFor('shot'))).toBe(true)
    })

    it('only takes the grant of the gate the link has', async () => {
        expect(await mayOpen(link('password'), cookieFor('password'))).toBe(true)
        expect(await mayOpen(link('invited'), cookieFor('password'))).toBe(false)
        expect(await mayOpen(link('workspace'), cookieFor('invite'))).toBe(false)
    })

    it('stops a cookie once the access changed, or on another link', async () => {
        expect(await mayOpen(link('password'), cookieFor('password', 2))).toBe(false)
        expect(await mayOpen(link('password'), cookieFor('password', 3, 'other-slug-k3m9xqw7pt'))).toBe(false)
    })

    it('reads back the cookie it sets', async () => {
        const header = accessCookieHeader({ slug: SLUG, access_version: 3 }, 'password', 'password', true, 60)
        expect(header).toContain('__Host-rr_access=')
        expect(header).toContain('HttpOnly')
        expect(header).toContain('Secure')
        const value = header.split(';')[0]
        expect(await mayOpenWithCookies(link('password'), `theme=dark; ${value}`, true)).toBe(true)
    })
})

describe('the cookie of a page shown inside the app', () => {
    beforeEach(() => vi.stubEnv('PUBLISHED_ACCESS_SECRET', 'test-secret'))
    afterEach(() => vi.unstubAllEnvs())

    const link = { slug: SLUG, access: 'workspace' as const, access_version: 3, workspace_id: WORKSPACE_ID }

    it('is partitioned and crosses sites, a tab keeping its Lax cookie', () => {
        const framed = accessCookieHeader(link, 'member', 'someone', true, 60, true)
        expect(framed).toContain('__Host-rr_access=')
        expect(framed).toContain('SameSite=None')
        expect(framed).toContain('Partitioned')
        expect(framed).toContain('Secure')
        expect(accessCookieHeader(link, 'member', 'someone', true, 60)).toContain('SameSite=Lax')
        // A dev host is a secure context: it keeps its plain name but takes the partitioned cookie.
        expect(accessCookieHeader(link, 'member', 'someone', false, 60, true)).toMatch(/^rr_access=.*SameSite=None; Secure; Partitioned$/)
    })

    it('opens the page whichever of the two cookies is valid', async () => {
        const stale = `__Host-rr_access=${cookieFor('member', 2)}`
        const fresh = `__Host-rr_access=${cookieFor('member')}`
        expect(await mayOpenWithCookies(link, `${stale}; ${fresh}`, true)).toBe(true)
        expect(await mayOpenWithCookies(link, stale, true)).toBe(false)
        expect(await mayOpenWithCookies({ ...link, access: 'public' }, null, true)).toBe(true)
    })

    it('signs out of both', () => {
        const [plain, framed] = clearAccessCookieHeaders(true)
        expect(plain).toContain('SameSite=Lax')
        expect(framed).toContain('Partitioned')
    })
})

describe('safeNextPath', () => {
    it('keeps a path of the same host', () => {
        expect(safeNextPath('/about?x=1')).toBe('/about?x=1')
    })

    it('never leads off the host nor into the reserved paths', () => {
        expect(safeNextPath('https://evil.com')).toBe('/')
        expect(safeNextPath('//evil.com')).toBe('/')
        expect(safeNextPath('/\\evil.com')).toBe('/')
        expect(safeNextPath('/__rerun/logout')).toBe('/')
        expect(safeNextPath(null)).toBe('/')
    })
})

describe('siteFileExists', () => {
    it('answers for the files of a site only', () => {
        const site = { kind: 'site', files: ['index.html', '_next/static/app.js'] }
        expect(siteFileExists(site, '/_next/static/app.js')).toBe(true)
        expect(siteFileExists(site, '/_next/static/other.js')).toBe(false)
        expect(siteFileExists({ kind: 'file', files: null }, '/_next/static/app.js')).toBe(false)
    })
})
