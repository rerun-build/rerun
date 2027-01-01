import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { APP_GATED_PATHS, isGatedPath } from '@rerun/contracts'
import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/supabase/middleware', () => ({ updateSession: vi.fn() }))

const { config } = await import('@/proxy')

const APP = join(__dirname, '..')

// Routes left out of the proxy that never act for a signed-in browser: their caller proves who it is
// some other way, and the route reads no session.
const SESSIONLESS: Record<string, string> = {
    '/api/llm/': 'the boxes call it with their engine key',
    '/api/t/': 'a public trigger, keyed by the token in its path',
    '/api/public/': 'asked by the landing from another origin, without a cookie',
    '/api/edge/': 'asked by the edge with a key of its own',
    '/api/host-metrics': 'the hosts push their samples with a bearer token',
    '/r/': 'the affiliate beacons, proxied as they are',
    // Out of the proxy once their last segment ends like an image, which the matcher leaves out.
    '/api/organization/v1/path': 'an organization calls it with its rko_ key',
    '/api/mcp/account/key': 'keyed by the import key in its path',
    '/api/mcp/apps/slug': 'the boxes call it with their engine token',
    '/api/mcp/composio/slug': 'the boxes call it with their engine token',
    '/api/mcp/managed/provider': 'the boxes call it with their engine token',
    '/api/webhooks/slack/connectionId': 'Slack signs what it posts with the connection’s signing secret',
    '/api/webhooks/teams/connectionId': 'Microsoft signs what it posts for the bot of the connection',
    '/api/webhooks/telegram/connectionId': 'Telegram posts with the secret of the connection',
    '/published-site/slug/path': 'answers on a published host only, and reads no session there',
}

const WRITE_EXPORT = /export\s+(?:async\s+function|const)\s+(?:POST|PUT|PATCH|DELETE)\b|export\s*\{[^}]*\bas\s+(?:POST|PUT|PATCH|DELETE)\b/

function routeFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
        const path = join(dir, entry.name)
        if (entry.isDirectory()) return routeFiles(path)
        return entry.name === 'route.ts' ? [path] : []
    })
}

const DYNAMIC_SEGMENT = /^\[\[?(?:\.\.\.)?([^\]]+)\]?\]$/

function urlPath(file: string): { path: string; dynamicTail: boolean } {
    const segments = relative(APP, file)
        .split(sep)
        .slice(0, -1)
        .filter(segment => !/^\(.*\)$/.test(segment))
    return { path: `/${segments.map(segment => segment.replace(DYNAMIC_SEGMENT, '$1')).join('/')}`, dynamicTail: DYNAMIC_SEGMENT.test(segments.at(-1) ?? '') }
}

const writeRoutes = routeFiles(APP)
    .map(file => ({ file: relative(APP, file), ...urlPath(file), source: readFileSync(file, 'utf8') }))
    .filter(route => WRITE_EXPORT.test(route.source))

const proxyMatches = (path: string) => unstable_doesMiddlewareMatch({ config, url: `https://app.rerun.build${path}` })

// The proxy guards a route only when every request to it goes through: a last segment of the caller's
// choosing can end like an image, and the labs' gate answers before the guard.
const guardedByProxy = ({ path, dynamicTail }: { path: string; dynamicTail: boolean }) =>
    proxyMatches(path) && (!dynamicTail || proxyMatches(`${path}.png`)) && !isGatedPath(path, APP_GATED_PATHS)

const sessionlessReason = (path: string) => Object.entries(SESSIONLESS).find(([prefix]) => path.startsWith(prefix))?.[1]

describe('routes that write', () => {
    it('finds the routes it guards', () => {
        expect(writeRoutes.length).toBeGreaterThan(100)
        expect(writeRoutes.map(route => route.path)).toEqual(expect.arrayContaining(['/api/chat', '/api/v1/members/invites', '/api/files/stream']))
    })

    it('counts only on entry points that do check: the proxy and apiRoute() both call sessionOriginRefusal()', () => {
        for (const entry of ['proxy.ts', 'app/api/v1/_lib/api-route.ts']) {
            expect(readFileSync(join(APP, '..', entry), 'utf8'), entry).toMatch(/\bsessionOriginRefusal\(/)
        }
    })

    it('counts on the proxy only for the paths every request to them goes through', () => {
        expect(guardedByProxy({ path: '/api/chat', dynamicTail: false })).toBe(true)
        expect(guardedByProxy({ path: '/api/agents/id/open-chats', dynamicTail: false })).toBe(true)
        expect(guardedByProxy({ path: '/api/agents/id', dynamicTail: true })).toBe(false)
        expect(guardedByProxy({ path: '/render/lab/run', dynamicTail: false })).toBe(false)
    })

    it('all check where a session request comes from: through the proxy, apiRoute(), or sessionOriginRefusal()', () => {
        const unguarded = writeRoutes
            .filter(route => !guardedByProxy(route))
            .filter(route => !route.source.includes('apiRoute(') && !route.source.includes('sessionOriginRefusal('))
            .filter(route => !sessionlessReason(route.path))
            .map(route => route.file)

        expect(unguarded).toEqual([])
    })

    it('left out as sessionless read no session', () => {
        const readingSession = writeRoutes.filter(route => sessionlessReason(route.path) && /@\/supabase\/server\b/.test(route.source)).map(route => route.file)

        expect(readingSession).toEqual([])
    })
})
