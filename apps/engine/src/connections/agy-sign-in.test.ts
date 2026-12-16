import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

const dataDir = mkdtempSync(resolve(tmpdir(), 'rerun-agy-sign-in-'))
process.env.RERUN_DATA_DIR = dataDir
const { writeFakeAgy } = await import('./__fixtures__/fake-agy.js')
const fake = writeFakeAgy(mkdtempSync(resolve(tmpdir(), 'rerun-fake-agy-')))
process.env.RERUN_AGY_PATH = fake.path

const { afterEach, beforeEach, describe, expect, it } = await import('vitest')
const { existsSync, statSync } = await import('node:fs')
const { rm } = await import('node:fs/promises')
const { AgySignInError, cancelAgySignIn, clearAbandonedAgySignIns, finishAgySignIn, startAgySignIn, withAccountChooser } = await import('./agy-sign-in.js')
const { agyHomeDir, agySignInDir, agyTokenPath, connectionsDir } = await import('../config/paths.js')
const { listConnections } = await import('./registry.js')
const { deleteConnection } = await import('./store.js')

const codeError = async (promise: Promise<unknown>) => {
    const error = await promise.then(
        () => null,
        (caught: unknown) => caught,
    )
    expect(error).toBeInstanceOf(AgySignInError)
    return (error as InstanceType<typeof AgySignInError>).code
}

beforeEach(() => fake.set({}))

afterEach(async () => {
    for (const connection of await listConnections()) if (connection.config.provider === 'antigravity') await deleteConnection(connection.id)
    await rm(connectionsDir(), { recursive: true, force: true })
})

describe('withAccountChooser', () => {
    it('adds the account chooser to what Google asks already', () => {
        const url = new URL(withAccountChooser('https://accounts.google.com/o/oauth2/auth?prompt=consent&state=s'))
        expect(url.searchParams.get('prompt')).toBe('consent select_account')
        expect(url.searchParams.get('state')).toBe('s')
    })
})

describe('an Antigravity sign-in on the box', () => {
    it('hands back the Google link the CLI printed, with the account chooser', async () => {
        const started = await startAgySignIn()
        expect(started.verificationUrl).toMatch(/^https:\/\/accounts\.google\.com\/o\/oauth2\/auth\?/)
        expect(new URL(started.verificationUrl).searchParams.get('prompt')).toBe('consent select_account')
        expect(started.expiresAt).toBeGreaterThan(Date.now())
        await cancelAgySignIn(started.signInId)
        expect(existsSync(agySignInDir(started.signInId))).toBe(false)
    })

    it('creates the connection from the code, with the CLI folder moved into it and its token locked', async () => {
        fake.set({ email: 'Person@Example.com', refreshToken: 'refresh-a' })
        const { signInId } = await startAgySignIn()
        const connection = await finishAgySignIn(signInId, { code: '  4/0-good-code  ', name: 'Gemini (Ana)' })
        expect(connection.config).toMatchObject({ provider: 'antigravity', name: 'Gemini (Ana)' })
        expect(connection.config.models[0]).toBe('agy/gemini-4-hydrogen')
        expect(connection.env).toMatchObject({ ANTIGRAVITY_OAUTH_REFRESH_TOKEN: 'refresh-a', ANTIGRAVITY_ACCOUNT_EMAIL: 'Person@Example.com' })
        const token = agyTokenPath(agyHomeDir(connection.id))
        expect(existsSync(token)).toBe(true)
        expect(statSync(token).mode & 0o777).toBe(0o600)
        expect(existsSync(agySignInDir(signInId))).toBe(false)
    })

    it('takes the whole address of the page Google lands on', async () => {
        const { signInId } = await startAgySignIn()
        const connection = await finishAgySignIn(signInId, { code: 'https://antigravity.google/oauth-callback?code=4/0-good-code&state=s' })
        expect(connection.config.name).toBe('Gemini')
    })

    it('answers a refused code with its own code, and the session is spent', async () => {
        const { signInId } = await startAgySignIn()
        expect(await codeError(finishAgySignIn(signInId, { code: 'wrong' }))).toBe('code_refused')
        expect(await codeError(finishAgySignIn(signInId, { code: 'good-code' }))).toBe('expired')
    })

    it('refuses a code holding a control character before the CLI sees it', async () => {
        const { signInId } = await startAgySignIn()
        expect(await codeError(finishAgySignIn(signInId, { code: 'good-code\nsecond line' }))).toBe('code_refused')
        await cancelAgySignIn(signInId)
    })

    it('says a sign-in whose process is gone has expired, so the screen asks for a new link', async () => {
        const { signInId } = await startAgySignIn()
        await cancelAgySignIn(signInId)
        expect(await codeError(finishAgySignIn(signInId, { code: 'good-code' }))).toBe('expired')
        expect(await codeError(finishAgySignIn('unknown', { code: 'good-code' }))).toBe('expired')
    })

    it('refuses a Google account already connected on the box', async () => {
        fake.set({ email: 'same@example.com' })
        await finishAgySignIn((await startAgySignIn()).signInId, { code: 'good-code' })
        fake.set({ email: 'SAME@example.com' })
        expect(await codeError(finishAgySignIn((await startAgySignIn()).signInId, { code: 'good-code' }))).toBe('account_already_connected')
        expect((await listConnections()).filter(connection => connection.config.provider === 'antigravity')).toHaveLength(1)
    })

    it('signs a connection in again with the same account, on a fresh folder', async () => {
        fake.set({ email: 'again@example.com', refreshToken: 'refresh-old' })
        const first = await finishAgySignIn((await startAgySignIn()).signInId, { code: 'good-code' })
        fake.set({ email: 'again@example.com', refreshToken: 'refresh-new' })
        const again = await finishAgySignIn((await startAgySignIn()).signInId, { code: 'good-code', connectionId: first.id })
        expect(again.id).toBe(first.id)
        expect(again.env.ANTIGRAVITY_OAUTH_REFRESH_TOKEN).toBe('refresh-new')
    })

    it('lets the oldest sign-in go rather than turn a new one away', async () => {
        const started = [await startAgySignIn(), await startAgySignIn(), await startAgySignIn(), await startAgySignIn()]
        const fifth = await startAgySignIn()
        expect(await codeError(finishAgySignIn(started[0]!.signInId, { code: 'good-code' }))).toBe('expired')
        expect(existsSync(agySignInDir(started[0]!.signInId))).toBe(false)
        for (const { signInId } of [...started.slice(1), fifth]) await cancelAgySignIn(signInId)
    })

    it('checks a code sent twice at once only once', async () => {
        fake.set({ email: 'twice@example.com', refreshToken: 'refresh-t' })
        const first = await finishAgySignIn((await startAgySignIn()).signInId, { code: 'good-code' })
        const { signInId } = await startAgySignIn()
        const sends = [finishAgySignIn(signInId, { code: 'good-code', connectionId: first.id }), finishAgySignIn(signInId, { code: 'good-code', connectionId: first.id })]
        expect(await codeError(sends[1]!)).toBe('busy')
        expect((await sends[0]!).id).toBe(first.id)
        expect(existsSync(agyTokenPath(agyHomeDir(first.id)))).toBe(true)
    })

    it('fails to start when the CLI shows no link', async () => {
        fake.set({ noLink: true })
        await expect(startAgySignIn()).rejects.toThrow(/before showing a sign-in link/)
    })

    it('clears what a sign-in left when the engine went down', async () => {
        const { signInId } = await startAgySignIn()
        await clearAbandonedAgySignIns()
        expect(existsSync(agySignInDir(signInId))).toBe(false)
        await cancelAgySignIn(signInId)
    })
})
