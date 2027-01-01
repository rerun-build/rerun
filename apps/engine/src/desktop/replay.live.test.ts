// Against a real Chromium on a real X display, like recorder.live.test.ts beside it:
//
//   RERUN_LIVE=1 xvfb-run -a pnpm --filter rerun-engine exec vitest run src/desktop/replay.live.test.ts
//
// A task shown once is done again with other values, and stops where the site no longer allows it (RER-1050).
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import type { BrowserContext, Page } from 'patchright'
import type { PageStepsResult, TaughtStep, TaughtValues } from '@rerun/contracts'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-replay-live-'))

const { afterEach, beforeEach, describe, expect, it } = await import('vitest')
const { launchContext } = await import('../tools/builtin/browser.js')
const { replaySteps, stepsWith } = await import('./replay.js')
const { openLeaveSite } = await import('./__fixtures__/leave-site.js')

const LIVE = process.env.RERUN_LIVE === '1' && !!process.env.DISPLAY

describe.skipIf(!LIVE)('a task shown once, done again', () => {
    let context: BrowserContext
    let page: Page
    let profile: string
    let site: Awaited<ReturnType<typeof openLeaveSite>>

    beforeEach(async () => {
        profile = mkdtempSync(resolve(tmpdir(), 'rerun-replay-profile-'))
        site = await openLeaveSite()
        context = await launchContext(profile, process.env.DISPLAY!, { viewport: null, args: ['--start-maximized'] })
        page = context.pages()[0] ?? (await context.newPage())
    }, 60_000)

    afterEach(async () => {
        await context.close()
        await site.close()
        rmSync(profile, { recursive: true, force: true })
    })

    // What recorder.live.test.ts shows the recorder writes down.
    const shown = (): TaughtStep[] => [
        { id: 's1', kind: 'open', target: new URL(site.url).host, url: site.url },
        { id: 's2', kind: 'fill', target: 'Email', value: 'office@example.com', signIn: true },
        { id: 's3', kind: 'secret', target: 'Password', signIn: true },
        { id: 's4', kind: 'click', target: 'Sign in', signIn: true },
        { id: 's5', kind: 'click', target: 'New event' },
        { id: 's6', kind: 'fill', target: 'Name', value: 'Alex Rivera, leave' },
        { id: 's7', kind: 'fill', target: 'Starts', value: 'Jun 12, 2027' },
        { id: 's8', kind: 'choose', target: 'Calendar', value: 'Team' },
        { id: 's9', kind: 'choose', target: 'Room', value: 'Blue room' },
        { id: 's10', kind: 'fill', target: 'Description', value: 'Away with the family' },
        { id: 's11', kind: 'check', target: 'Tell the team', checked: true },
        { id: 's12', kind: 'fill', target: 'Private note', value: 'nobody else' },
        { id: 's13', kind: 'click', target: 'Create' },
    ]
    const signIn = async () => {
        await page.goto(site.url)
        await page.locator('#email').fill('office@example.com')
        await page.locator('#password').fill('a password')
        await page.locator('button').click()
        await page.locator('a', { hasText: 'New event' }).waitFor()
    }
    const run = async (values: TaughtValues): Promise<PageStepsResult> => {
        const filled = stepsWith({ steps: shown(), changing: ['s6', 's7'] }, values)
        if ('problem' in filled) throw new Error(filled.problem)
        return replay(filled.steps)
    }
    const replay = (steps: TaughtStep[]) => replaySteps(context, steps, { stopBefore: async () => null })

    it('sends other values, twice in a row, signing in left out', async () => {
        await signIn()
        const first = await run({ Name: 'Sam Okafor, leave', Starts: 'Nov 3, 2028' })
        expect(first.reason).toBeUndefined()
        expect(first.steps.map(step => step.status)).toEqual(['done', 'skipped', 'skipped', 'skipped', ...Array.from({ length: 9 }, () => 'done')])
        expect((await run({ Name: 'Noor Haddad, leave', Starts: 'Feb 1, 2027' })).status).toBe('done')
        const same = { calendar: 'Team', room: 'Blue room', description: 'Away with the family', notify: 'yes' }
        expect(site.sent).toEqual([
            { name: 'Sam Okafor, leave', starts: 'Nov 3, 2028', ...same },
            { name: 'Noor Haddad, leave', starts: 'Feb 1, 2027', ...same },
        ])
    }, 120_000)

    it('stops at a field that was renamed, and says nothing was sent', async () => {
        await signIn()
        site.rename('Description', 'Notes')
        const result = await run({ Name: 'Sam Okafor, leave', Starts: 'Nov 3, 2028' })
        expect(result).toMatchObject({ status: 'stopped', nothingSent: true, reason: expect.stringContaining('"Description"') })
        expect(result.steps.at(-1)).toMatchObject({ target: 'Description', status: 'failed', problem: 'missing' })
        expect(site.sent).toEqual([])
    }, 90_000)

    it('stops where the site asks to sign in again', async () => {
        await signIn()
        site.signOut()
        const result = await run({ Name: 'Sam Okafor, leave', Starts: 'Nov 3, 2028' })
        expect(result).toMatchObject({ status: 'stopped', reason: expect.stringContaining('session expired') })
        expect(result.steps.at(-1)).toMatchObject({ target: 'Email', status: 'failed', problem: 'signedOut' })
        expect(await page.locator('#email').inputValue()).toBe('')
        expect(site.sent).toEqual([])
    }, 90_000)

    it('says a task that ends on signing in is done only while the coworker is signed in', async () => {
        await signIn()
        expect((await replay(shown().slice(0, 4))).steps.map(step => step.status)).toEqual(['done', 'skipped', 'skipped', 'skipped'])
        site.signOut()
        const result = await replay(shown().slice(0, 4))
        expect(result.status).toBe('stopped')
        expect(result.steps.at(-1)).toMatchObject({ target: 'Email', status: 'failed', problem: 'signedOut' })
    }, 90_000)

    it('stops at a card number rather than paying without it', async () => {
        await signIn()
        const result = await replay([
            { id: 'p1', kind: 'open', target: 'site', url: new URL('pay', site.url).href },
            { id: 'p2', kind: 'fill', target: 'Amount', value: '40' },
            { id: 'p3', kind: 'secret', target: 'Card number' },
            { id: 'p4', kind: 'click', target: 'Pay' },
        ])
        expect(result).toMatchObject({ status: 'stopped', nothingSent: true })
        expect(result.steps.at(-1)).toMatchObject({ target: 'Card number', problem: 'notKept' })
        expect(site.sent).toEqual([])
    }, 60_000)
})
