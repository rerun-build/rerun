import type { publicRequestsOnly } from '../browser.js'

// A Chromium for the browser tests: patchright, the virtual display, the desktop and the DNS stood in
// for, driven by the state `createBrowserFakes` hands back. `vi.mock` stays in each test file (it is
// hoisted there) and takes its factory from here:
// `vi.mock('patchright', async () => (await import('./__fixtures__/fake-chromium.js')).patchrightMock(pw))`.

export type FakeFrame = { url: () => string; parentFrame: () => FakeFrame | null }
export type FakeRequest = { url: () => string; resourceType: () => string; method: () => string; isNavigationRequest: () => boolean; frame: () => FakeFrame }
export type RouteHandler = (route: { request: () => FakeRequest; abort: (code?: string) => Promise<void>; continue: () => Promise<void> }) => Promise<void>

export type View = { html: string; body: string; links?: Array<{ href: string; text: string }> }
export type PageScript = { status: number | null; views: View[]; documentStatuses: number[]; gotoError?: string; consentBanner: boolean; consentNavigates?: boolean }

export const CLOUDFLARE: View = { html: '<html><head><title>Just a moment...</title></head></html>', body: 'Verifying you are human.' }

export function createBrowserFakes() {
    const pw = {
        page: {} as PageScript,
        display: null as string | null,
        displayHolds: [] as string[],
        displayReleases: 0,
        desktop: false,
        launches: [] as Array<{ dir: string; options: Record<string, unknown> }>,
        launchErrors: [] as string[],
        gotos: [] as Array<{ url: string; options: unknown }>,
        screenshots: [] as Array<{ path: string; fullPage: boolean }>,
        routes: 0,
        routeHandler: null as RouteHandler | null,
        consentClicks: 0,
        open: 0,
        maxOpen: 0,
        closes: 0,
        closeError: false,
        joinable: null as (() => Promise<unknown>) | null,
        newPages: 0,
        broughtToFront: 0,
    }
    return { pw, dns: { lookups: [] as string[] }, memory: { full: false } }
}
export type BrowserFakes = ReturnType<typeof createBrowserFakes>
type Chromium = BrowserFakes['pw']

// Hosts in these tests are made up: they resolve to a public address, except internal.* (a private
// network) and rebound.* (a public name pointing at the machine itself).
export const dnsMock = (dns: BrowserFakes['dns']) => ({
    lookup: async (host: string) => {
        dns.lookups.push(host)
        const address = host.startsWith('internal.') ? '10.0.0.7' : host.startsWith('rebound.') ? '127.0.0.1' : '93.184.216.34'
        return [{ address, family: 4 }]
    },
})

export const virtualDisplayMock = (pw: Chromium) => ({
    holdDisplay: async (agentId: string) => {
        pw.displayHolds.push(agentId)
        return {
            display: pw.display,
            release: () => {
                pw.displayReleases += 1
            },
        }
    },
    displayEnv: (display: string) => ({ DISPLAY: display }),
})
export const desktopSessionMock = (pw: Chromium) => ({ desktopAvailable: () => pw.desktop })
export const takeoverMock = (pw: Chromium) => ({ joinableBrowser: () => pw.joinable?.() ?? null, holdOpenBrowser: () => () => {} })
export const monitorMock = (memory: BrowserFakes['memory']) => ({ memoryIsFull: () => memory.full })

export const patchrightMock = (pw: Chromium) => ({
    chromium: {
        launchPersistentContext: async (dir: string, options: Record<string, unknown>) => {
            pw.launches.push({ dir, options })
            const launchError = pw.launchErrors.shift()
            if (launchError) throw new Error(launchError)
            pw.open += 1
            pw.maxOpen = Math.max(pw.maxOpen, pw.open)
            let view = 0
            const listeners: Array<(response: unknown) => void> = []
            const mainFrame = {}
            const current = () => pw.page.views[Math.min(view, pw.page.views.length - 1)]
            const consentButton = {
                isVisible: async () => pw.page.consentBanner,
                click: async () => {
                    pw.consentClicks += 1
                    if (pw.page.consentNavigates) view += 1
                },
            }
            const page = {
                on: (_event: string, listener: (response: unknown) => void) => listeners.push(listener),
                off: (_event: string, listener: (response: unknown) => void) => listeners.splice(listeners.indexOf(listener), 1),
                listenerCount: () => listeners.length,
                mainFrame: () => mainFrame,
                goto: async (url: string, gotoOptions: unknown) => {
                    pw.gotos.push({ url, options: gotoOptions })
                    await new Promise(r => setTimeout(r, 5))
                    if (pw.page.gotoError) throw new Error(pw.page.gotoError)
                    for (const status of pw.page.documentStatuses) {
                        listeners.forEach(listener => listener({ status: () => status, frame: () => mainFrame, request: () => ({ resourceType: () => 'document' }) }))
                    }
                    return pw.page.status === null ? null : { status: () => pw.page.status }
                },
                content: async () => current().html,
                url: () => pw.gotos.at(-1)?.url ?? 'about:blank',
                innerText: async () => current().body,
                $$eval: async () => current().links ?? [],
                waitForTimeout: async () => {
                    view += 1
                },
                waitForLoadState: async () => {},
                bringToFront: async () => {
                    pw.broughtToFront += 1
                },
                waitForEvent: async (_event: string, options: { predicate: (frame: unknown) => boolean }) => {
                    if (!pw.page.consentNavigates || !options.predicate(mainFrame)) throw new Error('Timeout 2000ms exceeded while waiting for event "framenavigated"')
                    return mainFrame
                },
                locator: () => ({ or: () => ({ first: () => consentButton }) }),
                getByRole: () => consentButton,
                screenshot: async (screenshotOptions: { path: string; fullPage: boolean }) => {
                    pw.screenshots.push(screenshotOptions)
                },
            }
            return {
                pages: () => [page],
                newPage: async () => {
                    pw.newPages += 1
                    return page
                },
                route: async (_pattern: string, handler: RouteHandler) => {
                    pw.routes += 1
                    pw.routeHandler = handler
                },
                close: async () => {
                    pw.open -= 1
                    pw.closes += 1
                    if (pw.closeError) throw new Error('already closed')
                },
            }
        },
    },
})

export function showing(body: string, html = '<html></html>'): View[] {
    return [{ html, body }]
}

// frameless: the first request of a tab just opened, or a service worker's, whose frame() throws.
export type RequestShape = { method?: string; navigation?: boolean; from?: string; subFrame?: boolean; frameless?: boolean }

export function fakeRequest(url: string, resourceType: string, { method = 'GET', navigation = false, from = 'https://example.com/', subFrame = false, frameless = false }: RequestShape = {}): FakeRequest {
    const mainFrame: FakeFrame = { url: () => from, parentFrame: () => null }
    const frame: FakeFrame = subFrame ? { url: () => from, parentFrame: () => mainFrame } : mainFrame
    return {
        url: () => url,
        resourceType: () => resourceType,
        method: () => method,
        isNavigationRequest: () => navigation,
        frame: () => {
            if (frameless) throw new Error('Frame for this navigation request is not available, because the request was issued before the frame is created.')
            return frame
        },
    }
}

// The guard a context is given takes playwright's route; the fake route of these tests carries what it reads.
export async function decide(handler: RouteHandler | ReturnType<typeof publicRequestsOnly>, url: string, resourceType: string, shape?: RequestShape): Promise<string> {
    let outcome = 'none'
    await (handler as RouteHandler)({
        request: () => fakeRequest(url, resourceType, shape),
        abort: async code => {
            outcome = code ? `abort:${code}` : 'abort'
        },
        continue: async () => {
            outcome = 'continue'
        },
    })
    return outcome
}

export function resetBrowserFakes({ pw, dns }: BrowserFakes) {
    pw.page = { status: 200, views: showing(''), documentStatuses: [], consentBanner: false }
    pw.display = null
    pw.displayHolds.length = 0
    pw.displayReleases = 0
    pw.desktop = false
    pw.launches.length = 0
    pw.launchErrors.length = 0
    pw.gotos.length = 0
    pw.screenshots.length = 0
    pw.routes = 0
    pw.routeHandler = null
    pw.consentClicks = 0
    dns.lookups.length = 0
    pw.open = 0
    pw.maxOpen = 0
    pw.closes = 0
    pw.closeError = false
    pw.joinable = null
    pw.newPages = 0
    pw.broughtToFront = 0
}
