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
const { portalLogin, resetComputerState } = await import('./__fixtures__/computer-fakes.js')
const { act, build, ctxWith, releaseAll, settled, toolOf } = await import('./__fixtures__/computer-calls.js')

beforeEach(() => resetComputerState(state))
afterEach(releaseAll)

// Typing on the screen: long text in pieces, variables of the coworker and of the Vault, and the
// filler a model puts in every field.
describe('computer', () => {
    it('types a long text in pieces and stops where a person takes the screen', async () => {
        const built = build(ctxWith())
        const text = 'x'.repeat(100)
        expect((await settled(act(built, { action: 'type', text }))).status).toBe('done')
        expect(state.calls.map(([, chunk]) => (chunk as string).length)).toEqual([40, 40, 20])
        state.calls.length = 0
        state.drivingAfterTyped = 1
        expect(await settled(act(built, { action: 'type', text }))).toMatchObject({ status: 'refused', reason: expect.stringContaining('driving your screen') })
        expect(state.calls).toHaveLength(1)
    })

    it('cuts the pieces between characters, so an emoji on the boundary arrives whole', async () => {
        const built = build(ctxWith())
        const text = `${'x'.repeat(39)}😀Grüße`
        expect((await settled(act(built, { action: 'type', text }))).status).toBe('done')
        expect(state.calls).toEqual([
            ['type', `${'x'.repeat(39)}😀`],
            ['type', 'Grüße'],
        ])
    })

    it('types a coworker variable into the page without the value entering the tool call or its result', async () => {
        const built = build(ctxWith('a1', {}, {}, { ATLANTIC_TOKEN: '839201' }))
        const result = await settled(act(built, { action: 'type', secret: 'ATLANTIC_TOKEN' }))
        expect(result.status).toBe('done')
        expect(state.calls).toEqual([['type', '839201']])
        expect(JSON.stringify(result)).not.toContain('839201')
    })

    it('types a variable the Vault gives the coworker the same way', async () => {
        state.vaultEnv = { BANK_PASSWORD: 'vault-value' }
        const built = build(ctxWith('a1', {}, {}, { BANK_PASSWORD: 'stale-value' }))
        expect((await settled(act(built, { action: 'type', secret: 'BANK_PASSWORD' }))).status).toBe('done')
        expect(state.calls).toEqual([['type', 'vault-value']])
    })

    it('never types the password of a login, whatever the text beside it, and points to browser_fill', async () => {
        state.vaultItems = [portalLogin('s3cret-of-portal')]
        const built = build(ctxWith('a1', { logins: true }))
        expect(await settled(act(built, { action: 'type', secret: 'LOGIN_PORTAL_TEST_PASSWORD' }))).toEqual({ status: 'refused', reason: expect.stringMatching(/portal\.test.*browser_fill/) })
        expect(await settled(act(built, { action: 'type', text: 'hello', secret: '${LOGIN_PORTAL_TEST_PASSWORD}' }))).toMatchObject({ status: 'refused', reason: expect.stringContaining('text or secret, not both') })
        expect(state.calls).toEqual([])
    })

    it('reads a variable written as ${KEY} like its bare name', async () => {
        const built = build(ctxWith('a1', {}, {}, { ATLANTIC_TOKEN: '839201' }))
        expect((await settled(act(built, { action: 'type', secret: '${ATLANTIC_TOKEN}' }))).status).toBe('done')
        expect(state.calls).toEqual([['type', '839201']])
    })

    it('refuses a variable that was never filled and points to request_secret', async () => {
        const built = build(ctxWith('a1', {}, {}, { EMPTY_TOKEN: '' }))
        for (const secret of ['MISSING_TOKEN', 'EMPTY_TOKEN']) {
            expect(await settled(act(built, { action: 'type', secret }))).toEqual({ status: 'refused', reason: expect.stringMatching(new RegExp(`${secret}.*request_secret`)) })
        }
        expect(state.calls).toEqual([])
    })

    it('refuses text next to a real variable instead of guessing which one to type, and says how to retry', async () => {
        const built = build(ctxWith('a1', {}, {}, { ATLANTIC_TOKEN: '839201' }))
        for (const secret of ['ATLANTIC_TOKEN', '${ATLANTIC_TOKEN}']) {
            expect(await settled(act(built, { action: 'type', text: 'hello', secret }))).toEqual({ status: 'refused', reason: expect.stringMatching(/^type takes text or secret, not both: send only text .* or only secret with an empty text/) })
        }
        expect(state.calls).toEqual([])
    })

    it('types the text next to the filler secret a model puts in every field', async () => {
        const built = build(ctxWith('a1', {}, {}, { ATLANTIC_TOKEN: '839201' }))
        for (const secret of ['', 'X', '.', ',', 'IGNORED', '/dev/null', 'toString']) {
            expect(await settled(act(built, { action: 'type', text: 'https://yorby.ai', secret }))).toMatchObject({ status: 'done' })
        }
        expect(state.calls.filter(([name]) => name === 'type').map(([, typed]) => typed)).toEqual(Array(7).fill('https://yorby.ai'))
    })

    it('takes an empty secret in the schema, in a series too', () => {
        const schema = toolOf(build(ctxWith()), 'computer').inputSchema
        expect(schema.safeParse({ action: 'type', text: 'hello', secret: '' }).success).toBe(true)
        expect(schema.safeParse({ action: 'left_click', coordinate: [1, 1], followed_by: [{ action: 'type', text: 'hello', secret: '' }] }).success).toBe(true)
    })

    it('refuses a secret that is not the name of a variable and points to text', async () => {
        const built = build(ctxWith('a1', {}, {}, { ATLANTIC_TOKEN: '839201' }))
        for (const text of [undefined, '']) {
            expect(await settled(act(built, { action: 'type', text, secret: 'https://yorby.ai' }))).toEqual({ status: 'refused', reason: 'secret takes the name of a variable. Put the text to type in text.' })
        }
        expect(state.calls).toEqual([])
    })

    it('types a variable next to an empty text without its value entering the result', async () => {
        const built = build(ctxWith('a1', {}, {}, { ATLANTIC_TOKEN: '839201' }))
        const result = await settled(act(built, { action: 'type', text: '', secret: 'ATLANTIC_TOKEN' }))
        expect(result.status).toBe('done')
        expect(state.calls).toEqual([['type', '839201']])
        expect(JSON.stringify(result)).not.toContain('839201')
    })

    it('types a long secret in pieces and stops where a person takes the screen', async () => {
        const built = build(ctxWith('a1', {}, {}, { LONG_SECRET: 'y'.repeat(100) }))
        expect((await settled(act(built, { action: 'type', secret: 'LONG_SECRET' }))).status).toBe('done')
        expect(state.calls.map(([, chunk]) => (chunk as string).length)).toEqual([40, 40, 20])
        state.calls.length = 0
        state.drivingAfterTyped = 1
        expect(await settled(act(built, { action: 'type', secret: 'LONG_SECRET' }))).toMatchObject({ status: 'refused', reason: expect.stringContaining('driving your screen') })
        expect(state.calls).toHaveLength(1)
    })

    describe('followed_by', () => {
        it('types a variable without its value entering the call or its result', async () => {
            const built = build(ctxWith('a1', {}, {}, { ATLANTIC_TOKEN: '839201' }))
            const result = await settled(act(built, { action: 'left_click', coordinate: [1, 1], followed_by: [{ action: 'type', secret: 'ATLANTIC_TOKEN' }] }))
            expect(state.calls.at(-1)).toEqual(['type', '839201'])
            expect(JSON.stringify(result)).not.toContain('839201')
        })

        it('types the text of a step that fills every field with filler, as a model sent it', async () => {
            const built = build(ctxWith('a1', {}, {}, { ATLANTIC_TOKEN: '839201' }))
            const filled = { secret: 'X', duration: 0 }
            const result = await settled(act(built, { action: 'key', text: 'ctrl+l', ...filled, coordinate: [0, 0], scroll_amount: 1, followed_by: [{ action: 'type', text: 'https://yorby.ai', ...filled }, { action: 'key', text: 'Return', ...filled }] }))
            expect(result).toMatchObject({ status: 'done' })
            expect(state.calls).toEqual([['key', 'ctrl+l'], ['type', 'https://yorby.ai'], ['key', 'Return']])
        })
    })
})
