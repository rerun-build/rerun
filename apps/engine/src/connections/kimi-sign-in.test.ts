import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

const dataDir = mkdtempSync(resolve(tmpdir(), 'rerun-kimi-sign-in-'))
process.env.RERUN_DATA_DIR = dataDir
const { writeFakeKimi } = await import('./__fixtures__/fake-kimi.js')
const fake = writeFakeKimi(mkdtempSync(resolve(tmpdir(), 'rerun-fake-kimi-')))
process.env.RERUN_KIMI_PATH = fake.path

const { afterEach, beforeEach, describe, expect, it } = await import('vitest')
const { existsSync, statSync } = await import('node:fs')
const { rm } = await import('node:fs/promises')
const { KimiSignInError, cancelKimiSignIn, clearAbandonedKimiSignIns, pollKimiSignIn, startKimiSignIn } = await import('./kimi-sign-in.js')
type Poll = Awaited<ReturnType<typeof pollKimiSignIn>>
const { connectionsDir, kimiHomeDir, kimiSignInDir, noBrowserDir } = await import('../config/paths.js')
const { kimiCredentialsPath } = await import('./kimi-auth.js')
const { listConnections } = await import('./registry.js')
const { createConnection, deleteConnection } = await import('./store.js')

const codeError = async (promise: Promise<unknown>) => {
    const error = await promise.then(
        () => null,
        (caught: unknown) => caught,
    )
    expect(error).toBeInstanceOf(KimiSignInError)
    return (error as InstanceType<typeof KimiSignInError>).code
}

// The screen polls until the CLI is done: here every 20 ms instead of every 5 s.
async function pollUntilDone(signInId: string, target: Parameters<typeof pollKimiSignIn>[1] = {}): Promise<Extract<Poll, { status: 'connected' }>> {
    for (let i = 0; i < 250; i++) {
        const answer = await pollKimiSignIn(signInId, target)
        if (answer.status === 'connected') return answer
        await new Promise(resolve => setTimeout(resolve, 20))
    }
    throw new Error('the sign-in never connected')
}

async function signIn(account: { accountId?: string; refreshToken?: string }, target: Parameters<typeof pollKimiSignIn>[1] = {}) {
    const started = await startKimiSignIn()
    fake.approve(started.userCode, account)
    return (await pollUntilDone(started.signInId, target)).connection
}

beforeEach(() => {
    fake.set({})
    fake.clearLog()
})

afterEach(async () => {
    for (const connection of await listConnections()) if (connection.config.provider === 'kimi') await deleteConnection(connection.id)
    await rm(connectionsDir(), { recursive: true, force: true })
})

describe('a Kimi sign-in on the box', () => {
    it('hands back the link and the code the CLI printed, and polls pending until they are approved', async () => {
        const started = await startKimiSignIn()
        expect(started.userCode).toMatch(/^[0-9A-F]{4}-[0-9A-F]{4}$/)
        expect(started.verificationUrl).toBe(`https://www.kimi.ai/code/authorize_device?user_code=${started.userCode}`)
        expect(started.pollIntervalMs).toBe(5_000)
        expect(started.expiresAt).toBeGreaterThan(Date.now() + 29 * 60_000)
        expect(started.expiresAt).toBeLessThanOrEqual(Date.now() + 30 * 60_000)
        expect(await pollKimiSignIn(started.signInId)).toEqual({ status: 'pending' })
        await cancelKimiSignIn(started.signInId)
        expect(existsSync(kimiSignInDir(started.signInId))).toBe(false)
    })

    it('runs the CLI on its own home, its updater and telemetry off, with a browser opener that opens nothing', async () => {
        const started = await startKimiSignIn()
        const [launch, opened] = fake.received()
        expect(launch).toMatchObject({ argv: ['login', '--region', 'global'], home: kimiSignInDir(started.signInId), autoUpdate: '1', telemetry: '1' })
        expect(String(launch!.path).split(':')[0]).toBe(noBrowserDir())
        expect(opened).toEqual({ opener: 0 })
        await cancelKimiSignIn(started.signInId)
    })

    it('takes a shorter code lifetime than the session when the CLI gives one', async () => {
        fake.set({ expiresInSec: 120 })
        const started = await startKimiSignIn()
        expect(started.expiresAt).toBeLessThanOrEqual(Date.now() + 120_000)
        await cancelKimiSignIn(started.signInId)
    })

    it('creates the connection once approved, with the CLI folder moved into it and its token locked', async () => {
        const started = await startKimiSignIn()
        fake.approve(started.userCode, { accountId: 'user-ana', refreshToken: 'refresh-a' })
        const answer = await pollUntilDone(started.signInId, { name: 'Kimi (Ana)' })
        expect(answer.justConnected).toBe(true)
        const connection = answer.connection
        expect(connection.config).toMatchObject({ provider: 'kimi', name: 'Kimi (Ana)' })
        expect(connection.config.models[0]).toBe('kimi/kimi-for-coding')
        expect(connection.env).toMatchObject({ KIMI_OAUTH_REFRESH_TOKEN: 'refresh-a', KIMI_ACCOUNT_ID: 'user-ana', KIMI_REGION: 'global' })
        const token = kimiCredentialsPath(kimiHomeDir(connection.id))
        expect(existsSync(token)).toBe(true)
        expect(statSync(token).mode & 0o777).toBe(0o600)
        expect(existsSync(resolve(kimiHomeDir(connection.id), 'config.toml'))).toBe(true)
        expect(existsSync(kimiSignInDir(started.signInId))).toBe(false)
        // A poll that lost the answer finds the connection again, without storing it twice.
        expect(await pollKimiSignIn(started.signInId)).toMatchObject({ status: 'connected', justConnected: false, connection: { id: connection.id } })
        expect((await listConnections()).filter(entry => entry.config.provider === 'kimi')).toHaveLength(1)
    })

    it('names the connection Kimi when nobody named it', async () => {
        expect((await signIn({ accountId: 'user-unnamed' })).config.name).toBe('Kimi')
    })

    it('answers expired once the code was denied, and the session is spent', async () => {
        const started = await startKimiSignIn()
        fake.deny(started.userCode)
        expect(await codeError(pollUntilDone(started.signInId))).toBe('expired')
        expect(await codeError(pollKimiSignIn(started.signInId))).toBe('expired')
        expect(existsSync(kimiSignInDir(started.signInId))).toBe(false)
    })

    it('answers expired once the code ran out on Kimi, or the session is gone', async () => {
        fake.set({ expiresInSec: 0.2 })
        const started = await startKimiSignIn()
        expect(await codeError(pollUntilDone(started.signInId))).toBe('expired')
        const cancelled = await startKimiSignIn()
        await cancelKimiSignIn(cancelled.signInId)
        expect(await codeError(pollKimiSignIn(cancelled.signInId))).toBe('expired')
        expect(await codeError(pollKimiSignIn('unknown'))).toBe('expired')
    })

    it('answers expired when the CLI exits without saying it signed in', async () => {
        fake.set({ loginExit: 1 })
        const started = await startKimiSignIn()
        fake.approve(started.userCode)
        expect(await codeError(pollUntilDone(started.signInId))).toBe('expired')
    })

    it('refuses a Kimi account already connected on the box', async () => {
        await signIn({ accountId: 'user-same' })
        const started = await startKimiSignIn()
        fake.approve(started.userCode, { accountId: 'user-same' })
        expect(await codeError(pollUntilDone(started.signInId))).toBe('account_already_connected')
        expect((await listConnections()).filter(connection => connection.config.provider === 'kimi')).toHaveLength(1)
        expect(existsSync(kimiSignInDir(started.signInId))).toBe(false)
    })

    it('signs a connection in again with the same account, on a fresh folder', async () => {
        const first = await signIn({ accountId: 'user-again', refreshToken: 'refresh-old' })
        const again = await signIn({ accountId: 'user-again', refreshToken: 'refresh-new' }, { connectionId: first.id })
        expect(again.id).toBe(first.id)
        expect(again.env.KIMI_OAUTH_REFRESH_TOKEN).toBe('refresh-new')
        expect(existsSync(kimiCredentialsPath(kimiHomeDir(first.id)))).toBe(true)
    })

    it('refuses to sign a connection of another provider in', async () => {
        const started = await startKimiSignIn()
        fake.approve(started.userCode, { accountId: 'user-other' })
        const codex = await createConnection({ name: 'Codex', provider: 'codex', models: [], extraModels: [], keys: {} })
        expect(await codeError(pollUntilDone(started.signInId, { connectionId: codex.id }))).toBe('not_kimi')
        await deleteConnection(codex.id)
    })

    it('lets the oldest sign-in go rather than turn a new one away', async () => {
        const started = [await startKimiSignIn(), await startKimiSignIn(), await startKimiSignIn(), await startKimiSignIn()]
        const fifth = await startKimiSignIn()
        expect(await codeError(pollKimiSignIn(started[0]!.signInId))).toBe('expired')
        expect(existsSync(kimiSignInDir(started[0]!.signInId))).toBe(false)
        for (const { signInId } of [...started.slice(1), fifth]) await cancelKimiSignIn(signInId)
    })

    it('stores the connection once when two polls find the CLI done at the same time', async () => {
        const started = await startKimiSignIn()
        fake.approve(started.userCode, { accountId: 'user-twice' })
        while (existsSync(kimiSignInDir(started.signInId)) && !existsSync(kimiCredentialsPath(kimiSignInDir(started.signInId)))) await new Promise(resolve => setTimeout(resolve, 10))
        await new Promise(resolve => setTimeout(resolve, 300))
        const [one, two] = await Promise.all([pollKimiSignIn(started.signInId), pollKimiSignIn(started.signInId)])
        expect(one).toMatchObject({ status: 'connected', justConnected: true })
        expect(two).toMatchObject({ status: 'connected', justConnected: false })
        expect((await listConnections()).filter(connection => connection.config.provider === 'kimi')).toHaveLength(1)
    })

    it('fails to start when the CLI shows no code', async () => {
        fake.set({ noLink: true })
        await expect(startKimiSignIn()).rejects.toThrow(/before showing a sign-in code/)
    })

    it('clears what a sign-in left when the engine went down', async () => {
        const { signInId } = await startKimiSignIn()
        await clearAbandonedKimiSignIns()
        expect(existsSync(kimiSignInDir(signInId))).toBe(false)
        await cancelKimiSignIn(signInId)
    })
})
