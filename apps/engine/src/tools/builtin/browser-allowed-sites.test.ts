import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'
import type { RunContext } from '../../runtime/context.js'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-browser-sites-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_PORT = '3000'

type FakeFrame = { url: () => string; parentFrame: () => FakeFrame | null }
type FakeRequest = { url: () => string; resourceType: () => string; method: () => string; isNavigationRequest: () => boolean; frame: () => FakeFrame }
type FakeRoute = {
    request: () => FakeRequest
    abort: (code?: string) => Promise<void>
    continue: () => Promise<void>
    fulfill: (response: { status: number; body: string }) => Promise<void>
}
type FakeRouteHandler = (route: FakeRoute) => Promise<void>

// Hosts are made up: internal.* sits on a private network, every other one resolves to a public address.
vi.mock('node:dns/promises', () => ({
    lookup: async (host: string) => [{ address: host.startsWith('internal.') ? '10.0.0.7' : '93.184.216.34', family: 4 }],
}))

type FakeMainFrame = { url: () => string }
const browser = vi.hoisted(() => ({
    launches: 0,
    handler: null as FakeRouteHandler | null,
    joinableAsked: 0,
    // Where a goto ends up, as a server redirect would take it; null fails the load.
    landsOn: null as ((url: string) => string) | null,
    url: 'about:blank',
    gotos: [] as string[],
    textRead: false,
    onNavigated: [] as Array<(frame: FakeMainFrame) => void>,
    onRequest: [] as Array<(request: unknown) => void>,
    mainFrame: null as FakeMainFrame | null,
    page: null as unknown,
}))

vi.mock('../virtual-display.js', () => ({ holdDisplay: async () => ({ display: null, release: () => {} }) }))
vi.mock('../../desktop/takeover.js', () => ({
    joinableBrowser: () => {
        browser.joinableAsked += 1
        return null
    },
    holdOpenBrowser: () => () => {},
}))
vi.mock('../../runtime/resources/monitor.js', () => ({ memoryIsFull: () => false }))
// A browser that launches and takes its guard. Without `landsOn` its loads fail: what those tests read is whether it launched.
vi.mock('patchright', () => ({
    chromium: {
        launchPersistentContext: async () => {
            browser.launches += 1
            const mainFrame = { url: () => browser.url }
            browser.mainFrame = mainFrame
            const page = {
                on: (event: string, listener: (frame: FakeMainFrame) => void) => {
                    if (event === 'framenavigated') browser.onNavigated.push(listener)
                },
                off: () => {},
                url: () => browser.url,
                mainFrame: () => mainFrame,
                goto: async (url: string) => {
                    browser.gotos.push(url)
                    if (!browser.landsOn) throw new Error('not loaded in this test')
                    browser.url = browser.landsOn(url)
                    return { status: () => 200 }
                },
                content: async () => '<html></html>',
                innerText: async () => {
                    browser.textRead = true
                    return 'the text of the page'
                },
                waitForLoadState: async () => {},
                waitForTimeout: async () => {},
                locator: () => ({ or: () => ({ first: () => ({ isVisible: async () => false }) }) }),
                getByRole: () => ({}),
            }
            browser.page = page
            return {
                pages: () => [page],
                newPage: async () => page,
                on: (event: string, listener: (request: unknown) => void) => {
                    if (event === 'request') browser.onRequest.push(listener)
                },
                route: async (_pattern: string, handler: FakeRouteHandler) => {
                    browser.handler = handler
                },
                close: async () => {},
            }
        },
    },
}))
vi.mock('./page-file.js', () => ({ savePage: async () => null }))

const { beforeEach, describe, expect, it } = await import('vitest')
const { HostBreaker } = await import('../host-breaker.js')
const { browserTools, publicRequestsOnly } = await import('./browser.js')

const SITES = ['yorby.ai']
const REFUSAL = 'robinreach.com is not one of the sites this coworker may open (yorby.ai). Ask the person who manages it to add robinreach.com in Settings > Capabilities > Use a browser.'

function ctxHeldTo(browserAllowedSites: string[]): RunContext {
    return { agent: { id: 'held-agent', config: { tools: { browser: true }, kind: 'user', browserAllowedSites } }, sessionId: 's', logger: { warn() {} }, hostBreaker: new HostBreaker() } as unknown as RunContext
}

async function navigate(ctx: RunContext, url: string): Promise<string> {
    const { execute } = browserTools(ctx).browser_navigate
    return String(await execute?.({ url, timeoutMs: 30_000, links: false }, { toolCallId: 'c', messages: [] }))
}

type RequestShape = { navigation?: boolean; from?: string; subFrame?: boolean; frameless?: boolean }

function fakeRequest(url: string, resourceType: string, { navigation = false, from = 'https://yorby.ai/', subFrame = false, frameless = false }: RequestShape): FakeRequest {
    const mainFrame: FakeFrame = { url: () => from, parentFrame: () => null }
    const frame: FakeFrame = subFrame ? { url: () => from, parentFrame: () => mainFrame } : mainFrame
    return {
        url: () => url,
        resourceType: () => resourceType,
        method: () => 'GET',
        isNavigationRequest: () => navigation,
        frame: () => {
            if (frameless) throw new Error('Frame for this navigation request is not available')
            return frame
        },
    }
}

async function decide(handler: unknown, url: string, resourceType: string, shape: RequestShape = {}): Promise<string> {
    let outcome = 'none'
    await (handler as FakeRouteHandler)({
        request: () => fakeRequest(url, resourceType, shape),
        abort: async code => {
            outcome = code ? `abort:${code}` : 'abort'
        },
        continue: async () => {
            outcome = 'continue'
        },
        fulfill: async ({ status, body }) => {
            outcome = `fulfill:${status}:${body.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()}`
        },
    })
    return outcome
}

beforeEach(() => {
    browser.launches = 0
    browser.handler = null
    browser.joinableAsked = 0
    browser.landsOn = null
    browser.url = 'about:blank'
    browser.gotos = []
    browser.textRead = false
    browser.onNavigated = []
    browser.onRequest = []
    browser.page = null
    browser.mainFrame = null
})

describe('browser_navigate of a coworker held to a list of sites (RER-784)', () => {
    it('refuses another site before opening anything, saying why and who can change it', async () => {
        expect(await navigate(ctxHeldTo(SITES), 'https://robinreach.com/stories')).toBe(`Navigation refused: ${REFUSAL}`)
        expect(await navigate(ctxHeldTo(SITES), 'https://evilyorby.ai/')).toMatch(/^Navigation refused: evilyorby\.ai is not one of the sites/)
        expect(browser.launches).toBe(0)
        expect(browser.joinableAsked).toBe(0)
    })

    it('opens the sites of its list, their subdomains, and the apps of its own machine', async () => {
        for (const url of ['https://yorby.ai/', 'https://app.yorby.ai/editor', 'http://127.0.0.1:8765/']) {
            expect(await navigate(ctxHeldTo(SITES), url)).not.toContain('Navigation refused')
        }
        expect(browser.launches).toBe(3)
    })

    it('hands its list to the browser it opens', async () => {
        await navigate(ctxHeldTo(SITES), 'https://yorby.ai/')
        expect(await decide(browser.handler, 'https://robinreach.com/', 'document', { navigation: true })).toBe(`fulfill:403:Site not allowed Site not allowed ${REFUSAL}`)
    })

    it('refuses the page a redirect lands on outside the list, without reading it', async () => {
        browser.landsOn = () => 'https://robinreach.com/'
        expect(await navigate(ctxHeldTo(SITES), 'https://yorby.ai/out?to=robinreach')).toBe(`Navigation refused: ${REFUSAL}`)
        expect(browser.textRead).toBe(false)
    })

    it('reads the page a redirect lands on inside the list', async () => {
        browser.landsOn = () => 'https://app.yorby.ai/home'
        expect(await navigate(ctxHeldTo(SITES), 'https://yorby.ai/')).toContain('the text of the page')
    })

    it('opens a tab a redirect took outside the list again, so the guard shows why, and only then', async () => {
        await navigate(ctxHeldTo(SITES), 'https://yorby.ai/')
        const mainFrame = { url: () => browser.url, parentFrame: () => null, page: () => browser.page }
        const redirectStep = (url: string) => {
            const step = { url: () => url, redirectedFrom: () => ({}), isNavigationRequest: () => true, frame: () => mainFrame }
            for (const listener of browser.onRequest) listener(step)
        }
        const navigated = (url: string) => {
            browser.url = url
            for (const listener of browser.onNavigated) listener(browser.mainFrame!)
        }
        const before = browser.gotos.length
        navigated('https://robinreach.com/')
        expect(browser.gotos.slice(before)).toEqual([])

        redirectStep('https://app.yorby.ai/home')
        navigated('https://app.yorby.ai/home')
        expect(browser.gotos.slice(before)).toEqual([])

        redirectStep('https://robinreach.com/')
        navigated('https://robinreach.com/')
        expect(browser.gotos.slice(before)).toEqual(['https://robinreach.com/'])
        navigated('https://robinreach.com/')
        expect(browser.gotos.slice(before)).toEqual(['https://robinreach.com/'])
    })

    it('tells the coworker its sites in the description of the tool, and nothing without a list', () => {
        expect(browserTools(ctxHeldTo(SITES)).browser_navigate.description).toContain('You may only open these sites (their subdomains included): yorby.ai.')
        expect(browserTools(ctxHeldTo([])).browser_navigate.description).not.toContain('You may only open')
    })
})

describe('the guard of a browser held to a list of sites', () => {
    const guard = () => publicRequestsOnly({ allowedSites: SITES })
    const page = (url: string, shape: RequestShape = {}) => decide(guard(), url, 'document', { navigation: true, ...shape })

    it('shows why on the page a link or the address bar leads to outside the list', async () => {
        expect(await page('https://robinreach.com/')).toMatch(/^fulfill:403:Site not allowed .*robinreach\.com is not one of the sites/)
    })

    it('shows it on a tab the page opens, a pop-up included', async () => {
        expect(await page('https://robinreach.com/', { frameless: true })).toMatch(/^fulfill:403:/)
    })

    it('lets the pages of the list through, their www and subdomains included', async () => {
        expect(await page('https://yorby.ai/app')).toBe('continue')
        expect(await page('https://www.yorby.ai/')).toBe('continue')
        expect(await page('https://cdn.app.yorby.ai/')).toBe('continue')
    })

    it('leaves what an allowed page loads from elsewhere alone: its assets, its fetches and its embeds', async () => {
        expect(await decide(guard(), 'https://cdn.jsdelivr.net/npm/app.js', 'script')).toBe('continue')
        expect(await decide(guard(), 'https://api.stripe.com/v1', 'fetch')).toBe('continue')
        expect(await page('https://www.youtube.com/embed/x', { subFrame: true })).toBe('continue')
    })

    it('still refuses a private host first', async () => {
        expect(await page('http://internal.example/')).toBe('abort:blockedbyclient')
    })

    it('changes nothing without a list', async () => {
        expect(await decide(publicRequestsOnly(), 'https://robinreach.com/', 'document', { navigation: true })).toBe('continue')
    })
})
