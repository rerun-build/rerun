import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'
import { runTool } from '../__fixtures__/run-tool.js'

// browser_navigate: how a browser is launched, what it may reach, and the breaker that closes a host.

const fakes = await vi.hoisted(async () => (await import('./__fixtures__/fake-chromium.js')).createBrowserFakes())
const { pw, dns, memory } = fakes
vi.mock('node:dns/promises', async () => (await import('./__fixtures__/fake-chromium.js')).dnsMock(fakes.dns))
vi.mock('../virtual-display.js', async () => (await import('./__fixtures__/fake-chromium.js')).virtualDisplayMock(fakes.pw))
vi.mock('../../desktop/session.js', async () => (await import('./__fixtures__/fake-chromium.js')).desktopSessionMock(fakes.pw))
vi.mock('../../desktop/takeover.js', async () => (await import('./__fixtures__/fake-chromium.js')).takeoverMock(fakes.pw))
vi.mock('patchright', async () => (await import('./__fixtures__/fake-chromium.js')).patchrightMock(fakes.pw))
vi.mock('../../runtime/resources/monitor.js', async () => (await import('./__fixtures__/fake-chromium.js')).monitorMock(fakes.memory))

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-browser-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_PORT = '3000'

const { beforeEach, describe, expect, it } = await import('vitest')
const { showing, decide, resetBrowserFakes } = await import('./__fixtures__/fake-chromium.js')
const { agentId, ctxWith, navigate } = await import('./__fixtures__/browser-calls.js')
const { BLOCKED_SOURCE_PREFIX } = await import('../host-breaker.js')
const { browserProfileDir } = await import('../../config/paths.js')
const { browserTools, launchContext, MEMORY_FULL_BROWSER, publicRequestsOnly } = await import('./browser.js')

const verdict = (url: string, resourceType: string): Promise<string> => decide(pw.routeHandler!, url, resourceType)

beforeEach(() => resetBrowserFakes(fakes))

describe('browser_navigate', () => {
    it('returns the status, the url and the visible text with blank runs collapsed', async () => {
        pw.page.views = showing('  Title   \n\n  Body line  \n  ')
        expect(await navigate(ctxWith(), { url: 'https://example.com/page' })).toBe('[200] https://example.com/page\n\nTitle\n  Body line')
        expect(pw.gotos).toEqual([{ url: 'https://example.com/page', options: { waitUntil: 'domcontentloaded', timeout: 30_000 } }])
        expect(pw.closes).toBe(1)
    })

    it('opens the agent profile so cookies outlive the call, and drops its caches afterwards', async () => {
        const profile = browserProfileDir(agentId)
        mkdirSync(resolve(profile, 'Default/Cache'), { recursive: true })
        writeFileSync(resolve(profile, 'Default/Cookies'), 'session')
        await navigate(ctxWith(), { url: 'https://example.com/' })
        expect(pw.launches[0].dir).toBe(profile)
        expect(existsSync(resolve(profile, 'Default/Cookies'))).toBe(true)
        expect(existsSync(resolve(profile, 'Default/Cache'))).toBe(false)
    })

    it('runs windowed on the display of its own agent, held for the length of the call', async () => {
        pw.display = ':7'
        await navigate(ctxWith('other-agent'), { url: 'https://example.com/' })
        expect(pw.launches[0].options).toMatchObject({ channel: 'chromium', headless: false, env: { DISPLAY: ':7' } })
        expect(pw.displayHolds).toEqual(['other-agent'])
        expect(pw.displayReleases).toBe(1)
    })

    it('releases the display when the navigation fails', async () => {
        pw.page.gotoError = 'net::ERR_NAME_NOT_RESOLVED'
        await navigate(ctxWith(), { url: 'https://example.com/' })
        expect(pw.displayReleases).toBe(1)
    })

    it('opens no new browser while the memory of the machine is full, and says what to do instead', async () => {
        memory.full = true
        try {
            expect(await navigate(ctxWith(), { url: 'https://example.com/' })).toBe(MEMORY_FULL_BROWSER)
            expect(pw.launches).toHaveLength(0)
        } finally {
            memory.full = false
        }
    })

    it('falls back to headless without a display', async () => {
        await navigate(ctxWith(), { url: 'https://example.com/' })
        expect(pw.launches[0].options).toMatchObject({ channel: 'chromium', headless: true })
        expect(pw.launches[0].options.env).not.toHaveProperty('DISPLAY')
        // The resource monitor reads whose browser holds the memory from its environment.
        expect(pw.launches[0].options.env).toMatchObject({ RERUN_AGENT_ID: expect.any(String) })
    })

    it('blocks images, media and fonts unless a screenshot is wanted', async () => {
        await navigate(ctxWith(), { url: 'https://example.com/' })
        expect(pw.routes).toBe(1)
        expect(await verdict('https://example.com/logo.png', 'image')).toBe('abort')
        expect(await verdict('https://example.com/app.js', 'script')).toBe('continue')
        await navigate(ctxWith(), { url: 'https://example.com/', screenshotPath: 'shot.png' })
        expect(pw.routes).toBe(2)
        expect(await verdict('https://example.com/logo.png', 'image')).toBe('continue')
    })

    it.each(['file:///etc/passwd', 'ftp://example.com/x', 'javascript:alert(1)'])('refuses %s in its schema, so the model is told before anything runs', url => {
        const schema = (browserTools(ctxWith()).browser_navigate as any).inputSchema
        const result = schema.safeParse({ url, timeoutMs: 1000 })
        expect(result.success).toBe(false)
        expect(JSON.stringify(result.error?.issues)).toContain('only http and https URLs are accepted; to open a file of your workspace, give its workspace-relative path in path')
        expect(schema.safeParse({ url: 'https://example.com/', timeoutMs: 1000 }).success).toBe(true)
    })

    it.each(['file:///etc/passwd', 'http://10.0.0.5:8765/', 'http://169.254.169.254/latest/meta-data/', 'http://internal.example/admin', 'http://rebound.example:8765/'])('refuses %s before opening a browser, as a result the model reads', async url => {
        const out = await navigate(ctxWith(), { url })
        expect(out).toMatch(/^Navigation refused: .* is not a public host \(.*\), only http and https URLs on public hosts or on this machine \(127\.0\.0\.1, localhost\) are accepted, and the files of your workspace through path\.$/)
        expect(out).not.toContain('failed in this run')
        expect(pw.launches).toEqual([])
        expect(pw.gotos).toEqual([])
        expect(pw.displayHolds).toEqual([])
    })

    it.each(['http://127.0.0.1:8765/', 'http://localhost:8765/', 'http://[::1]:8765/'])('opens %s, an app the coworker runs on its own machine, to check it (RER-518)', async url => {
        pw.page.views = showing('Run report')
        expect(await navigate(ctxWith(), { url })).toBe(`[200] ${url}\n\nRun report`)
        expect(pw.gotos.map(goto => goto.url)).toEqual([url])
    })

    it.each(['http://127.0.0.1:3000/', 'http://localhost:3000/', 'http://[::1]:3000'])('refuses %s, the engine itself, saying it is not the site sought (RER-782)', async url => {
        const out = await navigate(ctxWith(), { url })
        expect(out).toMatch(/^Navigation refused: http:\/\/.*:3000 is the Rerun engine of this machine, not an app nor the site you are looking for: it answers Unauthorized to any browser/)
        expect(out).not.toContain('failed in this run')
        expect(pw.launches).toEqual([])
        expect(pw.gotos).toEqual([])
    })

    it('still blocks the images of an app of the machine unless a screenshot is wanted', async () => {
        const from = 'http://127.0.0.1:8765/'
        await navigate(ctxWith(), { url: from })
        expect(await decide(pw.routeHandler!, 'http://127.0.0.1:8765/logo.png', 'image', { from })).toBe('abort')
        expect(await decide(pw.routeHandler!, 'http://127.0.0.1:8765/app.js', 'script', { from })).toBe('continue')
    })

    describe('requests of the browser', () => {
        it('aborts a request to a private host, a redirect or a sub-frame included, and lets public ones through', async () => {
            await navigate(ctxWith(), { url: 'https://example.com/' })
            expect(await verdict('http://10.0.0.5/latest/meta-data/', 'document')).toBe('abort:blockedbyclient')
            expect(await verdict('http://internal.example/', 'document')).toBe('abort:blockedbyclient')
            expect(await verdict('http://127.0.0.1:8080/frame', 'document')).toBe('abort:blockedbyclient')
            expect(await verdict('https://cdn.example.com/app.js', 'script')).toBe('continue')
        })

        it('aborts any scheme but http and https', async () => {
            await navigate(ctxWith(), { url: 'https://example.com/' })
            expect(await verdict('file:///etc/passwd', 'document')).toBe('abort:blockedbyclient')
            expect(await verdict('ftp://example.com/x', 'other')).toBe('abort:blockedbyclient')
        })

        it('lets the pages of an installed extension load, scripts, styles and fonts included (RER-633)', async () => {
            const handler = publicRequestsOnly({ blockHeavyResources: true })
            const extension = 'chrome-extension://jnakhhjmpmoohbjgfccbccfoifnmbdjd'
            expect(await decide(handler, `${extension}/panel/index.html`, 'document')).toBe('continue')
            expect(await decide(handler, `${extension}/assets/panel.js`, 'script', { from: `${extension}/panel/index.html` })).toBe('continue')
            expect(await decide(handler, `${extension}/assets/brand.woff2`, 'font', { from: `${extension}/panel/index.html` })).toBe('continue')
            expect(dns.lookups).toEqual([])
        })

        it('still judges what the page of an extension asks from the network', async () => {
            const from = 'chrome-extension://abc/options.html'
            expect(await decide(publicRequestsOnly(), 'http://10.0.0.5/', 'fetch', { from })).toBe('abort:blockedbyclient')
            expect(await decide(publicRequestsOnly(), 'https://example.com/api', 'fetch', { from })).toBe('continue')
        })

        it('resolves each hostname once for the life of the browser', async () => {
            await navigate(ctxWith(), { url: 'https://example.com/' })
            dns.lookups.length = 0
            await verdict('https://cdn.example.com/a.js', 'script')
            await verdict('https://cdn.example.com/b.js', 'script')
            await verdict('https://cdn.example.com/c.css', 'stylesheet')
            expect(dns.lookups).toEqual(['cdn.example.com'])
        })

        it('guards a window opened for a person the same way, assets included', async () => {
            await launchContext('some-profile', ':9', { viewport: null })
            expect(pw.routes).toBe(1)
            expect(await verdict('http://192.168.1.1/', 'document')).toBe('abort:blockedbyclient')
            expect(await verdict('https://example.com/logo.png', 'image')).toBe('continue')
        })

        it('is the handler a context gets, usable on its own', async () => {
            const handler = publicRequestsOnly({ blockHeavyResources: true })
            expect(await decide(handler, 'https://example.com/logo.png', 'image')).toBe('abort')
            expect(await decide(handler, 'http://[::1]/', 'document')).toBe('abort:blockedbyclient')
        })
    })

    describe('the browser opens the apps of its own machine', () => {
        const guard = () => publicRequestsOnly()
        const opened = (url: string, from = 'about:blank') => decide(guard(), url, 'document', { navigation: true, from })

        it('opens an app that listens on the loopback of the machine, typed in the address bar (RER-518)', async () => {
            expect(await opened('http://127.0.0.1:8765/')).toBe('continue')
            expect(await opened('http://localhost:8765/')).toBe('continue')
            expect(await opened('http://[::1]:8765/')).toBe('continue')
            expect(await opened('http://127.0.0.1:8765/', 'https://example.com/')).toBe('continue')
        })

        it('never opens the engine, from the address bar, a link or the engine page itself (RER-782)', async () => {
            expect(await opened('http://127.0.0.1:3000/')).toBe('abort:blockedbyclient')
            expect(await opened('http://localhost:3000/agents', 'https://example.com/')).toBe('abort:blockedbyclient')
            expect(await decide(guard(), 'http://127.0.0.1:3000/agents', 'fetch', { from: 'http://127.0.0.1:3000/' })).toBe('abort:blockedbyclient')
            expect(await opened('http://127.0.0.1:8765/')).toBe('continue')
        })

        it('lets that app load its own assets and post its own forms', async () => {
            const from = 'http://127.0.0.1:8765/'
            expect(await decide(guard(), 'http://127.0.0.1:8765/app.js', 'script', { from })).toBe('continue')
            expect(await decide(guard(), 'http://localhost:8765/api/runs', 'fetch', { from, method: 'POST' })).toBe('continue')
            expect(await decide(guard(), 'http://127.0.0.1:8765/runs', 'document', { from, method: 'POST', navigation: true })).toBe('continue')
        })

        it('opens the app in a new tab, whose first request has no frame yet', async () => {
            expect(await decide(guard(), 'http://127.0.0.1:8765/report', 'document', { navigation: true, frameless: true })).toBe('continue')
            expect(await decide(guard(), 'http://127.0.0.1:8765/runs', 'document', { navigation: true, frameless: true, method: 'POST' })).toBe('abort:blockedbyclient')
            expect(await decide(guard(), 'http://127.0.0.1:8765/api', 'fetch', { frameless: true })).toBe('abort:blockedbyclient')
        })

        it('keeps a page from the internet from fetching, loading, framing or posting to the machine', async () => {
            const from = 'https://example.com/'
            expect(await decide(guard(), 'http://127.0.0.1:3000/agents', 'fetch', { from })).toBe('abort:blockedbyclient')
            expect(await decide(guard(), 'http://127.0.0.1:3000/x.js', 'script', { from })).toBe('abort:blockedbyclient')
            expect(await decide(guard(), 'http://127.0.0.1:3000/', 'document', { from, navigation: true, subFrame: true })).toBe('abort:blockedbyclient')
            expect(await decide(guard(), 'http://127.0.0.1:3000/agents', 'document', { from, navigation: true, method: 'POST' })).toBe('abort:blockedbyclient')
        })

        it('refuses a public name that resolves to the machine', async () => {
            expect(await opened('http://rebound.example/')).toBe('abort:blockedbyclient')
        })

        it('keeps every other private network closed', async () => {
            for (const url of ['http://10.0.0.5/', 'http://169.254.169.254/latest/meta-data/', 'http://192.168.1.1/', 'http://172.16.0.1/', 'http://internal.example/']) {
                expect(await opened(url)).toBe('abort:blockedbyclient')
            }
        })
    })

    it('closes a host after three refusals and stops launching a browser for it', async () => {
        pw.page.status = 403
        const ctx = ctxWith()
        expect(await navigate(ctx, { url: 'https://www.blocked.example/a' })).toContain('[attempt 1/3 on blocked.example failed in this run]')
        expect(await navigate(ctx, { url: 'https://blocked.example/b' })).toContain('[attempt 2/3 on blocked.example failed in this run]')
        expect(await navigate(ctx, { url: 'https://blocked.example/c' })).toContain(`${BLOCKED_SOURCE_PREFIX} blocked.example`)
        expect(await navigate(ctx, { url: 'https://blocked.example/d' })).toMatch(new RegExp(`^${BLOCKED_SOURCE_PREFIX} blocked.example`))
        expect(pw.launches).toHaveLength(3)
    })

    it('resets the count once the host answers again', async () => {
        const ctx = ctxWith()
        pw.page.status = 500
        await navigate(ctx, { url: 'https://flaky.example/' })
        await navigate(ctx, { url: 'https://flaky.example/' })
        pw.page.status = 200
        expect(await navigate(ctx, { url: 'https://flaky.example/' })).toBe('[200] https://flaky.example/\n\n')
        pw.page.status = 500
        expect(await navigate(ctx, { url: 'https://flaky.example/' })).toContain('[attempt 1/3 on flaky.example failed in this run]')
    })

    it('keeps its own breaker when the run has none', async () => {
        pw.page.status = 429
        const tools = browserTools({ agent: { id: agentId, config: {} } } as never)
        for (let i = 0; i < 3; i++) await runTool(tools.browser_navigate, { url: 'https://rate.example/', timeoutMs: 1000 }, {})
        expect(await runTool(tools.browser_navigate, { url: 'https://rate.example/', timeoutMs: 1000 }, {})).toMatch(new RegExp(`^${BLOCKED_SOURCE_PREFIX}`))
        expect(pw.launches).toHaveLength(3)
    })
})
