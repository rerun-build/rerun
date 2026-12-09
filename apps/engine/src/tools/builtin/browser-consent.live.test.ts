// Against a real Chromium on a real X display: skipped unless `RERUN_LIVE=1` and `DISPLAY` are set.
//
//   RERUN_LIVE=1 xvfb-run -a pnpm --filter rerun-engine exec vitest run src/tools/builtin/browser-consent.live.test.ts
//
// A coworker set to keep cookie banners sees a site as a first visitor does: the banner stays on the page and
// no consent cookie is set; a visit without cookies shows it again after a consent given in its own profile
// (RER-842). `RERUN_CONSENT_SITE=<url>` runs the same visits on a real site, and `RERUN_CONSENT_SHOTS=<dir>`
// keeps the screenshots of every visit.
import { copyFileSync, mkdirSync, mkdtempSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import type { RunContext } from '../../runtime/context.js'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-browser-consent-live-'))

const { afterAll, beforeAll, describe, expect, it } = await import('vitest')
const { browserTools, launchContext } = await import('./browser.js')
const { browserProfileDir, workspaceDir } = await import('../../config/paths.js')
const { HostBreaker } = await import('../host-breaker.js')

const LIVE = process.env.RERUN_LIVE === '1' && !!process.env.DISPLAY
const SHOTS = process.env.RERUN_CONSENT_SHOTS
const REAL_SITE = process.env.RERUN_CONSENT_SITE

const BANNER = `<div id="onetrust-banner-sdk">We use cookies to measure the audience.
<button id="onetrust-accept-btn-handler" onclick="document.cookie='consent=yes; path=/; max-age=86400'; this.parentElement.remove()">Accept all</button></div>`
// The banner shows until a visitor consented, as on a real site.
const pageFor = (cookie = ''): string => `<!doctype html><html><body><h1>Pricing</h1>${cookie.includes('consent=yes') ? '' : BANNER}</body></html>`

let server: Server
let site: string

function ctxOf(agentId: string, config: Record<string, unknown> = {}): RunContext {
    return { agent: { id: agentId, config: { tools: { browser: true }, ephemeral: false, kind: 'user', browserAllowedSites: [], ...config } }, sessionId: 's', logger: { warn() {} }, hostBreaker: new HostBreaker() } as unknown as RunContext
}

async function visit(agentId: string, url: string, shot: string, args: Record<string, unknown> = {}, config: Record<string, unknown> = {}): Promise<string> {
    mkdirSync(workspaceDir(agentId), { recursive: true })
    const { execute } = browserTools(ctxOf(agentId, config)).browser_navigate
    const out = String(await execute?.({ url, screenshotPath: `${shot}.png`, timeoutMs: 60_000, ...args }, { toolCallId: shot, messages: [] }))
    if (SHOTS) {
        mkdirSync(SHOTS, { recursive: true })
        copyFileSync(resolve(workspaceDir(agentId), `${shot}.png`), resolve(SHOTS, `${shot}.png`))
    }
    return out
}

async function cookiesOfProfile(agentId: string, url: string): Promise<string[]> {
    const context = await launchContext(browserProfileDir(agentId), null)
    try {
        return (await context.cookies(url)).map(cookie => cookie.name)
    } finally {
        await context.close()
    }
}

describe.skipIf(!LIVE)('cookie banners in the coworker browser', () => {
    beforeAll(async () => {
        server = createServer((request, response) => response.writeHead(200, { 'content-type': 'text/html' }).end(pageFor(request.headers.cookie)))
        await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
        const address = server.address()
        site = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}/pricing`
    })

    afterAll(() => new Promise<void>(done => server.close(() => done())))

    it('accepts the banner by default and keeps the consent cookie', async () => {
        const out = await visit('agent-default', site, 'default')
        expect(out).toContain('Pricing')
        expect(out).not.toContain('We use cookies')
        expect(await cookiesOfProfile('agent-default', site)).toContain('consent')
    }, 120_000)

    it('leaves the banner on the page and sets no consent cookie for a coworker set to keep it', async () => {
        const out = await visit('agent-keeps', site, 'kept', {}, { browserKeepConsentBanners: true })
        expect(out).toContain('We use cookies')
        expect(await cookiesOfProfile('agent-keeps', site)).not.toContain('consent')
    }, 120_000)

    it('shows the banner again on a visit without cookies, its own profile still holding the consent', async () => {
        await visit('agent-fresh', site, 'fresh-before')
        expect(await visit('agent-fresh', site, 'fresh-own-profile', { keepConsentBanners: true })).not.toContain('We use cookies')
        const out = await visit('agent-fresh', site, 'fresh', { freshSession: true, keepConsentBanners: true })
        expect(out).toContain('We use cookies')
        expect(await cookiesOfProfile('agent-fresh', site)).toContain('consent')
    }, 120_000)

    it.skipIf(!REAL_SITE)('keeps the banner of a real site, accepted otherwise', async () => {
        const kept = await visit('agent-real-kept', REAL_SITE!, 'real-kept', { keepConsentBanners: true, freshSession: true })
        const accepted = await visit('agent-real-accepted', REAL_SITE!, 'real-accepted', { freshSession: true })
        expect(kept).toMatch(/^\[2\d\d\]/)
        expect(accepted).toMatch(/^\[2\d\d\]/)
    }, 180_000)
})
