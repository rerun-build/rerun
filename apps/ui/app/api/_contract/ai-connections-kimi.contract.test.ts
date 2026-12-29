// Must stay the first import: it registers the mocks the modules imported below are bound to.
import { boxConnection, claude, engine, rerun, resetAiConnectionsContract, restoreAiConnectionsContract } from './ai-connections-contract.harness'
import { aiConnectionsViewSchema, mobileApi, type KimiSignInStart } from '@rerun/contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import { EngineRequestError } from '@/lib/engine/client/errors'
import { mintKimiSignIn } from '@/lib/engine/sign-in-ticket'
import { callRoute, expectContract } from '@/test/mobile-contract'

beforeEach(resetAiConnectionsContract)
afterEach(() => {
    vi.useRealTimers()
    restoreAiConnectionsContract()
})

const SESSION = { signInId: 'kimi-session-1', verificationUrl: 'https://www.kimi.com/code/authorize_device?user_code=WXYZ-1234', userCode: 'WXYZ-1234', pollIntervalMs: 5_000 }
const LIST_DEFAULTS = { default: null, backups: { backups: [], rerunCreditLastResort: false }, routes: { enabled: false, routes: [] }, spaceRoutes: {} }

describe('the Kimi Code plan sign-in of the mobile app', () => {
    const kimi = boxConnection({ id: 'cnx-kimi', name: 'Kimi', provider: 'kimi', models: ['kimi/kimi-for-coding'] })
    const refusedBy = (status: number, code: string) => new EngineRequestError(`engine ${status}`, status, { method: 'POST', path: '/connections/kimi/sign-in/kimi-session-1/poll', body: { error: 'refused', code } })
    const ticketOf = (userId = 'user-ada', name = 'Kimi') => mintKimiSignIn(userId, 7, { signInId: 'kimi-session-1', expiresAt: Date.now() + 1_800_000, name })

    beforeEach(() => {
        engine.supportsKimi.mockResolvedValue(true)
        engine.startKimiSignIn.mockResolvedValue({ ...SESSION, expiresAt: Date.now() + 1_800_000 })
        engine.pollKimiSignIn.mockResolvedValue({ status: 'pending' })
    })

    it('offers the plan on a machine that runs it, to a build that knows it', async () => {
        vi.stubEnv('MOBILE_IOS_KIMI_BUILD', '95')
        const { GET } = await import('@/app/api/v1/ai-connections/route')
        const view = (await expectContract(mobileApi.listAiConnections, await callRoute(GET, mobileApi.listAiConnections, { client: 'ios/1.9.5 (95)' }))) as z.infer<typeof aiConnectionsViewSchema>
        expect(view.addable.map(entry => entry.provider)).toContain('kimi')
        expect(view.addable.find(entry => entry.provider === 'kimi')).toMatchObject({ kind: 'plan', suggestedName: 'Kimi', guide: null })
        const older = (await expectContract(mobileApi.listAiConnections, await callRoute(GET, mobileApi.listAiConnections, { client: 'ios/1.9.0 (94)' }))) as z.infer<typeof aiConnectionsViewSchema>
        expect(older.addable.map(entry => entry.provider)).not.toContain('kimi')
    })

    it("starts the sign-in on the machine and hands out Kimi's code and link, the session sealed in the ticket", async () => {
        const { POST } = await import('@/app/api/v1/ai-connections/kimi/start/route')
        const start = await expectContract(mobileApi.startKimiSignIn, await callRoute(POST, mobileApi.startKimiSignIn))
        expect(start).toMatchObject({ ticket: expect.any(String), userCode: 'WXYZ-1234', verificationUrl: SESSION.verificationUrl, pollIntervalMs: 5_000, expiresAt: expect.any(Number) })
        expect(JSON.stringify(start)).not.toContain('kimi-session-1')
    })

    it('says the machine has to update first when its engine does not run the plan', async () => {
        engine.supportsKimi.mockResolvedValue(false)
        const { POST } = await import('@/app/api/v1/ai-connections/kimi/start/route')
        const res = await callRoute(POST, mobileApi.startKimiSignIn)
        expect(await expectContract(mobileApi.startKimiSignIn, res, 400)).toMatchObject({ code: 'kimiNeedsUpdate' })
        expect(engine.startKimiSignIn).not.toHaveBeenCalled()
    })

    it('reads a machine that could not start the CLI as its own refusal', async () => {
        engine.startKimiSignIn.mockRejectedValue(refusedBy(503, 'runtime_unavailable'))
        const { POST } = await import('@/app/api/v1/ai-connections/kimi/start/route')
        const res = await callRoute(POST, mobileApi.startKimiSignIn)
        expect(await expectContract(mobileApi.startKimiSignIn, res, 400)).toMatchObject({ code: 'kimiRuntimeUnavailable' })
    })

    it('answers pending until Kimi approves, then the id of the connection the machine stored', async () => {
        const { POST } = await import('@/app/api/v1/ai-connections/kimi/poll/route')
        const ticket = ticketOf()
        expect(await expectContract(mobileApi.pollKimiSignIn, await callRoute(POST, mobileApi.pollKimiSignIn, { body: { ticket } }))).toEqual({ status: 'pending' })
        engine.pollKimiSignIn.mockResolvedValue({ status: 'connected', connectionId: 'cnx-kimi' })
        expect(await expectContract(mobileApi.pollKimiSignIn, await callRoute(POST, mobileApi.pollKimiSignIn, { body: { ticket } }))).toEqual({ status: 'connected', connectionId: 'cnx-kimi' })
        expect(engine.pollKimiSignIn).toHaveBeenCalledWith(expect.anything(), 'kimi-session-1', { name: 'Kimi' })
        expect(engine.createConnection).not.toHaveBeenCalled()
    })

    it('names a second Kimi account apart from the first, once at the start', async () => {
        engine.listConnections.mockResolvedValue({ connections: [claude, rerun, kimi], ...LIST_DEFAULTS })
        const start = (await expectContract(mobileApi.startKimiSignIn, await callRoute((await import('@/app/api/v1/ai-connections/kimi/start/route')).POST, mobileApi.startKimiSignIn))) as KimiSignInStart
        const { POST } = await import('@/app/api/v1/ai-connections/kimi/poll/route')
        await expectContract(mobileApi.pollKimiSignIn, await callRoute(POST, mobileApi.pollKimiSignIn, { body: { ticket: start.ticket } }))
        expect(engine.pollKimiSignIn).toHaveBeenCalledWith(expect.anything(), 'kimi-session-1', { name: 'Kimi 2' })
        expect(engine.listConnections).toHaveBeenCalledTimes(1)
    })

    it.each([
        [410, 'expired', 'kimiSignInExpired'],
        [409, 'account_already_connected', 'kimiAccountAlreadyConnected'],
        [429, 'busy', 'kimiSignInBusy'],
        [503, 'runtime_unavailable', 'kimiRuntimeUnavailable'],
        [400, 'not_kimi', 'signInOtherProvider'],
    ])('reads the machine answering %s %s as %s', async (status, engineCode, code) => {
        engine.pollKimiSignIn.mockRejectedValue(refusedBy(status, engineCode))
        const { POST } = await import('@/app/api/v1/ai-connections/kimi/poll/route')
        const res = await callRoute(POST, mobileApi.pollKimiSignIn, { body: { ticket: ticketOf() } })
        expect(await expectContract(mobileApi.pollKimiSignIn, res, 400)).toMatchObject({ code })
    })

    it('refuses a ticket of another person, or one past its life, before the machine is polled', async () => {
        const { POST } = await import('@/app/api/v1/ai-connections/kimi/poll/route')
        expect((await callRoute(POST, mobileApi.pollKimiSignIn, { body: { ticket: ticketOf('user-bob') } })).status).toBe(400)
        vi.useFakeTimers({ toFake: ['Date'] })
        const ticket = ticketOf()
        vi.setSystemTime(Date.now() + 33 * 60_000)
        const res = await callRoute(POST, mobileApi.pollKimiSignIn, { body: { ticket } })
        expect(await expectContract(mobileApi.pollKimiSignIn, res, 400)).toMatchObject({ code: 'kimiSignInExpired' })
        expect(engine.pollKimiSignIn).not.toHaveBeenCalled()
    })

    it('signs an existing Kimi connection in again, and refuses to land on another provider', async () => {
        engine.listConnections.mockResolvedValue({ connections: [claude, rerun, kimi], ...LIST_DEFAULTS })
        engine.pollKimiSignIn.mockResolvedValue({ status: 'connected', connectionId: 'cnx-kimi' })
        const { POST } = await import('@/app/api/v1/ai-connections/kimi/poll/route')
        const ticket = ticketOf()
        expect(await expectContract(mobileApi.pollKimiSignIn, await callRoute(POST, mobileApi.pollKimiSignIn, { body: { ticket, connectionId: 'cnx-kimi' } }))).toEqual({ status: 'connected', connectionId: 'cnx-kimi' })
        expect(engine.pollKimiSignIn).toHaveBeenCalledWith(expect.anything(), 'kimi-session-1', { connectionId: 'cnx-kimi' })
        const res = await callRoute(POST, mobileApi.pollKimiSignIn, { body: { ticket, connectionId: 'cnx-claude' } })
        expect(await expectContract(mobileApi.pollKimiSignIn, res, 400)).toMatchObject({ code: 'signInOtherProvider' })
        expect(engine.pollKimiSignIn).toHaveBeenCalledTimes(1)
    })

    it('refuses a Kimi Code plan pasted as a key', async () => {
        const { POST } = await import('@/app/api/v1/ai-connections/route')
        const res = await callRoute(POST, mobileApi.createAiConnection, { body: { provider: 'kimi', apiKey: 'refresh-token' } })
        expect(res.status).toBe(400)
        expect(engine.createConnection).not.toHaveBeenCalled()
    })
})
