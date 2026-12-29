// Must stay the first import: it registers the mocks the modules imported below are bound to.
import { boxConnection, claude, engine, rerun, resetAiConnectionsContract, restoreAiConnectionsContract } from './ai-connections-contract.harness'
import { aiConnectionsViewSchema, mobileApi } from '@rerun/contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import { EngineRequestError } from '@/lib/engine/client/errors'
import { mintAntigravitySignIn } from '@/lib/engine/sign-in-ticket'
import { callRoute, expectContract } from '@/test/mobile-contract'

beforeEach(resetAiConnectionsContract)
afterEach(restoreAiConnectionsContract)

describe('the Google AI plan sign-in of the mobile app', () => {
    const agy = boxConnection({ id: 'cnx-agy', name: 'Gemini', provider: 'antigravity', models: ['agy/gemini-4-hydrogen'] })
    const refusedBy = (status: number, code: string) => new EngineRequestError(`engine ${status}`, status, { method: 'POST', path: '/connections/antigravity/sign-in/agy-session-1/code', body: { error: 'refused', code } })

    beforeEach(() => {
        engine.supportsAntigravity.mockResolvedValue(true)
        engine.startAntigravitySignIn.mockResolvedValue({ signInId: 'agy-session-1', verificationUrl: 'https://accounts.google.com/o/oauth2/auth?prompt=consent+select_account', expiresAt: Date.now() + 600_000 })
        engine.submitAntigravitySignInCode.mockResolvedValue(agy)
    })

    it('offers the plan on a machine that runs it, to a build that knows it', async () => {
        vi.stubEnv('MOBILE_IOS_GROK_BUILD', '60')
        vi.stubEnv('MOBILE_IOS_ANTIGRAVITY_BUILD', '90')
        const { GET } = await import('@/app/api/v1/ai-connections/route')
        const view = (await expectContract(mobileApi.listAiConnections, await callRoute(GET, mobileApi.listAiConnections, { client: 'ios/1.9.0 (90)' }))) as z.infer<typeof aiConnectionsViewSchema>
        expect(view.addable.map(entry => entry.provider)).toEqual(['claude', 'codex', 'grok', 'antigravity', 'opencode', 'anthropic', 'openai', 'google', 'openrouter', 'custom'])
        expect(view.addable.find(entry => entry.provider === 'antigravity')).toMatchObject({ kind: 'plan', title: 'Google AI Pro or Ultra', suggestedName: 'Google AI', guide: null })
        const older = (await expectContract(mobileApi.listAiConnections, await callRoute(GET, mobileApi.listAiConnections, { client: 'ios/1.8.0 (84)' }))) as z.infer<typeof aiConnectionsViewSchema>
        expect(older.addable.map(entry => entry.provider)).not.toContain('antigravity')
    })

    it('starts the sign-in on the machine and hands the link out, the session sealed in the ticket', async () => {
        const { POST } = await import('@/app/api/v1/ai-connections/antigravity/start/route')
        const start = await expectContract(mobileApi.startAntigravitySignIn, await callRoute(POST, mobileApi.startAntigravitySignIn))
        expect(start).toMatchObject({ ticket: expect.any(String), verificationUrl: 'https://accounts.google.com/o/oauth2/auth?prompt=consent+select_account', expiresAt: expect.any(Number) })
        expect(JSON.stringify(start)).not.toContain('agy-session-1')
    })

    it('says the machine has to update first when its engine does not run the plan', async () => {
        engine.supportsAntigravity.mockResolvedValue(false)
        const { POST } = await import('@/app/api/v1/ai-connections/antigravity/start/route')
        const res = await callRoute(POST, mobileApi.startAntigravitySignIn)
        expect(await expectContract(mobileApi.startAntigravitySignIn, res, 400)).toMatchObject({ code: 'antigravityNeedsUpdate' })
        expect(engine.startAntigravitySignIn).not.toHaveBeenCalled()
    })

    it('hands the code to the machine, which creates the connection, and gives back only its id', async () => {
        const { POST } = await import('@/app/api/v1/ai-connections/antigravity/finish/route')
        const ticket = mintAntigravitySignIn('user-ada', 7, { signInId: 'agy-session-1', expiresAt: Date.now() + 600_000 })
        const done = await expectContract(mobileApi.finishAntigravitySignIn, await callRoute(POST, mobileApi.finishAntigravitySignIn, { body: { ticket, code: '4/0-code' } }))
        expect(done).toEqual({ connectionId: 'cnx-agy' })
        expect(engine.submitAntigravitySignInCode).toHaveBeenCalledWith(expect.anything(), 'agy-session-1', { code: '4/0-code', name: 'Google AI' })
        expect(engine.createConnection).not.toHaveBeenCalled()
    })

    it.each([
        [410, 'expired', 'antigravitySignInExpired'],
        [400, 'code_refused', 'antigravityCodeRefused'],
        [409, 'account_already_connected', 'antigravityAccountAlreadyConnected'],
    ])('reads the machine answering %s %s as %s', async (status, engineCode, code) => {
        engine.submitAntigravitySignInCode.mockRejectedValue(refusedBy(status, engineCode))
        const { POST } = await import('@/app/api/v1/ai-connections/antigravity/finish/route')
        const ticket = mintAntigravitySignIn('user-ada', 7, { signInId: 'agy-session-1', expiresAt: Date.now() + 600_000 })
        const res = await callRoute(POST, mobileApi.finishAntigravitySignIn, { body: { ticket, code: '4/0-code' } })
        expect(await expectContract(mobileApi.finishAntigravitySignIn, res, 400)).toMatchObject({ code })
    })

    it('refuses a ticket of another person, or one past its life, before the machine sees the code', async () => {
        const { POST } = await import('@/app/api/v1/ai-connections/antigravity/finish/route')
        const someoneElse = mintAntigravitySignIn('user-bob', 7, { signInId: 'agy-session-1', expiresAt: Date.now() + 600_000 })
        expect((await callRoute(POST, mobileApi.finishAntigravitySignIn, { body: { ticket: someoneElse, code: '4/0-code' } })).status).toBe(400)
        const expired = mintAntigravitySignIn('user-ada', 7, { signInId: 'agy-session-1', expiresAt: Date.now() + 5 })
        await new Promise(resolve => setTimeout(resolve, 20))
        const res = await callRoute(POST, mobileApi.finishAntigravitySignIn, { body: { ticket: expired, code: '4/0-code' } })
        expect(await expectContract(mobileApi.finishAntigravitySignIn, res, 400)).toMatchObject({ code: 'antigravitySignInExpired' })
        expect(engine.submitAntigravitySignInCode).not.toHaveBeenCalled()
    })

    it('signs an existing Google connection in again, and refuses to land on another provider', async () => {
        engine.listConnections.mockResolvedValue({ connections: [claude, rerun, agy], default: null, backups: { backups: [], rerunCreditLastResort: false }, routes: { enabled: false, routes: [] }, spaceRoutes: {} })
        const { POST } = await import('@/app/api/v1/ai-connections/antigravity/finish/route')
        const ticket = mintAntigravitySignIn('user-ada', 7, { signInId: 'agy-session-1', expiresAt: Date.now() + 600_000 })
        expect(await expectContract(mobileApi.finishAntigravitySignIn, await callRoute(POST, mobileApi.finishAntigravitySignIn, { body: { ticket, code: '4/0-code', connectionId: 'cnx-agy' } }))).toEqual({ connectionId: 'cnx-agy' })
        expect(engine.submitAntigravitySignInCode).toHaveBeenCalledWith(expect.anything(), 'agy-session-1', { code: '4/0-code', connectionId: 'cnx-agy' })
        const res = await callRoute(POST, mobileApi.finishAntigravitySignIn, { body: { ticket, code: '4/0-code', connectionId: 'cnx-claude' } })
        expect(await expectContract(mobileApi.finishAntigravitySignIn, res, 400)).toMatchObject({ code: 'signInOtherProvider' })
    })

    it('refuses a Google AI plan pasted as a key', async () => {
        const { POST } = await import('@/app/api/v1/ai-connections/route')
        const res = await callRoute(POST, mobileApi.createAiConnection, { body: { provider: 'antigravity', apiKey: 'refresh-token' } })
        expect(res.status).toBe(400)
        expect(engine.createConnection).not.toHaveBeenCalled()
    })
})
