// Against a real Chromium on a real X display: skipped unless `RERUN_LIVE=1` and `DISPLAY` are set.
//
//   RERUN_LIVE=1 xvfb-run -a pnpm --filter rerun-engine exec vitest run src/desktop/recorder.live.test.ts
//
// A person signs in and adds an event on a site whose list, calendar and description are home-made: what they
// did is written down by the name of each field, their password nowhere (RER-1050). The mouse and the keys go
// through the browser's own input, as a person's do.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import type { BrowserContext, Page } from 'patchright'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-recorder-live-'))

const { afterEach, beforeEach, describe, expect, it } = await import('vitest')
const { launchContext } = await import('../tools/builtin/browser.js')
const { recordGestures } = await import('./recorder.js')
const { openLeaveSite } = await import('./__fixtures__/leave-site.js')

const LIVE = process.env.RERUN_LIVE === '1' && !!process.env.DISPLAY
const PASSWORD = 'correct horse battery'
const PAUSE_MS = 150
const BUSY_MS = 400

describe.skipIf(!LIVE)('a task shown in the coworker browser', () => {
    let context: BrowserContext
    let page: Page
    let profile: string
    let site: Awaited<ReturnType<typeof openLeaveSite>>

    beforeEach(async () => {
        profile = mkdtempSync(resolve(tmpdir(), 'rerun-recorder-profile-'))
        site = await openLeaveSite()
        context = await launchContext(profile, process.env.DISPLAY!, { viewport: null, args: ['--start-maximized'] })
        page = context.pages()[0] ?? (await context.newPage())
    }, 60_000)

    afterEach(async () => {
        await context.close()
        await site.close()
        rmSync(profile, { recursive: true, force: true })
    })

    // Where a person would aim, at the pace of a quick one.
    async function press(selector: string, text?: string) {
        const target = page.locator(selector, text ? { hasText: new RegExp(`^${text}$`) } : {}).first()
        const box = await target.boundingBox()
        await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2)
        await page.mouse.down()
        await page.waitForTimeout(60)
        await page.mouse.up()
        await page.waitForTimeout(PAUSE_MS)
    }
    async function type(selector: string, text: string) {
        await press(selector)
        await page.keyboard.type(text, { delay: 15 })
    }

    async function demonstrate() {
        await page.goto(site.url)
        await page.waitForTimeout(300)
        await type('#email', 'office@example.com')
        await type('#password', PASSWORD)
        await press('button', 'Sign in')
        await page.locator('a', { hasText: 'New event' }).waitFor()
        await page.waitForTimeout(300)
        await press('a', 'New event')
        await page.waitForURL('**/new')
        await page.waitForTimeout(300)
        await type('#name', 'Alex Rivera, leave')
        await press('#starts')
        for (let month = 0; month < 5; month++) await press('[aria-label="Next month"]')
        await press('.day', '12')
        await press('#list')
        await press('#choices div', 'Team')
        await page.locator('#room').focus()
        await page.keyboard.press('ArrowDown')
        await type('#rich', 'Away with the family')
        await press('input[type=checkbox]')
        const box = await page.frameLocator('iframe').locator('#note').boundingBox()
        await page.mouse.click(box!.x + 20, box!.y + 8, { delay: 60 })
        await page.keyboard.type('nobody else', { delay: 15 })
        await press('#create')
        await page.waitForURL('**/events')
        await page.waitForTimeout(300)
    }

    it('writes every step down by the name of its field, and the password nowhere', async () => {
        const recording = await recordGestures(context)
        await demonstrate()
        await recording.stop()
        const steps = recording.steps()
        expect(steps.map(step => [step.kind, step.target, 'value' in step ? step.value : 'checked' in step ? step.checked : null, step.signIn ?? false])).toEqual([
            ['open', new URL(site.url).host, null, false],
            ['fill', 'Email', 'office@example.com', true],
            ['secret', 'Password', null, true],
            ['click', 'Sign in', null, true],
            ['click', 'New event', null, false],
            ['fill', 'Name', 'Alex Rivera, leave', false],
            ['fill', 'Starts', 'Jun 12, 2027', false],
            ['choose', 'Calendar', 'Team', false],
            ['choose', 'Room', 'Blue room', false],
            ['fill', 'Description', 'Away with the family', false],
            ['check', 'Tell the team', true, false],
            ['fill', 'Private note', 'nobody else', false],
            ['click', 'Create', null, false],
        ])
        expect(JSON.stringify(steps)).not.toContain(PASSWORD)
        expect(site.sent).toHaveLength(1)
    }, 90_000)

    it('writes down the field still being typed in, and starts over on the same page', async () => {
        const first = await recordGestures(context)
        await page.goto(site.url)
        await page.waitForTimeout(300)
        await type('#email', 'office@example.com')
        await first.stop()
        expect(first.steps().at(-1)).toMatchObject({ kind: 'fill', target: 'Email', value: 'office@example.com' })
        const second = await recordGestures(context)
        await page.waitForTimeout(300)
        await type('#email', '.au')
        await second.stop()
        expect(second.steps().map(step => [step.kind, step.target, 'value' in step ? step.value : null])).toEqual([
            ['open', new URL(site.url).host, null],
            ['fill', 'Email', expect.stringContaining('.au')],
        ])
        expect(first.steps()).toHaveLength(2)
    }, 60_000)

    it('tells the pages a site opens, however late, from the addresses the person goes to', async () => {
        const open = await openLeaveSite({ asksPassword: false })
        const at = (path: string) => new URL(path, open.url).href
        try {
            await page.goto(at('slow'))
            const recording = await recordGestures(context)
            await page.waitForTimeout(300)
            await press('button', 'Save')
            await page.waitForURL('**/new')
            await page.waitForTimeout(300)
            await type('#name', 'Alex')
            await page.goto(at('pay'))
            await page.goBack({ waitUntil: 'commit' })
            await page.waitForTimeout(300)
            await recording.stop()
            expect(recording.steps().map(step => (step.kind === 'open' ? ['open', new URL(step.url).pathname] : [step.kind, step.target]))).toEqual([['open', '/slow'], ['click', 'Save'], ['fill', 'Name'], ['open', '/pay'], ['open', '/new']])
        } finally {
            await open.close()
        }
    }, 60_000)

    it('keeps the click that leaves the page while the engine is busy elsewhere', async () => {
        const open = await openLeaveSite({ asksPassword: false })
        try {
            await page.goto(new URL('pay', open.url).href)
            const recording = await recordGestures(context)
            await page.waitForTimeout(300)
            await type('#amount', '40')
            const box = await page.locator('button', { hasText: 'Pay' }).boundingBox()
            const mouse = await context.newCDPSession(page)
            const at = { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2, button: 'left' as const, clickCount: 1 }
            const clicked = Promise.all([mouse.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...at }), mouse.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...at })])
            await new Promise(setImmediate)
            for (const until = Date.now() + BUSY_MS; Date.now() < until; );
            await clicked
            await page.waitForURL('**/events')
            await page.waitForTimeout(300)
            await recording.stop()
            expect(recording.steps().map(step => [step.kind, step.target])).toEqual([['open', new URL(open.url).host], ['fill', 'Amount'], ['click', 'Pay']])
        } finally {
            await open.close()
        }
    }, 60_000)

    it('keeps no card, and takes paying for no sign-in', async () => {
        const open = await openLeaveSite({ asksPassword: false })
        try {
            await page.goto(new URL('pay', open.url).href)
            const recording = await recordGestures(context)
            await page.waitForTimeout(300)
            await type('#amount', '40')
            await type('#number', '4242424242424242')
            await type('#code', '123')
            await press('button', 'Pay')
            await page.waitForURL('**/events')
            await recording.stop()
            expect(recording.steps().slice(1).map(step => [step.kind, step.target, step.signIn ?? false])).toEqual([['fill', 'Amount', false], ['secret', 'Card number', false], ['secret', 'Security code', false], ['click', 'Pay', false]])
            expect(JSON.stringify(recording.steps())).not.toContain('4242')
        } finally {
            await open.close()
        }
    }, 60_000)

    it('leaves nothing on the page the site could see', async () => {
        const recording = await recordGestures(context)
        await page.goto(site.url)
        await page.waitForTimeout(300)
        const seen = await page.evaluate(() => Object.keys(globalThis).filter(key => /rerun|playwright|__pw/i.test(key)), undefined, {}, false)
        await recording.stop()
        expect(seen).toEqual([])
    }, 60_000)
})
