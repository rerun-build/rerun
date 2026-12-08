// Against a real Chromium on a real X display and the real sites: skipped unless `RERUN_LIVE=1` and `DISPLAY` are set.
//
//   RERUN_LIVE=1 xvfb-run -a pnpm --filter rerun-engine exec vitest run src/tools/builtin/browser-allowed-sites.live.test.ts
//
// A coworker held to yorby.ai opens it, and is shown why on any other site, however the tab gets there,
// a server redirect included (RER-784). postman-echo.com stands for an allowed site that redirects elsewhere.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-browser-sites-live-'))

const { describe, expect, it } = await import('vitest')
const { launchContext } = await import('./browser.js')

const LIVE = process.env.RERUN_LIVE === '1' && !!process.env.DISPLAY
const SITES = ['yorby.ai', 'postman-echo.com']
const REFUSED = `robinreach.com is not one of the sites this coworker may open (${SITES.join(', ')}).`
const REDIRECT_OFF_LIST = 'https://postman-echo.com/redirect-to?url=https://robinreach.com/'

describe.skipIf(!LIVE)('a browser held to a list of sites', () => {
    it('opens yorby.ai and refuses robinreach.com typed, followed from a page, opened in a new tab or reached by a redirect', async () => {
        const profileDir = mkdtempSync(resolve(tmpdir(), 'rerun-browser-sites-profile-'))
        // The options of the window a coworker and a person share (desktop/takeover.ts).
        const context = await launchContext(profileDir, process.env.DISPLAY!, { viewport: null, args: ['--start-maximized'] }, { allowedSites: SITES })
        try {
            const page = context.pages()[0] ?? (await context.newPage())
            const allowed = await page.goto('https://yorby.ai/', { waitUntil: 'domcontentloaded' })
            expect(allowed?.status()).not.toBe(403)
            expect(new URL(page.url()).hostname).toMatch(/(^|\.)yorby\.ai$/)

            const typed = await page.goto('https://robinreach.com/', { waitUntil: 'domcontentloaded' })
            expect(typed?.status()).toBe(403)
            expect(await page.innerText('body')).toContain(REFUSED)

            await page.goto('https://yorby.ai/', { waitUntil: 'domcontentloaded' })
            await Promise.all([page.waitForURL('https://robinreach.com/**'), page.evaluate(() => (location.href = 'https://robinreach.com/'))])
            await page.waitForLoadState('domcontentloaded')
            expect(await page.innerText('body')).toContain(REFUSED)

            await page.goto('https://yorby.ai/', { waitUntil: 'domcontentloaded' })
            const [popup] = await Promise.all([context.waitForEvent('page'), page.evaluate(() => window.open('https://robinreach.com/', '_blank'))])
            await popup.waitForLoadState('domcontentloaded')
            expect(await popup.innerText('body')).toContain(REFUSED)

            await page.goto(REDIRECT_OFF_LIST, { waitUntil: 'domcontentloaded' }).catch(() => {})
            await expect.poll(async () => page.innerText('body').catch(() => ''), { timeout: 20_000 }).toContain(REFUSED)
            expect(new URL(page.url()).hostname).toBe('robinreach.com')
        } finally {
            await context.close()
            rmSync(profileDir, { recursive: true, force: true })
        }
    }, 90_000)
})
