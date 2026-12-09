import { vi } from 'vitest'

process.env.RERUN_PORT = '3000'

const state = await vi.hoisted(async () => (await import('./__fixtures__/computer-fakes.js')).createComputerState())
vi.mock('../../vault/runtime.js', async () => (await import('./__fixtures__/computer-fakes.js')).vaultRuntimeMock(state))
vi.mock('node:timers/promises', async () => (await import('./__fixtures__/computer-fakes.js')).timersMock(state))
vi.mock('../../desktop/control.js', async () => (await import('./__fixtures__/computer-fakes.js')).controlMock(state))
vi.mock('../../desktop/session.js', async () => (await import('./__fixtures__/computer-fakes.js')).sessionMock(state))
vi.mock('../../desktop/takeover.js', async () => (await import('./__fixtures__/computer-fakes.js')).takeoverMock(state))
vi.mock('../../desktop/apps.js', async () => (await import('./__fixtures__/computer-fakes.js')).appsMock(state))

const { afterEach, beforeEach, describe, expect, it } = await import('vitest')
const { resetComputerState } = await import('./__fixtures__/computer-fakes.js')
const { build, ctxWith, openApp, releaseAll, settled, toolOf } = await import('./__fixtures__/computer-calls.js')

beforeEach(() => resetComputerState(state))
afterEach(releaseAll)

describe('computer_open_app', () => {
    it('opens the browser as a window the run holds open, on the page it asked for', async () => {
        const built = build(ctxWith())
        expect((await settled(openApp(built, { app: 'browser', url: 'https://site.example/' }))).status).toBe('done')
        expect(state.browserUrls).toEqual(['https://site.example/'])
        expect(state.apps).toEqual(['browser'])
        expect(state.browserHolds).toBe(1)
        built.release()
        expect(state.browserHolds).toBe(0)
    })

    it('refuses to open the engine itself in the browser, saying so (RER-782)', async () => {
        const built = build(ctxWith())
        expect(await settled(openApp(built, { app: 'browser', url: 'http://127.0.0.1:3000/' }))).toEqual({ status: 'refused', reason: expect.stringContaining('is the Rerun engine of this machine') })
        expect(state.browserHolds).toBe(0)
        expect(state.browserUrls).toEqual([])
        expect(state.apps).toEqual([])
    })

    it('takes only an http(s) page for the browser', () => {
        const schema = toolOf(build(ctxWith()), 'computer_open_app').inputSchema
        expect(schema.safeParse({ app: 'browser', url: 'https://site.example/' }).success).toBe(true)
        expect(schema.safeParse({ app: 'browser' }).success).toBe(true)
        expect(schema.safeParse({ app: 'browser', url: 'file:///etc/passwd' }).success).toBe(false)
        expect(schema.safeParse({ app: 'browser', url: 'javascript:alert(1)' }).success).toBe(false)
    })

    it('opens the files and the terminal without holding a browser', async () => {
        const built = build(ctxWith())
        await settled(openApp(built, { app: 'files' }))
        await settled(openApp(built, { app: 'terminal' }))
        expect(state.apps).toEqual(['files', 'terminal'])
        expect(state.browserHolds).toBe(0)
    })

    it('keeps the terminal and the files behind the switches that already govern them', async () => {
        expect(await settled(openApp(build(ctxWith('a1', { shell: false })), { app: 'terminal' }))).toMatchObject({ status: 'refused', reason: expect.stringContaining('shell tool is disabled') })
        expect(await settled(openApp(build(ctxWith('a2', { filesystem: false })), { app: 'files' }))).toMatchObject({ status: 'refused', reason: expect.stringContaining('filesystem tool is disabled') })
        expect(state.apps).toEqual([])
    })
})
