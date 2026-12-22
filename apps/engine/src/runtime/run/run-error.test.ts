import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-run-error-'))

const machine = vi.hoisted(() => ({ diskShort: false, busy: false }))

vi.mock('../resources/monitor.js', async importOriginal => ({
    ...(await importOriginal<typeof import('../resources/monitor.js')>()),
    diskIsShortNow: () => machine.diskShort,
    machineIsBusy: () => machine.busy,
}))

const { afterEach, describe, expect, it } = await import('vitest')
const { GROK_NO_SUBSCRIPTION, KIMI_NO_PLAN, KIMI_LIMIT, OPENAI_API_CREDITS_USED_UP, RUN_ERROR_CODES } = await import('@rerun/contracts')
const { DISK_FULL_MESSAGE } = await import('../resources/disk.js')
const { MACHINE_BUSY_MESSAGE } = await import('../resources/monitor.js')
const { explainRunError } = await import('./run-error.js')

type Provider = import('@rerun/contracts').Provider

const on = (provider: Provider, connection: unknown = null) => ({ provider, connection: connection as never })

describe('explainRunError', () => {
    afterEach(() => {
        machine.diskShort = false
        machine.busy = false
    })

    it('keeps an error it has nothing to add to', () => {
        const error = new Error('boom')
        expect(explainRunError({ error }, on('anthropic'), undefined)).toEqual({ error, errorCode: null, outOfCredits: false })
    })

    it('reads a 401 on a Claude token renewed under the run as an interruption', () => {
        const connection = { id: 'cnx', env: { CLAUDE_CODE_OAUTH_TOKEN: 'renewed' }, config: {} }
        const explained = explainRunError({ error: new Error('401'), errorCode: RUN_ERROR_CODES.unauthorized }, on('claude', connection), 'spawned')
        expect(explained.errorCode).toBe(RUN_ERROR_CODES.authRenewed)
        expect(String(explained.error)).toContain('Claude sign-in renewed during the run')

        expect(explainRunError({ error: new Error('401'), errorCode: RUN_ERROR_CODES.unauthorized }, on('anthropic', connection), 'spawned').errorCode).toBe(RUN_ERROR_CODES.unauthorized)
    })

    it('names the custom endpoint it could not reach, and no other provider', () => {
        const connection = { id: 'cnx', env: {}, config: { baseUrl: 'http://10.255.255.1:11434/v1' } }
        const error = new Error('connect ECONNREFUSED 10.255.255.1:11434')
        expect(String(explainRunError({ error }, on('custom', connection), undefined).error)).toContain('Could not reach the custom endpoint at 10.255.255.1:11434 (ECONNREFUSED)')
        expect(explainRunError({ error }, on('openai', connection), undefined).error).toBe(error)
    })

    it('names OpenAI when its credits ran out, which no pause brings back', () => {
        const explained = explainRunError({ error: new Error('You have no credits remaining.'), errorCode: RUN_ERROR_CODES.usageLimit }, on('openai'), undefined)
        expect(String(explained.error)).toContain(OPENAI_API_CREDITS_USED_UP)
        expect(explained.outOfCredits).toBe(true)
    })

    it('waits for no window on an account with no plan at all, and for one on a plan that ran out', () => {
        const usageLimit = (message: string, provider: Provider) => explainRunError({ error: new Error(message), errorCode: RUN_ERROR_CODES.usageLimit }, on(provider), undefined).outOfCredits
        expect(usageLimit(KIMI_NO_PLAN, 'kimi')).toBe(true)
        expect(usageLimit(GROK_NO_SUBSCRIPTION, 'grok')).toBe(true)
        expect(usageLimit(`${KIMI_LIMIT}: 5-hour window`, 'kimi')).toBe(false)
    })

    // A spend limit comes back on the first of the month, not with a window: the run stops on it (RER-1615).
    it('waits for no window on an Anthropic key at its spend limit, whether its organization or its workspace set it', () => {
        const usageLimit = (message: string) => explainRunError({ error: new Error(message), errorCode: RUN_ERROR_CODES.usageLimit }, on('anthropic'), undefined).outOfCredits
        expect(usageLimit('You have reached your specified API usage limits. You will regain access on 2027-01-01 at 00:00 UTC.')).toBe(true)
        expect(usageLimit('You have reached your specified workspace API usage limits. You will regain access on 2027-01-01 at 00:00 UTC.')).toBe(true)
    })

    it('says the disk is full only when it really is', () => {
        const error = new Error('SQLITE_FULL: database or disk is full')
        expect(explainRunError({ error }, on('anthropic'), undefined).error).toBe(error)
        machine.diskShort = true
        expect((explainRunError({ error }, on('anthropic'), undefined).error as Error).message).toBe(DISK_FULL_MESSAGE)
    })

    it('blames a loaded machine for a model that timed out on it, and moves to no backup for it', () => {
        const error = new Error('Headers Timeout Error')
        const failure = { error, errorCode: RUN_ERROR_CODES.unavailable }
        expect(explainRunError(failure, on('anthropic'), undefined)).toMatchObject({ error, errorCode: RUN_ERROR_CODES.unavailable })
        machine.busy = true
        const explained = explainRunError(failure, on('anthropic'), undefined)
        expect((explained.error as Error).message).toBe(MACHINE_BUSY_MESSAGE)
        expect(explained.errorCode).toBeNull()
    })
})
