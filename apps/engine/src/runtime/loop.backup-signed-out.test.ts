import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'
import type { BackupConnections } from './__fixtures__/backup-agent.js'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-backup-signed-out-'))

const turns = await vi.hoisted(async () => (await import('./__fixtures__/backup-turns.js')).createBackupTurns())
const { sent, answers, prompts } = turns

vi.mock('./notify.js', async importOriginal => (await import('./__fixtures__/backup-turns.js')).notifyMock(await importOriginal<typeof import('./notify.js')>(), turns))
vi.mock('../tools/registry.js', async () => (await import('./__fixtures__/backup-turns.js')).toolsRegistryMock(turns))
vi.mock('../agents/providers.js', async importOriginal => (await import('./__fixtures__/backup-turns.js')).providersMock(await importOriginal<typeof import('../agents/providers.js')>(), turns))

const { afterEach, beforeAll, beforeEach, describe, expect, it } = await import('vitest')
const { getRun } = await import('../db/repos/runs.js')
const { listMessages } = await import('../db/repos/messages.js')
const { clearBoxBackups } = await import('../connections/backups.js')
const { ensureFreshClaudeToken } = await import('../connections/claude-token.js')
const { connectionEnvPath } = await import('../config/paths.js')
const { writeEnvFile } = await import('../lib/env-file.js')
const { findConnection } = await import('../connections/registry.js')
const { forgetCredentialRejected, isCredentialRejected, isPlanEnded, recordCredentialRejected, SIGNED_OUT_RETRY_MS } = await import('../connections/credential-rejections.js')
const { BACKUP_AGENT_ID: id, chain, forgetBackupTurns, listTwoBackups, send, setUpBackupAgent, storedSwitches } = await import('./__fixtures__/backup-agent.js')

let connections: BackupConnections
let primary: string
let backup: string
let second: string

// RER-1500: an account its provider signed out (a revoked token, a subscription signed out) used to end
// the run with a second account of the same provider waiting in the chain.
describe('a turn whose account was signed out moves to a backup', () => {
    beforeAll(async () => {
        ({ primary, backup, second } = connections = await setUpBackupAgent())
    })

    beforeEach(() => listTwoBackups(connections))

    afterEach(() => forgetBackupTurns(turns, connections))

    it('keeps its model on another account of the same provider, and finishes without an error', async () => {
        answers.set(primary, 'unauthorized')

        const { outcome, run, sessionId } = await send('draft the report')
        const attempts = await chain(run)

        expect(outcome.kind).toBe('done')
        expect(attempts).toHaveLength(2)
        expect(attempts[1]).toMatchObject({ model: 'claude-opus-4-8', providerSwitch: { kind: 'switch', reason: 'signedOut', resetsAt: null, from: { connectionId: primary }, to: { connectionId: backup, model: 'claude-opus-4-8' } } })
        expect((await getRun(id, run.runId))?.status).toBe('done')
        expect(storedSwitches(await listMessages(id, sessionId))).toEqual([expect.objectContaining({ kind: 'switch', reason: 'signedOut' })])
        expect(sent.filter(n => n.event === 'agent.message.completed').map(n => n.kind)).not.toContain('error')
        expect(isCredentialRejected(primary)).toBe(true)
        // The run ends without an error: the hub hears of the account it must ask to sign in again.
        expect(sent.filter(n => n.event === 'box.connection.signed_out')).toEqual([expect.objectContaining({ message: 'anthropic' })])
    })

    // RER-2009: signing in again changes nothing for a plan that ended, so the line and the account say which it is.
    it('says the plan ended when that is why the account was turned away, and still tells the hub', async () => {
        answers.set(primary, 'plan-ended')

        const { outcome, run, sessionId } = await send('draft the report')

        expect(outcome.kind).toBe('done')
        expect((await chain(run))[1]).toMatchObject({ providerSwitch: { reason: 'signedOut', planEnded: true, to: { connectionId: backup } } })
        expect(storedSwitches(await listMessages(id, sessionId))).toEqual([expect.objectContaining({ reason: 'signedOut', planEnded: true })])
        expect(isCredentialRejected(primary)).toBe(true)
        expect(isPlanEnded(primary)).toBe(true)
        expect(sent.filter(n => n.event === 'box.connection.signed_out')).toHaveLength(1)

        const other = await send('a new conversation')
        expect(other.run.providerSwitch).toMatchObject({ reason: 'signedOut', planEnded: true })
    })

    it('says nothing of the plan when the sign-in itself was turned away', async () => {
        answers.set(primary, 'unauthorized')
        const { run } = await send('draft the report')
        expect((await chain(run))[1].providerSwitch).not.toHaveProperty('planEnded')
        expect(isPlanEnded(primary)).toBe(false)
    })

    it('sends the next turns straight to the backup until the account signs in again, then says it is back', async () => {
        answers.set(primary, 'unauthorized')
        const first = await send('draft the report')
        expect(first.outcome.kind).toBe('done')

        prompts.length = 0
        const same = await send('and the forecast', first.sessionId)
        expect(same.outcome.kind).toBe('done')
        expect(same.run).toMatchObject({ model: 'claude-opus-4-8' })
        expect(same.run.providerSwitch).toBeUndefined()
        expect(prompts.map(prompt => prompt.connectionId)).toEqual([backup])

        const other = await send('a new conversation')
        expect(other.run.providerSwitch).toMatchObject({ kind: 'switch', reason: 'signedOut', to: { connectionId: backup, model: 'claude-opus-4-8' } })

        answers.clear()
        forgetCredentialRejected(primary)
        const back = await send('and next week', first.sessionId)
        expect(back.run).toMatchObject({ model: 'claude-opus-4-8', providerSwitch: { kind: 'back', reason: 'signedOut', to: { connectionId: primary } } })
    })

    it('serves a model asked for the turn, a route included, on the backup while its account is signed out', async () => {
        answers.set(primary, 'unauthorized')
        await send('draft the report')

        prompts.length = 0
        const { run, outcome } = await send('and the forecast', undefined, { connectionId: primary, provider: 'anthropic', model: 'claude-sonnet-4-8' })
        expect(outcome.kind).toBe('done')
        expect(run).toMatchObject({ model: 'claude-sonnet-4-8', providerSwitch: { reason: 'signedOut', to: { connectionId: backup } } })
        expect(prompts.map(prompt => prompt.connectionId)).toEqual([backup])
    })

    it('follows the chain when every account of the chain is signed out, then fails', async () => {
        for (const connection of [primary, backup, second]) answers.set(connection, 'unauthorized')

        const { outcome, run } = await send('draft the report')

        expect((await chain(run)).length).toBe(3)
        expect(prompts.map(prompt => prompt.connectionId)).toEqual([primary, backup, second])
        expect(outcome).toMatchObject({ kind: 'error', errorCode: 'provider_unauthorized' })
    })

    // RER-1500 review: an account signed out outside a run (a refresh its provider refused) sent the turn
    // to a backup with no run failing, so the hub never heard of it.
    it('tells the hub once when the account was signed out before the run', async () => {
        recordCredentialRejected(primary)
        answers.set(primary, 'unauthorized')

        const first = await send('draft the report')
        await send('and the forecast', first.sessionId)

        expect(first.run.providerSwitch).toMatchObject({ kind: 'switch', reason: 'signedOut', to: { connectionId: backup } })
        expect(prompts.map(prompt => prompt.connectionId)).toEqual([backup, backup])
        expect(sent.filter(n => n.event === 'box.connection.signed_out')).toEqual([expect.objectContaining({ message: 'anthropic' })])
    })

    it('tries the account again once the retry delay is over, and says nothing while it is still signed out', async () => {
        answers.set(primary, 'unauthorized')
        const first = await send('draft the report')

        recordCredentialRejected(primary, Date.now() - SIGNED_OUT_RETRY_MS)
        prompts.length = 0
        const retried = await send('and the forecast', first.sessionId)
        const next = await send('and next week', first.sessionId)

        expect(retried.outcome.kind).toBe('done')
        expect(prompts.map(prompt => prompt.connectionId)).toEqual([primary, backup, backup])
        expect(next.run.providerSwitch).toBeUndefined()
        expect(storedSwitches(await listMessages(id, first.sessionId))).toEqual([expect.objectContaining({ kind: 'switch', reason: 'signedOut' })])
        expect(sent.filter(n => n.event === 'box.connection.signed_out')).toHaveLength(1)
    })

    it('goes back to the account the retry finds signed in again, then says so', async () => {
        answers.set(primary, 'unauthorized')
        const first = await send('draft the report')

        answers.clear()
        recordCredentialRejected(primary, Date.now() - SIGNED_OUT_RETRY_MS)
        prompts.length = 0
        const retried = await send('and the forecast', first.sessionId)
        const next = await send('and next week', first.sessionId)

        expect(prompts.map(prompt => prompt.connectionId)).toEqual([primary, primary])
        expect(retried.run.providerSwitch).toBeUndefined()
        expect(isCredentialRejected(primary)).toBe(false)
        expect(next.run.providerSwitch).toMatchObject({ kind: 'back', reason: 'signedOut', to: { connectionId: primary } })
    })

    // RER-2097: a refused renewal leaves the old access token working for hours. A run that goes through
    // on it says nothing of the sign-in, which is over.
    it('stays signed out after a run on the old token once its renewal was refused, until a renewal goes through', async () => {
        await clearBoxBackups()
        const connection = (await findConnection(primary))!
        const env = { ...connection.env }
        Object.assign(connection.env, { CLAUDE_CODE_OAUTH_TOKEN: 'a', CLAUDE_CODE_OAUTH_REFRESH_TOKEN: 'r', CLAUDE_CODE_OAUTH_EXPIRES_AT: String(Date.now() + 4 * 60_000) })
        await writeEnvFile(connectionEnvPath(primary), connection.env)
        const fetching = vi.spyOn(globalThis, 'fetch')
        try {
            fetching.mockImplementation(async () => new Response(JSON.stringify({ error: 'invalid_grant', error_description: 'Refresh token expired' }), { status: 400 }))
            await ensureFreshClaudeToken(connection)
            expect(isCredentialRejected(primary)).toBe(true)

            expect((await send('draft the report')).outcome.kind).toBe('done')
            expect(prompts.map(prompt => prompt.connectionId)).toEqual([primary])
            expect(isCredentialRejected(primary)).toBe(true)

            await listTwoBackups(connections)
            recordCredentialRejected(primary, Date.now() - SIGNED_OUT_RETRY_MS)
            expect((await send('and the forecast')).outcome.kind).toBe('done')
            expect(prompts.at(-1)?.connectionId).toBe(primary)
            expect(isCredentialRejected(primary)).toBe(true)

            fetching.mockImplementation(async () => new Response(JSON.stringify({ access_token: 'b', refresh_token: 'r2', expires_in: 28_800 }), { status: 200 }))
            await ensureFreshClaudeToken(connection)
            expect(isCredentialRejected(primary)).toBe(false)
        } finally {
            fetching.mockRestore()
            connection.env = env
            await writeEnvFile(connectionEnvPath(primary), env)
        }
    })

    it('takes back the line saying it is back when an engine that restarted finds the account still signed out', async () => {
        answers.set(primary, 'unauthorized')
        const first = await send('draft the report')

        forgetCredentialRejected(primary)
        await send('and the forecast', first.sessionId)

        expect(storedSwitches(await listMessages(id, first.sessionId))).toEqual([expect.objectContaining({ kind: 'switch', reason: 'signedOut' })])
    })

    it('fails as before when no backup is set', async () => {
        await clearBoxBackups()
        answers.set(primary, 'unauthorized')

        const { outcome, run } = await send('draft the report')

        expect(outcome).toMatchObject({ kind: 'error', errorCode: 'provider_unauthorized' })
        expect(await chain(run)).toHaveLength(1)
    })
})
