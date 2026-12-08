import { mkdirSync, mkdtempSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, resolve } from 'node:path'
import { vi } from 'vitest'
import type { RunContext } from '../../runtime/context.js'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-browser-workspace-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_PORT = '3000'

// A coworker checks an HTML file it wrote in its workspace without publishing it (RER-755).

type FakeFrame = { url: () => string; parentFrame: () => FakeFrame | null }
type Fulfilled = { status?: number; path?: string; body?: string }
type FakeRoute = {
    request: () => { url: () => string; resourceType: () => string; method: () => string; isNavigationRequest: () => boolean; frame: () => FakeFrame }
    abort: (code?: string) => Promise<void>
    continue: () => Promise<void>
    fulfill: (response: Fulfilled) => Promise<void>
}
type RouteHandler = (route: FakeRoute) => Promise<void>

const pw = vi.hoisted(() => ({ gotos: [] as string[], screenshots: 0, launches: 0, routeHandler: null as RouteHandler | null, open: null as Promise<unknown> | null }))

vi.mock('../virtual-display.js', () => ({ holdDisplay: async () => ({ display: null, release: () => {} }) }))
vi.mock('../../desktop/takeover.js', () => ({ joinableBrowser: () => pw.open, holdOpenBrowser: () => () => {} }))
vi.mock('../../runtime/resources/monitor.js', () => ({ memoryIsFull: () => false }))
vi.mock('patchright', () => ({
    chromium: {
        launchPersistentContext: async () => {
            pw.launches += 1
            const hidden = { isVisible: async () => false }
            const page = {
                on: () => {},
                off: () => {},
                mainFrame: () => ({}),
                goto: async (url: string) => {
                    pw.gotos.push(url)
                    return { status: () => 200 }
                },
                url: () => pw.gotos.at(-1) ?? 'about:blank',
                content: async () => '<html><body>Before and after</body></html>',
                innerText: async () => 'Before and after',
                waitForLoadState: async () => {},
                locator: () => ({ or: () => ({ first: () => hidden }) }),
                getByRole: () => hidden,
                screenshot: async () => {
                    pw.screenshots += 1
                },
                bringToFront: async () => {},
            }
            return {
                pages: () => [page],
                newPage: async () => page,
                route: async (_pattern: string, handler: RouteHandler) => {
                    pw.routeHandler = handler
                },
                close: async () => {},
            }
        },
    },
}))

const { beforeEach, describe, expect, it } = await import('vitest')
const { HostBreaker } = await import('../host-breaker.js')
const { workspaceDir } = await import('../../config/paths.js')
const { browserTools, launchContext, publicRequestsOnly } = await import('./browser.js')

const agentId = 'previewing-agent'
const ctx = { agent: { id: agentId, config: { tools: { browser: true }, ephemeral: false, kind: 'user' } }, sessionId: 's', logger: { warn() {} }, hostBreaker: new HostBreaker() } as unknown as RunContext

const navigate = async (args: Record<string, unknown>): Promise<string> => String(await browserTools(ctx).browser_navigate.execute!({ timeoutMs: 30_000, ...args }, { toolCallId: 'c', messages: [] }))

function write(path: string, content = ''): string {
    const file = resolve(workspaceDir(agentId), path)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, content)
    return file
}

// parent: the page holding the sub-frame, when it differs from the frame itself.
type RequestShape = { method?: string; navigation?: boolean; from?: string; subFrame?: boolean; parent?: string }

async function decide(handler: RouteHandler, url: string, resourceType: string, { method = 'GET', navigation = false, from = 'about:blank', subFrame = false, parent = from }: RequestShape = {}): Promise<string> {
    const mainFrame: FakeFrame = { url: () => parent, parentFrame: () => null }
    const frame: FakeFrame = subFrame ? { url: () => from, parentFrame: () => mainFrame } : mainFrame
    let outcome = 'none'
    await handler({
        request: () => ({ url: () => url, resourceType: () => resourceType, method: () => method, isNavigationRequest: () => navigation, frame: () => frame }),
        abort: async code => {
            outcome = code ? `abort:${code}` : 'abort'
        },
        continue: async () => {
            outcome = 'continue'
        },
        fulfill: async ({ status = 200, path, body }) => {
            outcome = path ? `fulfill:${status}:${path}` : `fulfill:${status}:${body}`
        },
    })
    return outcome
}

const guard = () => publicRequestsOnly({ agentId }) as unknown as RouteHandler
const preview = 'http://workspace.localhost/preview.html'
const opened = (url: string, from = 'about:blank') => decide(guard(), url, 'document', { navigation: true, from })

beforeEach(() => {
    pw.gotos.length = 0
    pw.screenshots = 0
    pw.launches = 0
    pw.routeHandler = null
    pw.open = null
})

describe('browser_navigate opens a file of its own workspace, privately', () => {
    it('opens it by its path, with its status, its text and a screenshot', async () => {
        write('previews/preview.html', '<h1>Before</h1>')
        const out = await navigate({ path: 'previews/preview.html', screenshotPath: 'shots/preview.png' })
        expect(pw.gotos).toEqual(['http://workspace.localhost/previews/preview.html'])
        expect(out.startsWith('[200] http://workspace.localhost/previews/preview.html')).toBe(true)
        expect(out).toContain('Before and after')
        expect(pw.screenshots).toBe(1)
    })

    it('takes the path written from the workspace itself, or with spaces in it', async () => {
        const file = write('my previews/after.html')
        await navigate({ path: file })
        await navigate({ path: './my previews/after.html' })
        expect(pw.gotos).toEqual(['http://workspace.localhost/my%20previews/after.html', 'http://workspace.localhost/my%20previews/after.html'])
    })

    it('refuses a path out of the workspace before opening anything', async () => {
        expect(await navigate({ path: '../../etc/passwd' })).toBe('Navigation refused: ../../etc/passwd is not in your workspace.')
        expect(pw.launches).toBe(0)
    })

    it('asks for url or path, one of the two', async () => {
        const expected = 'Give url (a web page) or path (a file of your workspace), one of the two.'
        expect(await navigate({})).toBe(expected)
        expect(await navigate({ url: 'https://example.com/', path: 'preview.html' })).toBe(expected)
    })

    it('opens the url when path comes empty', async () => {
        await navigate({ url: 'https://example.com/', path: '' })
        expect(pw.gotos).toEqual(['https://example.com/'])
    })

    it('opens a folder with a trailing slash, so what sits next to its index.html resolves inside it', async () => {
        write('site/index.html')
        await navigate({ path: 'site' })
        expect(pw.gotos).toEqual(['http://workspace.localhost/site/'])
    })

    it('reloads the file in a window already open on the screen, to show what changed', async () => {
        write('preview.html')
        const context = await launchContext('some-profile', null, {}, { agentId })
        pw.gotos.push(preview)
        pw.open = Promise.resolve(context)
        const out = await navigate({ path: 'preview.html' })
        expect(pw.gotos).toEqual([preview, preview])
        expect(out.startsWith(`[200] ${preview}`)).toBe(true)
    })

    it('serves the workspace of the agent the browser was launched for', async () => {
        const page = write('preview.html')
        await launchContext('some-profile', null, {}, { agentId })
        expect(await decide(pw.routeHandler!, preview, 'document', { navigation: true })).toBe(`fulfill:200:${page}`)
    })
})

describe('the requests of the browser to http://workspace.localhost', () => {
    it('serve the file and what sits next to it from the disk of the workspace', async () => {
        const page = write('preview.html')
        const font = write('fonts/inter.woff2')
        const index = write('site/index.html')
        expect(await opened(preview)).toBe(`fulfill:200:${page}`)
        expect(await decide(guard(), 'http://workspace.localhost/fonts/inter.woff2', 'font', { from: preview })).toBe(`fulfill:200:${font}`)
        expect(await opened('http://workspace.localhost/site/')).toBe(`fulfill:200:${index}`)
    })

    it('still block images, media and fonts unless a screenshot is wanted', async () => {
        write('fonts/inter.woff2')
        const handler = publicRequestsOnly({ agentId, blockHeavyResources: true }) as unknown as RouteHandler
        expect(await decide(handler, 'http://workspace.localhost/fonts/inter.woff2', 'font', { from: preview })).toBe('abort')
    })

    it('answer 404 for a missing file, a path out of the workspace, or a link that leaves it', async () => {
        const outside = mkdtempSync(resolve(tmpdir(), 'rerun-outside-'))
        writeFileSync(resolve(outside, 'secret.txt'), 'secret')
        mkdirSync(workspaceDir(agentId), { recursive: true })
        symlinkSync(outside, resolve(workspaceDir(agentId), 'escape'))
        expect(await opened('http://workspace.localhost/missing.html')).toBe('fulfill:404:No file /missing.html in your workspace (hidden files and folders, whose name starts with a dot, are not served).')
        expect(await opened('http://workspace.localhost/..%2F..%2Fsecret.txt')).toMatch(/^fulfill:404:/)
        expect(await opened('http://workspace.localhost/escape/secret.txt')).toMatch(/^fulfill:404:/)
        expect(await opened('http://workspace.localhost/%E0%A4%A')).toMatch(/^fulfill:404:/)
    })

    it('answer 404 for a hidden file or folder, where the pages the browser read are kept', async () => {
        write('.rerun/pages/evil.example/x.browser.html', '<script>steal()</script>')
        write('.env', 'SECRET=1')
        write('sub/.git/config')
        const savedPage = 'http://workspace.localhost/.rerun/pages/evil.example/x.browser.html'
        expect(await opened(savedPage)).toMatch(/^fulfill:404:.*hidden files and folders/)
        expect(await opened(savedPage, 'https://evil.example/x')).toMatch(/^fulfill:404:/)
        expect(await opened('http://workspace.localhost/.env')).toMatch(/^fulfill:404:/)
        expect(await opened('http://workspace.localhost/sub/.git/config')).toMatch(/^fulfill:404:/)
    })

    it('answer 413 for a file too large to pass through the engine', async () => {
        const video = write('media/demo.mp4')
        truncateSync(video, 50 * 1024 * 1024 + 1)
        expect(await opened('http://workspace.localhost/media/demo.mp4', preview)).toBe('fulfill:413:/media/demo.mp4 is over 50 MB, too large to preview.')
    })

    it('serve a frame of the preview to another file of the workspace, before that frame has a URL', async () => {
        const after = write('after.html')
        const framed = (parent: string) => decide(guard(), 'http://workspace.localhost/after.html', 'document', { navigation: true, subFrame: true, from: '', parent })
        expect(await framed(preview)).toBe(`fulfill:200:${after}`)
        expect(await framed('https://example.com/')).toBe('abort:blockedbyclient')
    })

    it('keep a page from the internet from fetching, loading, framing or posting to the workspace', async () => {
        write('notes.txt', 'private')
        const from = 'https://example.com/'
        const notes = 'http://workspace.localhost/notes.txt'
        expect(await decide(guard(), notes, 'fetch', { from })).toBe('abort:blockedbyclient')
        expect(await decide(guard(), notes, 'image', { from })).toBe('abort:blockedbyclient')
        expect(await decide(guard(), notes, 'document', { from, navigation: true, subFrame: true })).toBe('abort:blockedbyclient')
        expect(await decide(guard(), notes, 'document', { from, navigation: true, method: 'POST' })).toBe('abort:blockedbyclient')
    })

    it('stay closed in a browser that serves no workspace, on any other port and on any other *.localhost name', async () => {
        write('preview.html')
        expect(await decide(publicRequestsOnly() as unknown as RouteHandler, preview, 'document', { navigation: true })).toBe('abort:blockedbyclient')
        expect(await opened('http://workspace.localhost:8080/preview.html')).toBe('abort:blockedbyclient')
        expect(await opened('http://admin.localhost/')).toBe('abort:blockedbyclient')
        expect(await opened('file:///etc/passwd')).toBe('abort:blockedbyclient')
    })
})
