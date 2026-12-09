import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'

// browser_navigate: cookie banners, visits without cookies, and one browser per agent at a time.

const fakes = await vi.hoisted(async () => (await import('./__fixtures__/fake-chromium.js')).createBrowserFakes())
const { pw } = fakes
vi.mock('node:dns/promises', async () => (await import('./__fixtures__/fake-chromium.js')).dnsMock(fakes.dns))
vi.mock('../virtual-display.js', async () => (await import('./__fixtures__/fake-chromium.js')).virtualDisplayMock(fakes.pw))
vi.mock('../../desktop/session.js', async () => (await import('./__fixtures__/fake-chromium.js')).desktopSessionMock(fakes.pw))
vi.mock('../../desktop/takeover.js', async () => (await import('./__fixtures__/fake-chromium.js')).takeoverMock(fakes.pw))
vi.mock('patchright', async () => (await import('./__fixtures__/fake-chromium.js')).patchrightMock(fakes.pw))
vi.mock('../../runtime/resources/monitor.js', async () => (await import('./__fixtures__/fake-chromium.js')).monitorMock(fakes.memory))

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-browser-cookies-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_PORT = '3000'

const { beforeEach, describe, expect, it } = await import('vitest')
const { showing, resetBrowserFakes } = await import('./__fixtures__/fake-chromium.js')
const { agentId, ctxWith, navigate } = await import('./__fixtures__/browser-calls.js')
const { browserFreshProfileDir, browserProfileDir } = await import('../../config/paths.js')
const { browserTools } = await import('./browser.js')
const { withKeyedLock } = await import('../../lib/lock.js')

beforeEach(() => resetBrowserFakes(fakes))

describe('browser_navigate', () => {
    it('accepts a cookie banner before reading the page', async () => {
        pw.page.consentBanner = true
        pw.page.views = showing('Results')
        expect(await navigate(ctxWith(), { url: 'https://example.com/' })).toBe('[200] https://example.com/\n\nResults')
        expect(pw.consentClicks).toBe(1)
    })

    it('reads the page a consent wall navigates to once accepted', async () => {
        pw.page.consentBanner = true
        pw.page.consentNavigates = true
        pw.page.views = [{ html: '', body: 'Before you continue to YouTube' }, { html: '', body: 'NASA channel' }]
        expect(await navigate(ctxWith(), { url: 'https://www.youtube.com/@NASA' })).toBe('[200] https://www.youtube.com/@NASA\n\nNASA channel')
    })

    it('leaves the cookie banner on the page for a coworker set to keep it', async () => {
        pw.page.consentBanner = true
        pw.page.views = showing('We use cookies')
        expect(await navigate(ctxWith(agentId, { browserKeepConsentBanners: true }), { url: 'https://example.com/' })).toBe('[200] https://example.com/\n\nWe use cookies')
        expect(pw.consentClicks).toBe(0)
    })

    it('lets one call keep or accept the banner, whatever the coworker is set to', async () => {
        pw.page.consentBanner = true
        await navigate(ctxWith(), { url: 'https://example.com/', keepConsentBanners: true })
        expect(pw.consentClicks).toBe(0)
        await navigate(ctxWith(agentId, { browserKeepConsentBanners: true }), { url: 'https://example.com/', keepConsentBanners: false })
        expect(pw.consentClicks).toBe(1)
    })

    it('tells the coworker what it does with cookie banners and cookies', () => {
        const describe = (config: Record<string, unknown>) => browserTools(ctxWith(agentId, config)).browser_navigate.description ?? ''
        expect(describe({})).toContain('Cookie banners are accepted for you')
        expect(describe({})).toContain('Cookies persist between your calls')
        expect(describe({ browserKeepConsentBanners: true })).toContain('Cookie banners are left on the page as they are, nothing is accepted for you')
        expect(describe({ browserFreshSession: true })).toContain('Each visit starts without cookies or sign-ins')
        expect(describe({ browserFreshSession: true })).toContain('cleared with request_takeover is only there with freshSession: false')
    })

    it('opens a visit without cookies on a throwaway profile, deleted afterwards, and leaves the agent profile alone', async () => {
        const profile = browserProfileDir(agentId)
        mkdirSync(resolve(profile, 'Default'), { recursive: true })
        writeFileSync(resolve(profile, 'Default/Cookies'), 'session')
        const fresh = browserFreshProfileDir(agentId)
        mkdirSync(resolve(fresh, 'Default'), { recursive: true })
        writeFileSync(resolve(fresh, 'Default/Cookies'), 'left by a killed visit')
        pw.page.views = showing('First visit')
        expect(await navigate(ctxWith(agentId, { browserFreshSession: true }), { url: 'https://example.com/' })).toBe('[200] https://example.com/\n\nFirst visit')
        expect(pw.launches.map(launch => launch.dir)).toEqual([fresh])
        expect(existsSync(fresh)).toBe(false)
        expect(readFileSync(resolve(profile, 'Default/Cookies'), 'utf8')).toBe('session')
        expect(pw.closes).toBe(1)
    })

    it('opens a visit without cookies while a window on the screen holds the agent profile', async () => {
        let closeWindow!: () => void
        const windowOpen = withKeyedLock(`browser:${agentId}`, () => new Promise<void>(done => (closeWindow = done)))
        pw.page.views = showing('First visit')
        try {
            expect(await navigate(ctxWith(agentId, { browserFreshSession: true }), { url: 'https://example.com/' })).toBe('[200] https://example.com/\n\nFirst visit')
            expect(pw.launches.map(launch => launch.dir)).toEqual([browserFreshProfileDir(agentId)])
        } finally {
            closeWindow()
            await windowOpen
        }
    })

    it('lets one call start without cookies, or keep them, whatever the coworker is set to', async () => {
        await navigate(ctxWith(), { url: 'https://example.com/', freshSession: true })
        await navigate(ctxWith(agentId, { browserFreshSession: true }), { url: 'https://example.com/', freshSession: false })
        expect(pw.launches.map(launch => launch.dir)).toEqual([browserFreshProfileDir(agentId), browserProfileDir(agentId)])
    })

    it('runs the calls of one agent one browser at a time, and different agents side by side', async () => {
        await Promise.all([navigate(ctxWith(), { url: 'https://a.example/' }), navigate(ctxWith(), { url: 'https://b.example/' })])
        expect(pw.maxOpen).toBe(1)
        pw.maxOpen = 0
        await Promise.all([navigate(ctxWith('agent-one'), { url: 'https://a.example/' }), navigate(ctxWith('agent-two'), { url: 'https://b.example/' })])
        expect(pw.maxOpen).toBe(2)
    })

    it('clears a lock left by a killed browser and launches again', async () => {
        pw.launchErrors = ['Failed to create a ProcessSingleton for your profile directory']
        pw.page.views = showing('ok')
        expect(await navigate(ctxWith(), { url: 'https://example.com/' })).toBe('[200] https://example.com/\n\nok')
        expect(pw.launches).toHaveLength(2)
    })

})
