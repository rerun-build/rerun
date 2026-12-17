import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-kimi-auth-'))

const { beforeEach, describe, expect, it } = await import('vitest')
const { mkdir, readFile, rm, stat, writeFile } = await import('node:fs/promises')
const { connectionConfigSchema } = await import('@rerun/contracts')
const { ensureKimiAuth, kimiConfigPath, kimiCredentialsPath, parseKimiTokenFile, restoredKimiConfig, syncKimiAuth } = await import('./kimi-auth.js')
const { kimiAccountIdOf, readKimiAccount } = await import('./kimi-account.js')
const { readEnvFile } = await import('../lib/env-file.js')
const { connectionDir, connectionEnvPath, kimiHomeDir } = await import('../config/paths.js')

const ID = 'kimiconnection'
type Connection = NonNullable<Parameters<typeof ensureKimiAuth>[0]>

function connection(env: Record<string, string>, provider: 'kimi' | 'antigravity' = 'kimi'): Connection {
    return { id: ID, config: connectionConfigSchema.parse({ name: 'Kimi', provider, createdAt: new Date().toISOString() }), env }
}

const home = () => kimiHomeDir(ID)
const jwt = (claims: Record<string, unknown>) => `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.s`

async function cliWrote(token: Record<string, unknown>): Promise<void> {
    await mkdir(resolve(home(), 'credentials'), { recursive: true })
    await writeFile(kimiCredentialsPath(home()), JSON.stringify(token), { mode: 0o644 })
}

beforeEach(async () => {
    await rm(connectionDir(ID), { recursive: true, force: true })
    await mkdir(connectionDir(ID), { recursive: true })
    await writeFile(connectionEnvPath(ID), '', 'utf8')
})

describe('the token file of Kimi Code CLI', () => {
    it('is named after the endpoints of kimi.ai, as the CLI names it', () => {
        expect(kimiCredentialsPath('/h')).toBe('/h/credentials/kimi-code-env-0e4f99c69cc27850.json')
    })

    it('reads the refresh token and the access token, and nothing of a file without a refresh token', () => {
        expect(parseKimiTokenFile(JSON.stringify({ access_token: 'a', refresh_token: 'r', expires_at: 1_800_000_000 }))).toEqual({ accessToken: 'a', refreshToken: 'r', expiresAt: 1_800_000_000_000 })
        expect(parseKimiTokenFile(JSON.stringify({ access_token: 'a', refresh_token: 'r' }))).toEqual({ accessToken: 'a', refreshToken: 'r', expiresAt: null })
        expect(parseKimiTokenFile(JSON.stringify({ access_token: 'a' }))).toBeNull()
        expect(parseKimiTokenFile('{')).toBeNull()
    })
})

describe('the account a sign-in brought', () => {
    it('is the user named in the access token', async () => {
        expect(kimiAccountIdOf(jwt({ user_id: 'u-42' }))).toBe('u-42')
        expect(kimiAccountIdOf('not-a-jwt')).toBe('')
        await cliWrote({ access_token: jwt({ user_id: 'u-42' }), refresh_token: 'r' })
        expect(await readKimiAccount(home())).toEqual({ accountId: 'u-42', refreshToken: 'r' })
    })
})

describe('ensureKimiAuth', () => {
    it('writes the folder back from the connection when it is gone, readable by the engine alone', async () => {
        await ensureKimiAuth(connection({ KIMI_OAUTH_REFRESH_TOKEN: 'refresh-1', KIMI_REGION: 'global' }))
        const token = JSON.parse(await readFile(kimiCredentialsPath(home()), 'utf8'))
        expect(token).toMatchObject({ refresh_token: 'refresh-1', expires_at: 1, scope: 'kimi-code', token_type: 'Bearer' })
        // An empty access token reads as revoked to the CLI, an expiry of 0 as one never renewed.
        expect(token.access_token).not.toBe('')
        expect((await stat(kimiCredentialsPath(home()))).mode & 0o777).toBe(0o600)
        expect(await readFile(kimiConfigPath(home()), 'utf8')).toBe(restoredKimiConfig())
        expect((await stat(kimiConfigPath(home()))).mode & 0o777).toBe(0o600)
    })

    it('points the restored settings at the token it wrote, on kimi.ai, without the retired models', () => {
        const config = restoredKimiConfig()
        expect(config).toContain('key = "oauth/kimi-code-env-0e4f99c69cc27850"')
        expect(config).toContain('oauth_host = "https://auth.kimi.ai"')
        expect(config).toContain('base_url = "https://api.kimi.ai/coding/v1"')
        expect(config).toContain('default_model = "kimi-code/kimi-for-coding"')
        expect(config).not.toMatch(/kimi-code\/k3"|k3-256k/)
    })

    it('leaves the files the CLI holds, only locking its token', async () => {
        await cliWrote({ access_token: 'a', refresh_token: 'cli-own' })
        await writeFile(kimiConfigPath(home()), 'default_model = "kimi-code/k3.1-pro"\n')
        await ensureKimiAuth(connection({ KIMI_OAUTH_REFRESH_TOKEN: 'refresh-1' }))
        expect(JSON.parse(await readFile(kimiCredentialsPath(home()), 'utf8')).refresh_token).toBe('cli-own')
        expect(await readFile(kimiConfigPath(home()), 'utf8')).toBe('default_model = "kimi-code/k3.1-pro"\n')
        expect((await stat(kimiCredentialsPath(home()))).mode & 0o777).toBe(0o600)
    })

    it('does nothing for another provider, or a connection without a sign-in', async () => {
        await ensureKimiAuth(connection({ KIMI_OAUTH_REFRESH_TOKEN: 'r' }, 'antigravity'))
        await ensureKimiAuth(connection({}))
        await ensureKimiAuth(null)
        await expect(stat(home())).rejects.toThrow()
    })
})

describe('syncKimiAuth', () => {
    it('keeps the refresh token the CLI turned since', async () => {
        const held = connection({ KIMI_OAUTH_REFRESH_TOKEN: 'refresh-1', KIMI_ACCOUNT_ID: 'u-1', KIMI_REGION: 'global' })
        await writeFile(connectionEnvPath(ID), 'KIMI_OAUTH_REFRESH_TOKEN=refresh-1\nKIMI_ACCOUNT_ID=u-1\nKIMI_REGION=global\n', 'utf8')
        await cliWrote({ access_token: 'a', refresh_token: 'refresh-2' })
        await syncKimiAuth(held)
        expect(held.env.KIMI_OAUTH_REFRESH_TOKEN).toBe('refresh-2')
        expect(await readEnvFile(connectionEnvPath(ID))).toEqual({ KIMI_OAUTH_REFRESH_TOKEN: 'refresh-2', KIMI_ACCOUNT_ID: 'u-1', KIMI_REGION: 'global' })
    })

    it('writes nothing when the CLI holds the same token, or no file', async () => {
        const held = connection({ KIMI_OAUTH_REFRESH_TOKEN: 'refresh-1' })
        await syncKimiAuth(held)
        await cliWrote({ access_token: 'a', refresh_token: 'refresh-1' })
        await syncKimiAuth(held)
        expect(await readEnvFile(connectionEnvPath(ID))).toEqual({})
    })
})
