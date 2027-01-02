import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'

const fakes = await vi.hoisted(async () => (await import('./__fixtures__/fake-chromium.js')).createBrowserFakes())
const { pw } = fakes
vi.mock('node:dns/promises', async () => (await import('./__fixtures__/fake-chromium.js')).dnsMock(fakes.dns))
vi.mock('../virtual-display.js', async () => (await import('./__fixtures__/fake-chromium.js')).virtualDisplayMock(fakes.pw))
vi.mock('../../desktop/session.js', async () => (await import('./__fixtures__/fake-chromium.js')).desktopSessionMock(fakes.pw))
vi.mock('../../desktop/takeover.js', async () => (await import('./__fixtures__/fake-chromium.js')).takeoverMock(fakes.pw))
vi.mock('patchright', async () => (await import('./__fixtures__/fake-chromium.js')).patchrightMock(fakes.pw))
const vault = vi.hoisted(() => ({ items: [] as unknown[] }))
vi.mock('../../vault/runtime.js', async importOriginal => ({ ...(await importOriginal<typeof import('../../vault/runtime.js')>()), attachedVaultItems: () => vault.items }))
vi.mock('../../runtime/resources/monitor.js', async () => (await import('./__fixtures__/fake-chromium.js')).monitorMock(fakes.memory))

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-browser-screen-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_PORT = '3000'

const { beforeEach, describe, expect, it } = await import('vitest')
const { showing, resetBrowserFakes } = await import('./__fixtures__/fake-chromium.js')
const { agentId, ctxWith, navigate } = await import('./__fixtures__/browser-calls.js')
const { portalLogin } = await import('./__fixtures__/computer-fakes.js')
const { browserFreshProfileDir } = await import('../../config/paths.js')
const { chromium } = await import('patchright')

beforeEach(() => {
    resetBrowserFakes(fakes)
    vault.items = []
})

describe('browser_navigate', () => {
    describe('with a browser already open on the screen', () => {
        async function openWindow() {
            const context = await chromium.launchPersistentContext('open-profile', {})
            pw.launches.length = 0
            return context
        }

        it('refuses a private host without opening a tab in that window', async () => {
            const context = await openWindow()
            pw.joinable = async () => context
            expect(await navigate(ctxWith(), { url: 'http://10.0.0.5:3000/' })).toMatch(/^Navigation refused: 10\.0\.0\.5:3000 is not a public host/)
            expect(pw.newPages).toBe(0)
            expect(pw.gotos).toEqual([])
        })

        it('opens a visit without cookies in a browser of its own, never in that window', async () => {
            const context = await openWindow()
            pw.joinable = async () => context
            pw.page.views = showing('First visit')
            expect(await navigate(ctxWith(), { url: 'https://app.example/', freshSession: true })).toBe('[200] https://app.example/\n\nFirst visit')
            expect(pw.newPages).toBe(0)
            expect(pw.launches.map(launch => launch.dir)).toEqual([browserFreshProfileDir(agentId)])
        })

        it('reads the page in a new tab of that window and leaves the window as it is', async () => {
            const context = await openWindow()
            pw.joinable = async () => context
            pw.page.views = showing('Dashboard')
            expect(await navigate(ctxWith(), { url: 'https://app.example/' })).toBe('[200] https://app.example/\n\nDashboard')
            expect(pw.newPages).toBe(1)
            expect(pw.launches).toEqual([])
            expect(pw.routes).toBe(0)
            expect(pw.closes).toBe(0)
            expect(pw.displayHolds).toEqual([])
        })

        it('reads a tab already showing the page as it is, without reloading it or opening another', async () => {
            const context = await openWindow()
            await context.pages()[0]!.goto('https://web.example/#chats', {})
            pw.joinable = async () => context
            pw.page.views = showing('Chats')
            expect(await navigate(ctxWith(), { url: 'https://web.example/' })).toBe('[already open on your screen] https://web.example/\n\nChats')
            expect(pw.gotos).toHaveLength(1)
            expect(pw.newPages).toBe(0)
            expect(pw.broughtToFront).toBe(1)
        })

        it('masks the password of a login the tab still shows', async () => {
            const context = await openWindow()
            await context.pages()[0]!.goto('https://portal.test/welcome', {})
            pw.joinable = async () => context
            pw.page.views = showing('Your password is s3cret-of-portal')
            vault.items = [portalLogin('s3cret-of-portal')]
            expect(await navigate(ctxWith(), { url: 'https://portal.test/welcome' })).toBe('[already open on your screen] https://portal.test/welcome\n\nYour password is ••••••')
        })

        it('knows the page a tab shows when the url is written without its trailing slash', async () => {
            const context = await openWindow()
            await context.pages()[0]!.goto('https://web.example/', {})
            pw.joinable = async () => context
            pw.page.views = showing('Chats')
            expect(await navigate(ctxWith(), { url: 'https://web.example' })).toBe('[already open on your screen] https://web.example\n\nChats')
            expect(pw.gotos).toHaveLength(1)
        })

        it('leaves no listener behind on a tab it reads again and again', async () => {
            const context = await openWindow()
            await context.pages()[0]!.goto('https://web.example/', {})
            pw.joinable = async () => context
            pw.page.views = showing('Chats')
            await navigate(ctxWith(), { url: 'https://web.example/' })
            await navigate(ctxWith(), { url: 'https://web.example/settings' })
            expect((context.pages()[0] as unknown as { listenerCount: () => number }).listenerCount()).toBe(0)
        })

        it('goes to another page of a site in the tab already on that site', async () => {
            const context = await openWindow()
            await context.pages()[0]!.goto('https://web.example/', {})
            pw.joinable = async () => context
            pw.page.views = showing('Settings')
            expect(await navigate(ctxWith(), { url: 'https://web.example/settings' })).toBe('[200] https://web.example/settings\n\nSettings')
            expect(pw.gotos.map(visit => visit.url)).toEqual(['https://web.example/', 'https://web.example/settings'])
            expect(pw.newPages).toBe(0)
        })

        it('reports a tab that could not load without touching the window', async () => {
            const context = await openWindow()
            pw.joinable = async () => context
            pw.page.gotoError = 'net::ERR_NAME_NOT_RESOLVED'
            expect(await navigate(ctxWith(), { url: 'https://nowhere.example/' })).toContain('Navigation failed: net::ERR_NAME_NOT_RESOLVED')
            expect(pw.closes).toBe(0)
        })

        it('opens a browser of its own when that window is on its way out', async () => {
            pw.joinable = async () => null
            pw.page.views = showing('Fresh')
            expect(await navigate(ctxWith(), { url: 'https://example.com/' })).toContain('Fresh')
            expect(pw.launches).toHaveLength(1)
            expect(pw.closes).toBe(1)
        })
    })
})
