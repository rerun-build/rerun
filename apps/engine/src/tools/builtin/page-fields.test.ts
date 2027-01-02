import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import type { PageStepsResult, TaughtTask } from '@rerun/contracts'
import type { PageStep, RunSteps } from '../../desktop/page-steps.js'
import { vi } from 'vitest'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-page-fields-'))

const state = await vi.hoisted(async () => (await import('./__fixtures__/computer-fakes.js')).createComputerState())
const browser = vi.hoisted(() => {
    const page = { shown: 'https://calendar.example.com/new' }
    return {
        page,
        opened: [] as string[],
        steps: [] as unknown[],
        stops: [] as unknown[],
        failure: null as Error | null,
        window: true,
        held: '',
        reset() {
            page.shown = 'https://calendar.example.com/new'
            this.opened.length = 0
            this.steps.length = 0
            this.stops.length = 0
            this.failure = null
            this.window = true
            this.held = ''
        },
    }
})
const tab = {
    url: () => browser.page.shown,
    bringToFront: async () => {},
    goto: async (url: string) => {
        browser.opened.push(url)
        browser.page.shown = url
    },
    waitForLoadState: async () => {},
}
const context = { pages: () => [tab], newPage: async () => tab }

vi.mock('../../vault/runtime.js', async () => (await import('./__fixtures__/computer-fakes.js')).vaultRuntimeMock(state))
vi.mock('node:timers/promises', async () => (await import('./__fixtures__/computer-fakes.js')).timersMock(state))
vi.mock('../../desktop/control.js', async () => (await import('./__fixtures__/computer-fakes.js')).controlMock(state))
vi.mock('../../desktop/session.js', async () => (await import('./__fixtures__/computer-fakes.js')).sessionMock(state))
vi.mock('../../desktop/apps.js', async () => (await import('./__fixtures__/computer-fakes.js')).appsMock(state))
vi.mock('../../desktop/takeover.js', async () => ({
    ...(await import('./__fixtures__/computer-fakes.js')).takeoverMock(state),
    joinableBrowser: () => (browser.window || state.browserHolds > 0 ? Promise.resolve(context) : null),
}))
vi.mock('../url.js', async importOriginal => ({ ...(await importOriginal<typeof import('../url.js')>()), assertOpenableUrl: async () => {} }))
vi.mock('../../desktop/page-steps.js', async importOriginal => ({
    ...(await importOriginal<typeof import('../../desktop/page-steps.js')>()),
    shownPage: async () => tab,
    readFields: async () => ({ page: { url: browser.page.shown, title: 'New event' }, fields: [{ name: 'Name', kind: 'text', value: browser.held }], buttons: ['Create'] }),
    runPageSteps: async (_context: unknown, steps: PageStep[], { stopBefore }: RunSteps): Promise<PageStepsResult> => {
        if (browser.failure) throw browser.failure
        browser.steps.push(...steps)
        browser.stops.push(await stopBefore(tab as never, steps[0]!))
        return { status: 'done', steps: [], ...(browser.held ? { page: { url: `https://portal.test/?q=${encodeURIComponent(browser.held)}`, title: browser.held } } : {}) }
    },
}))

const { afterEach, beforeEach, describe, expect, it } = await import('vitest')
const { portalLogin, resetComputerState } = await import('./__fixtures__/computer-fakes.js')
const { ctxWith } = await import('./__fixtures__/computer-calls.js')
const { HUMAN_DRIVING, RUN_OVER, SCREEN_TAKEN, agentsOnScreen, takeScreen } = await import('../../desktop/screen-turn.js')
const { pageFieldTools } = await import('./page-fields.js')
const { keepDraft, saveTaughtTask } = await import('../../taught-tasks/store.js')
const { asSchema } = await import('ai')

type Built = ReturnType<typeof pageFieldTools>
let built: Built

const use = (config: Record<string, unknown> = {}, tasks: TaughtTask[] = []) => {
    const ctx = ctxWith()
    Object.assign(ctx.agent.config, config)
    return (built = pageFieldTools(ctx, tasks))
}
const defaultTools = () => ctxWith().agent.config.tools
const call = async (name: 'browser_read_fields' | 'browser_fill' | 'task_run', input: unknown) => {
    const answer = await (built.tools[name]!.execute as (input: unknown, options: unknown) => Promise<string>)(input, { toolCallId: 'c', messages: [] })
    expect(typeof answer).toBe('string')
    return JSON.parse(answer)
}
const fill = (...steps: unknown[]) => call('browser_fill', { steps })

beforeEach(() => {
    resetComputerState(state)
    browser.reset()
    use()
})
afterEach(() => built.release())

describe('browser_read_fields', () => {
    it('reads the page on the screen as it stands', async () => {
        expect(await call('browser_read_fields', {})).toMatchObject({ page: { url: 'https://calendar.example.com/new' }, buttons: ['Create'] })
        expect(browser.opened).toEqual([])
    })

    it('opens the page it is given, unless it is the one already shown', async () => {
        await call('browser_read_fields', { url: 'https://calendar.example.com/new#top' })
        expect(browser.opened).toEqual([])
        await call('browser_read_fields', { url: 'https://calendar.example.com/other' })
        expect(browser.opened).toEqual(['https://calendar.example.com/other'])
    })

    it('asks for a page when no window is open, and opens one for a url', async () => {
        browser.window = false
        expect(await call('browser_read_fields', {})).toMatchObject({ status: 'refused', reason: expect.stringContaining('No page is open') })
        expect(await call('browser_read_fields', { url: 'https://calendar.example.com/new' })).toHaveProperty('fields')
    })

    it('keeps to the sites the coworker may open, where it is sent and where it stands', async () => {
        use({ browserAllowedSites: ['example.com'] })
        expect(await call('browser_read_fields', { url: 'https://elsewhere.test/' })).toMatchObject({ status: 'refused', reason: expect.stringContaining('elsewhere.test') })
        expect(browser.opened).toEqual([])
        browser.page.shown = 'https://elsewhere.test/landed'
        expect(await fill({ action: 'click', name: 'Create' })).toMatchObject({ status: 'refused' })
        expect(browser.steps).toEqual([])
    })
})

describe('browser_fill', () => {
    it('hands every action over by the name of its field', async () => {
        await fill({ action: 'fill', name: 'Name', value: 'Sam' }, { action: 'choose', name: 'Calendar', selector: '#list', value: 'Team' }, { action: 'check', name: 'Tell the team' }, { action: 'uncheck', name: 'Private' }, { action: 'click', name: 'Create' })
        expect(browser.steps).toEqual([
            { kind: 'fill', target: 'Name', value: 'Sam' },
            { kind: 'choose', target: 'Calendar', selector: '#list', value: 'Team' },
            { kind: 'check', target: 'Tell the team', checked: true },
            { kind: 'check', target: 'Private', checked: false },
            { kind: 'click', target: 'Create' },
        ])
        expect(browser.stops).toEqual([null])
    })

    it('types a variable unseen, and does nothing without its value', async () => {
        state.vaultEnv = { SITE_PASSWORD: 'correct horse' }
        await fill({ action: 'fill', name: 'Password', secret: '${SITE_PASSWORD}' })
        expect(browser.steps).toEqual([{ kind: 'secret', target: 'Password', value: 'correct horse' }])
        expect(await fill({ action: 'fill', name: 'Name', value: 'Sam' }, { action: 'fill', name: 'Password', secret: 'OTHER_PASSWORD' })).toMatchObject({ status: 'refused', reason: expect.stringContaining('OTHER_PASSWORD') })
        expect(browser.steps).toHaveLength(1)
    })

    it('types the password of a login on its own site only, while the coworker may use its logins', async () => {
        state.vaultItems = [portalLogin('s3cret-of-portal')]
        const step = { action: 'fill', name: 'Password', secret: '${LOGIN_PORTAL_TEST_PASSWORD}' }
        built.release()
        use({ tools: { ...defaultTools(), logins: false } })
        expect(await fill(step)).toMatchObject({ status: 'refused', reason: expect.stringContaining('capability is off') })
        expect(browser.steps).toEqual([])
        built.release()
        use({ tools: defaultTools() })
        await fill(step)
        expect(browser.steps).toEqual([{ kind: 'secret', target: 'Password', value: 's3cret-of-portal', onlyAt: 'portal.test' }])
        state.vaultItems = [portalLogin('')]
        expect(await fill(step)).toMatchObject({ status: 'refused', reason: expect.stringContaining('holds no password') })
    })

    it('masks the password of a login a page shows back, however it is written', async () => {
        const password = 'p"a&s?s w<ord'
        state.vaultItems = [portalLogin(password)]
        browser.held = password
        const read = await call('browser_read_fields', {})
        expect(read.fields[0].value).toBe('••••••')
        const filled = await fill({ action: 'click', name: 'Create' })
        expect(filled.page).toEqual({ url: 'https://portal.test/?q=••••••', title: '••••••' })
    })

    it('asks for the value a step forgot', async () => {
        expect(await fill({ action: 'choose', name: 'Calendar' })).toMatchObject({ status: 'refused', reason: 'choose "Calendar" needs a value.' })
    })

    it('keeps its hands off while a person drives', async () => {
        state.driving = true
        expect(await fill({ action: 'click', name: 'Create' })).toEqual({ status: 'refused', steps: [], reason: HUMAN_DRIVING, cause: 'driving' })
    })

    it('takes the screen for the whole run and gives it back', async () => {
        await fill({ action: 'click', name: 'Create' })
        expect(agentsOnScreen()).toEqual(['a1'])
        built.release()
        expect(agentsOnScreen()).toEqual([])
        expect(state.browserHolds).toBe(0)
        expect(await fill({ action: 'click', name: 'Create' })).toMatchObject({ reason: RUN_OVER })
    })

    it('waits for another run, then leaves the screen to it', async () => {
        let free = () => {}
        await takeScreen('a1', {}, { onTaken: give => (free = give) })
        expect(await fill({ action: 'click', name: 'Create' })).toMatchObject({ status: 'refused', reason: SCREEN_TAKEN, cause: 'busy' })
        free()
    })

    it('says in one line why the browser failed', async () => {
        browser.failure = new Error('Target closed\nCall log:\n  - waiting')
        expect(await fill({ action: 'click', name: 'Create' })).toMatchObject({ status: 'refused', reason: 'Target closed' })
    })
})

describe('task_run', () => {
    it('is only there once a task is saved, and runs it with the values of this time', async () => {
        const { task } = await keepDraft('a1', [
            { id: 's1', kind: 'open', target: 'calendar.example.com', url: 'https://calendar.example.com/new' },
            { id: 's2', kind: 'fill', target: 'Name', value: 'Alex' },
        ])
        built.release()
        expect(use({}, [task]).tools).not.toHaveProperty('task_run')
        built.release()
        use({}, [await saveTaughtTask('a1', task.slug, { name: 'Add a leave', changing: ['s2'] })])
        expect(await call('task_run', { slug: task.slug, values: [{ field: 'Name', value: 'Sam' }] })).toEqual({ status: 'done', steps: [] })
        expect(browser.steps).toMatchObject([{ kind: 'open' }, { kind: 'fill', target: 'Name', value: 'Sam' }])
        const { properties } = (await asSchema(built.tools.task_run!.inputSchema).jsonSchema) as { properties: Record<string, unknown> }
        expect(properties.values).toMatchObject({ type: 'array', items: { properties: { field: {}, value: {} } } })
        state.vaultItems = [portalLogin('s3cret-of-portal')]
        browser.held = 's3cret-of-portal'
        expect((await call('task_run', { slug: task.slug, values: [{ field: 'Name', value: 'Sam' }] })).page).toEqual({ url: 'https://portal.test/?q=••••••', title: '••••••' })
        expect(await call('task_run', { slug: 'other', values: [] })).toMatchObject({ status: 'refused', reason: expect.stringContaining('other') })
    })
})
