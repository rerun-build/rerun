import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-agy-auth-'))

const { afterEach, beforeEach, describe, expect, it, vi } = await import('vitest')
const { mkdir, readFile, rm, stat, writeFile } = await import('node:fs/promises')
const { connectionConfigSchema } = await import('@rerun/contracts')
const { ensureAgyAuth, parseAgyTokenFile, revokeAgyToken, syncAgyAuth } = await import('./agy-auth.js')
const { readEnvFile } = await import('../lib/env-file.js')
const { agyHomeDir, agyStateDir, agyTokenPath, connectionDir, connectionEnvPath } = await import('../config/paths.js')

const ID = 'agyconnection'
type Connection = NonNullable<Parameters<typeof ensureAgyAuth>[0]>

function connection(env: Record<string, string>, provider: 'antigravity' | 'codex' = 'antigravity'): Connection {
    return { id: ID, config: connectionConfigSchema.parse({ name: 'Gemini', provider, createdAt: new Date().toISOString() }), env }
}

const home = () => agyHomeDir(ID)

beforeEach(async () => {
    await rm(connectionDir(ID), { recursive: true, force: true })
    await mkdir(connectionDir(ID), { recursive: true })
    await writeFile(connectionEnvPath(ID), '', 'utf8')
})

afterEach(() => vi.restoreAllMocks())

describe('parseAgyTokenFile', () => {
    it('reads the refresh token and the account of what the CLI wrote', () => {
        expect(parseAgyTokenFile(JSON.stringify({ token: { refresh_token: 'r' }, id_token_email: 'a@b.c' }))).toEqual({ refreshToken: 'r', email: 'a@b.c' })
    })

    it('reads nothing of a file without a refresh token, or not JSON', () => {
        expect(parseAgyTokenFile(JSON.stringify({ token: {} }))).toBeNull()
        expect(parseAgyTokenFile('{')).toBeNull()
        expect(parseAgyTokenFile(JSON.stringify({ token: { refresh_token: 'r' } }))).toEqual({ refreshToken: 'r', email: '' })
    })
})

describe('ensureAgyAuth', () => {
    it('writes the token file back from the connection when the folder lost it, readable by the engine alone', async () => {
        await ensureAgyAuth(connection({ ANTIGRAVITY_OAUTH_REFRESH_TOKEN: 'refresh-1', ANTIGRAVITY_ACCOUNT_EMAIL: 'a@b.c' }))
        const file = JSON.parse(await readFile(agyTokenPath(home()), 'utf8'))
        expect(file).toEqual({ token: { access_token: '', token_type: 'Bearer', refresh_token: 'refresh-1', expiry: '2000-01-01T00:00:00Z' }, auth_method: 'consumer', id_token_email: 'a@b.c' })
        expect((await stat(agyTokenPath(home()))).mode & 0o777).toBe(0o600)
        expect(JSON.parse(await readFile(resolve(agyStateDir(home()), 'cache', 'acp-auth-state.json'), 'utf8'))).toEqual({ methodId: 'oauth-personal' })
    })

    it('leaves the file the CLI holds, only locking it', async () => {
        await mkdir(agyStateDir(home()), { recursive: true })
        await writeFile(agyTokenPath(home()), JSON.stringify({ token: { refresh_token: 'cli-own' } }), { mode: 0o644 })
        await ensureAgyAuth(connection({ ANTIGRAVITY_OAUTH_REFRESH_TOKEN: 'refresh-1' }))
        expect(JSON.parse(await readFile(agyTokenPath(home()), 'utf8')).token.refresh_token).toBe('cli-own')
        expect((await stat(agyTokenPath(home()))).mode & 0o777).toBe(0o600)
    })

    it('does nothing for another provider, or a connection without a sign-in', async () => {
        await ensureAgyAuth(connection({ ANTIGRAVITY_OAUTH_REFRESH_TOKEN: 'r' }, 'codex'))
        await ensureAgyAuth(connection({}))
        await ensureAgyAuth(null)
        await expect(stat(agyTokenPath(home()))).rejects.toThrow()
    })
})

describe('syncAgyAuth', () => {
    it('keeps the refresh token the CLI was handed since', async () => {
        const held = connection({ ANTIGRAVITY_OAUTH_REFRESH_TOKEN: 'refresh-1', ANTIGRAVITY_ACCOUNT_EMAIL: 'a@b.c' })
        await mkdir(agyStateDir(home()), { recursive: true })
        await writeFile(agyTokenPath(home()), JSON.stringify({ token: { refresh_token: 'refresh-2' }, id_token_email: 'a@b.c' }))
        await syncAgyAuth(held)
        expect(held.env.ANTIGRAVITY_OAUTH_REFRESH_TOKEN).toBe('refresh-2')
        expect(await readEnvFile(connectionEnvPath(ID))).toMatchObject({ ANTIGRAVITY_OAUTH_REFRESH_TOKEN: 'refresh-2', ANTIGRAVITY_ACCOUNT_EMAIL: 'a@b.c' })
    })

    it('writes nothing when the CLI holds the same token, or no file', async () => {
        const held = connection({ ANTIGRAVITY_OAUTH_REFRESH_TOKEN: 'refresh-1' })
        await syncAgyAuth(held)
        await mkdir(agyStateDir(home()), { recursive: true })
        await writeFile(agyTokenPath(home()), JSON.stringify({ token: { refresh_token: 'refresh-1' } }))
        await syncAgyAuth(held)
        await syncAgyAuth(null)
        expect(await readEnvFile(connectionEnvPath(ID))).toEqual({})
    })
})

describe('revokeAgyToken', () => {
    it('revokes the refresh token at Google', async () => {
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 200 }))
        await revokeAgyToken({ ANTIGRAVITY_OAUTH_REFRESH_TOKEN: 'refresh-1' })
        expect(fetchMock).toHaveBeenCalledWith('https://oauth2.googleapis.com/revoke', expect.objectContaining({ method: 'POST' }))
        expect(String((fetchMock.mock.calls[0]![1] as RequestInit).body)).toBe('token=refresh-1')
    })

    it('never throws when Google is out of reach, and calls nobody without a token', async () => {
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'))
        await expect(revokeAgyToken({ ANTIGRAVITY_OAUTH_REFRESH_TOKEN: 'r' })).resolves.toBeUndefined()
        fetchMock.mockClear()
        await revokeAgyToken({})
        expect(fetchMock).not.toHaveBeenCalled()
    })
})
