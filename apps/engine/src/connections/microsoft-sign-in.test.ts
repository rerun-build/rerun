import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-ms-sign-in-'))

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { LoadedConnection } from './types.js'

// The heavy neighbours of the sign-in: the licence probe, the Copilot Studio agent, and the store. The
// test drives the device code state machine and Entra's answers, mocked below on `fetch`.
const store = vi.hoisted(() => ({ createConnection: vi.fn(), updateConnectionKeys: vi.fn() }))
const registry = vi.hoisted(() => ({ getConnection: vi.fn(), listConnections: vi.fn() }))
vi.mock('./store.js', () => store)
vi.mock('./registry.js', () => registry)
vi.mock('./microsoft-models.js', () => ({ MICROSOFT_MODELS_KEY: 'MICROSOFT_MODELS', probeCopilotModels: vi.fn(async () => ({ served: ['copilot/gpt-5.6-think'], throttled: false })) }))
vi.mock('./microsoft-agent.js', () => ({ provisionCopilotAgent: vi.fn(async () => 'T.bot.gpt.default') }))
vi.mock('./cli-models.js', () => ({ recordCliModels: vi.fn() }))

const { startMicrosoftSignIn, microsoftSignInStatus, cancelMicrosoftSignIn, MicrosoftSignInError } = await import('./microsoft-sign-in.js')
const { logger } = await import('../lib/logger.js')

const jwt = (claims: Record<string, unknown>) => `e30.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600, upn: 'alex@contoso.example', ...claims })).toString('base64url')}.sig`

// Entra's answers, keyed by what the token poll should do next. Each test sets `tokenAnswer` before it.
let tokenAnswer: { status: number; body: Record<string, unknown> }
const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input)
    if (url.endsWith('/oauth2/v2.0/devicecode')) return Response.json({ device_code: 'dc-1', user_code: 'ABCD-EFGH', verification_uri: 'https://login.microsoft.com/device', expires_in: 900, interval: 5 })
    if (url.endsWith('/oauth2/v2.0/token')) {
        const grant = new URLSearchParams(String(init?.body)).get('grant_type')
        // The swap of the Office refresh token for the chat client's token.
        if (grant === 'refresh_token') return Response.json({ access_token: jwt({}), refresh_token: 'chat-refresh', expires_in: 3600, token_type: 'Bearer' })
        return new Response(JSON.stringify(tokenAnswer.body), { status: tokenAnswer.status, headers: { 'content-type': 'application/json' } })
    }
    throw new Error(`unexpected fetch ${url}`)
})

async function settleUntilDone(signInId: string, max = 10): Promise<void> {
    for (let i = 0; i < max && microsoftSignInStatus(signInId).state !== 'connected' && microsoftSignInStatus(signInId).state !== 'failed'; i++) {
        await vi.advanceTimersByTimeAsync(5_000)
    }
}

beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', fetchMock)
    tokenAnswer = { status: 200, body: { access_token: jwt({}), refresh_token: 'office-refresh', expires_in: 3600, token_type: 'Bearer' } }
    store.createConnection.mockImplementation(async (input: { name: string }, id = 'cnx-ms') => ({ id, config: { provider: 'microsoft', name: input.name, models: [] }, env: {} }) as unknown as LoadedConnection)
    store.updateConnectionKeys.mockResolvedValue([])
    registry.getConnection.mockImplementation(async (id: string) => ({ id, config: { provider: 'microsoft', name: 'Copilot' }, env: {} }) as unknown as LoadedConnection)
    registry.listConnections.mockResolvedValue([])
})

afterEach(() => {
    vi.runOnlyPendingTimers()
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.clearAllMocks()
})

describe('a Microsoft 365 Copilot device code sign-in on the box', () => {
    it('hands back the code to type on Microsoft', async () => {
        const start = await startMicrosoftSignIn({})
        expect(start.userCode).toBe('ABCD-EFGH')
        expect(start.verificationUrl).toBe('https://login.microsoft.com/device')
        expect(start.pollIntervalMs).toBe(5_000)
        expect(microsoftSignInStatus(start.signInId).state).toBe('waiting')
        cancelMicrosoftSignIn(start.signInId)
    })

    it('makes a new connection once the person approves', async () => {
        const start = await startMicrosoftSignIn({ name: 'Copilot (Alex)' })
        await settleUntilDone(start.signInId)
        const status = microsoftSignInStatus(start.signInId)
        expect(status.state).toBe('connected')
        expect(store.createConnection).toHaveBeenCalledWith(expect.objectContaining({ provider: 'microsoft', name: 'Copilot (Alex)', keys: expect.objectContaining({ MICROSOFT_ACCOUNT: 'alex@contoso.example' }) }), expect.any(String))
        // The id the box minted for the connection is the one the status reports.
        expect(status.connectionId).toBe(store.createConnection.mock.calls[0]![1])
    })

    it('asks for the code and polls on organizations, and redeems the grant on common', async () => {
        const start = await startMicrosoftSignIn({})
        await settleUntilDone(start.signInId)
        const posted = fetchMock.mock.calls.map(([input, init]) => ({ url: String(input), grant: new URLSearchParams(String(init?.body)).get('grant_type') }))
        expect(posted.find(call => call.url.endsWith('/devicecode'))?.url).toBe('https://login.microsoftonline.com/organizations/oauth2/v2.0/devicecode')
        expect(posted.find(call => call.grant === 'urn:ietf:params:oauth:grant-type:device_code')?.url).toBe('https://login.microsoftonline.com/organizations/oauth2/v2.0/token')
        expect(posted.find(call => call.grant === 'refresh_token')?.url).toBe('https://login.microsoftonline.com/common/oauth2/v2.0/token')
    })

    it('signs an existing connection in again rather than making a second one', async () => {
        const start = await startMicrosoftSignIn({ connectionId: 'cnx-old' })
        await settleUntilDone(start.signInId)
        expect(microsoftSignInStatus(start.signInId)).toMatchObject({ state: 'connected', connectionId: 'cnx-old' })
        expect(store.createConnection).not.toHaveBeenCalled()
        expect(store.updateConnectionKeys).toHaveBeenCalledWith('cnx-old', expect.objectContaining({ set: expect.objectContaining({ MICROSOFT_ACCOUNT: 'alex@contoso.example' }) }))
    })

    it('fails when the person declines the sign-in', async () => {
        tokenAnswer = { status: 400, body: { error: 'authorization_declined' } }
        const start = await startMicrosoftSignIn({})
        await settleUntilDone(start.signInId)
        expect(microsoftSignInStatus(start.signInId)).toMatchObject({ state: 'failed', error: 'declined' })
    })

    it('fails with its own code when the tenant blocks the device code flow', async () => {
        tokenAnswer = { status: 400, body: { error: 'access_denied', error_codes: [53003] } }
        const start = await startMicrosoftSignIn({})
        await settleUntilDone(start.signInId)
        expect(microsoftSignInStatus(start.signInId)).toMatchObject({ state: 'failed', error: 'code_blocked' })
    })

    it('writes an unapproved code that expires in the log, once', async () => {
        const warn = vi.spyOn(logger, 'warn')
        tokenAnswer = { status: 400, body: { error: 'authorization_pending' } }
        await startMicrosoftSignIn({})
        await vi.advanceTimersByTimeAsync(16 * 60_000)
        expect(warn.mock.calls.filter(([, message]) => message === 'microsoft sign-in expired unapproved')).toHaveLength(1)
        expect(store.createConnection).not.toHaveBeenCalled()
        warn.mockRestore()
    })

    it('turns away a connection that is not Microsoft', async () => {
        registry.getConnection.mockResolvedValueOnce({ id: 'cnx-grok', config: { provider: 'grok' }, env: {} } as unknown as LoadedConnection)
        await expect(startMicrosoftSignIn({ connectionId: 'cnx-grok' })).rejects.toMatchObject({ code: 'not_microsoft' })
        expect(MicrosoftSignInError).toBeDefined()
    })

    it('refuses an account already connected, and makes no connection', async () => {
        registry.listConnections.mockResolvedValue([{ id: 'cnx-a', config: { provider: 'microsoft', name: 'Copilot' }, env: { MICROSOFT_ACCOUNT: 'alex@contoso.example' } } as unknown as LoadedConnection])
        const start = await startMicrosoftSignIn({})
        await settleUntilDone(start.signInId)
        expect(microsoftSignInStatus(start.signInId)).toMatchObject({ state: 'failed', error: 'account_already_connected' })
        expect(store.createConnection).not.toHaveBeenCalled()
    })

    it('stops polling once cancelled', async () => {
        const start = await startMicrosoftSignIn({})
        cancelMicrosoftSignIn(start.signInId)
        expect(() => microsoftSignInStatus(start.signInId)).toThrow()
        await vi.advanceTimersByTimeAsync(10_000)
        expect(store.createConnection).not.toHaveBeenCalled()
    })
})
