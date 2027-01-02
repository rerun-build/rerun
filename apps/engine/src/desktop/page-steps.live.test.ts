// Against a real Chromium on a real X display, like recorder.live.test.ts beside it:
//
//   RERUN_LIVE=1 xvfb-run -a pnpm --filter rerun-engine exec vitest run src/desktop/page-steps.live.test.ts
//
// A form whose list, calendar and description are home-made is filled in by the names of its fields (RER-1050).
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import type { BrowserContext, Page } from 'patchright'
import type { PageStep } from './page-steps.js'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-page-steps-live-'))

const { afterEach, beforeEach, describe, expect, it } = await import('vitest')
const { launchContext } = await import('../tools/builtin/browser.js')
const { FORM_NOT_SENT, readFields, runPageSteps } = await import('./page-steps.js')
const { openLeaveSite } = await import('./__fixtures__/leave-site.js')

const LIVE = process.env.RERUN_LIVE === '1' && !!process.env.DISPLAY

const LEAVE: PageStep[] = [
    { kind: 'fill', target: 'Name', value: 'Sam Okafor, leave' },
    { kind: 'fill', target: 'Starts', value: 'Nov 3, 2028' },
    { kind: 'choose', target: 'Calendar', value: 'Team' },
    { kind: 'choose', target: 'Room', value: 'Blue room' },
    { kind: 'fill', target: 'Description', value: 'Away with the family' },
    { kind: 'check', target: 'Tell the team', checked: true },
    { kind: 'fill', target: 'Private note', value: 'nobody else' },
]
const CREATE: PageStep = { kind: 'click', target: 'Create' }

describe.skipIf(!LIVE)('steps done on a page by the name of its fields', () => {
    let context: BrowserContext
    let page: Page
    let profile: string
    let site: Awaited<ReturnType<typeof openLeaveSite>>

    beforeEach(async () => {
        profile = mkdtempSync(resolve(tmpdir(), 'rerun-page-steps-profile-'))
        site = await openLeaveSite({ asksPassword: false })
        context = await launchContext(profile, process.env.DISPLAY!, { viewport: null, args: ['--start-maximized'] })
        page = context.pages()[0] ?? (await context.newPage())
        await page.goto(`${site.url}new`)
    }, 60_000)

    afterEach(async () => {
        await context.close()
        await site.close()
        rmSync(profile, { recursive: true, force: true })
    })

    const run = (steps: PageStep[], { holdSubmit = false } = {}) => runPageSteps(context, steps, { stopBefore: async () => null, patienceMs: 1_000, holdSubmit })

    it('reads every field by its name, the frame included', async () => {
        const { fields, buttons } = await readFields(page)
        expect(fields.map(({ name, kind }) => [name, kind])).toEqual(expect.arrayContaining([['Name', 'text'], ['Starts', 'text'], ['Calendar', 'list'], ['Room', 'list'], ['Description', 'multiline'], ['Tell the team', 'checkbox'], ['Private note', 'text']]))
        expect(fields.find(({ name }) => name === 'Room')?.options).toEqual(['None', 'Blue room'])
        expect(buttons).toContain('Create')
    }, 60_000)

    it('keeps a code or a card to itself, not every field with a pin or a time in its name', async () => {
        const inputs = { 'One-time code': 'inputmode=numeric', PIN: 'type=tel', 'Card number': '', 'Pin colour': '', 'One-time payment': '' }
        await page.setContent(Object.entries(inputs).map(([name, attributes]) => `<label>${name} <input ${attributes} value="1234"></label>`).join(''))
        const { fields } = await readFields(page)
        expect(fields.map(({ name, value }) => [name, value])).toEqual([['One-time code', 'filled'], ['PIN', 'filled'], ['Card number', 'filled'], ['Pin colour', '1234'], ['One-time payment', '1234']])
    }, 60_000)

    it('fills in the whole form, a date almost two years away included, and sends it', async () => {
        const result = await run([...LEAVE, CREATE])
        expect(result.reason).toBeUndefined()
        expect(result.status).toBe('done')
        expect(site.sent).toEqual([{ name: 'Sam Okafor, leave', starts: 'Nov 3, 2028', calendar: 'Team', room: 'Blue room', description: 'Away with the family', notify: 'yes' }])
    }, 90_000)

    it('reads the values back instead of sending the form it just filled in', async () => {
        const result = await run([LEAVE[0]!, CREATE], { holdSubmit: true })
        expect(result).toMatchObject({ status: 'stopped', reason: FORM_NOT_SENT, steps: [{ target: 'Name', value: 'Sam Okafor, leave', status: 'done' }] })
        expect(site.sent).toEqual([])
        expect(await run([CREATE], { holdSubmit: true })).toMatchObject({ status: 'done' })
        expect(site.sent).toHaveLength(1)
    }, 60_000)

    it('stops on a field that was renamed, its old selector or not, and clicks nothing after it', async () => {
        site.rename('>Calendar<', '>Team calendar<')
        await page.goto(`${site.url}new`)
        const result = await run([LEAVE[0]!, { kind: 'choose', target: 'Calendar', selector: '#list', value: 'Team' }, CREATE])
        expect(result.status).toBe('stopped')
        expect(result.steps.map(({ target, status }) => [target, status])).toEqual([['Name', 'done'], ['Calendar', 'failed']])
        expect(result.steps[1]).toHaveProperty('problem', 'missing')
        expect(result.reason).toContain('Team calendar')
        expect(site.sent).toEqual([])
    }, 60_000)

    it('says what a list offers when the choice is not in it', async () => {
        expect((await run([{ kind: 'choose', target: 'Room', value: 'Red room' }])).reason).toContain('"Blue room"')
        expect((await run([{ kind: 'choose', target: 'Calendar', value: 'Holidays' }])).reason).toContain('"Team"')
    }, 60_000)

    it('never reads a password back, nor takes one in clear', async () => {
        await site.close()
        site = await openLeaveSite()
        await page.goto(site.url)
        expect((await run([{ kind: 'fill', target: 'Password', value: 'in clear' }])).reason).toContain('secret')
        const result = await run([{ kind: 'secret', target: 'Password', value: 'correct horse battery' }])
        expect(result.status).toBe('done')
        const read = await readFields(page)
        expect(read.fields.find(({ name }) => name === 'Password')?.value).toBe('filled')
        expect(JSON.stringify([result, read])).not.toContain('correct horse')
    }, 60_000)

    it('types the password of a login in a hidden field of its own site over https, and nowhere else', async () => {
        const form = '<label>Password <input id="hidden" type="password"></label><label>Nickname <input id="shown"></label><label>Short password <input id="short" type="password" maxlength="8"></label>'
        const frame = '<iframe src="https://elsewhere.test/form" width="600" height="200"></iframe>'
        for (const host of ['https://portal.test', 'https://login.portal.test', 'http://portal.test', 'https://elsewhere.test', 'https://portal.test.evil.test']) {
            await context.route(`${host}/**`, route => route.fulfill({ contentType: 'text/html', body: route.request().url().endsWith('/framed') ? frame : form }))
        }
        const password = 'correct-horse-battery'
        const type = async (url: string, target = 'Password') => {
            await page.goto(url)
            return run([{ kind: 'secret', target, value: password, onlyAt: 'portal.test' }])
        }
        for (const url of ['https://portal.test/form', 'https://login.portal.test/form']) {
            expect(await type(url), url).toMatchObject({ status: 'done' })
            expect(await page.inputValue('#hidden')).toBe(password)
        }
        for (const url of ['http://portal.test/form', 'https://elsewhere.test/form', 'https://portal.test.evil.test/form', 'https://portal.test/framed']) {
            const result = await type(url)
            expect(result, url).toMatchObject({ status: 'stopped', reason: expect.stringContaining('the only site') })
            expect(JSON.stringify(result)).not.toContain(password)
            for (const at of page.frames()) for (const field of await at.$$('input')) expect(await field.inputValue(), url).toBe('')
        }
        expect((await type('https://portal.test/form', 'Nickname')).reason).toContain('hides what is typed')
        expect((await type('https://portal.test/form', 'Short password')).reason).toContain('8 characters at most')
    }, 90_000)
})
