import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { CONNECTION_TOKEN_KEY } from '@rerun/contracts'
import { agyHomeDir, agyStateDir, agyTokenPath, connectionEnvPath } from '../config/paths.js'
import { readEnvFile, writeEnvFile } from '../lib/env-file.js'
import { logger } from '../lib/logger.js'
import { withConnectionLock } from './lock.js'
import type { LoadedConnection } from './types.js'

export const AGY_REFRESH_KEY = CONNECTION_TOKEN_KEY.antigravity
export const AGY_EMAIL_KEY = 'ANTIGRAVITY_ACCOUNT_EMAIL'

// What `agy` writes after a sign-in (1.5.32), and reads back at every start. An access token past its
// expiry is renewed by the CLI from the refresh token, so a file written back from the connection
// carries none.
export type AgyTokenFile = {
    token: { access_token: string; token_type: string; refresh_token: string; expiry: string; expires_in?: number }
    auth_method: string
    id_token_email: string
}

export type AgyAccount = { refreshToken: string; email: string }

export function parseAgyTokenFile(raw: string): AgyAccount | null {
    try {
        const file = JSON.parse(raw) as Partial<AgyTokenFile>
        const refreshToken = file.token?.refresh_token
        if (typeof refreshToken !== 'string' || !refreshToken) return null
        return { refreshToken, email: typeof file.id_token_email === 'string' ? file.id_token_email : '' }
    } catch {
        return null
    }
}

export async function readAgyAccount(home: string): Promise<AgyAccount | null> {
    const raw = await readFile(agyTokenPath(home), 'utf8').catch(() => null)
    return raw ? parseAgyTokenFile(raw) : null
}

// The CLI writes its token readable by every user of the machine.
export async function lockAgyTokenFile(home: string): Promise<void> {
    await chmod(agyTokenPath(home), 0o600).catch(() => {})
}

async function writeTokenFile(home: string, account: AgyAccount): Promise<void> {
    const file: AgyTokenFile = {
        token: { access_token: '', token_type: 'Bearer', refresh_token: account.refreshToken, expiry: '2000-01-01T00:00:00Z' },
        auth_method: 'consumer',
        id_token_email: account.email,
    }
    const target = agyTokenPath(home)
    await mkdir(dirname(target), { recursive: true, mode: 0o700 })
    const tmp = `${target}.tmp`
    await writeFile(tmp, JSON.stringify(file), { encoding: 'utf8', mode: 0o600 })
    await rename(tmp, target)
    // Without it the CLI asks which sign-in method to use before it reads the token.
    const authState = resolve(agyStateDir(home), 'cache', 'acp-auth-state.json')
    await mkdir(dirname(authState), { recursive: true, mode: 0o700 })
    await writeFile(authState, JSON.stringify({ methodId: 'oauth-personal' }), { encoding: 'utf8', mode: 0o600 })
}

// The connection's `.env` holds the sign-in; the CLI's own file is a copy of it, gone after a restore
// (or a data dir carried to another box): written back before any process starts.
export async function ensureAgyAuth(connection: LoadedConnection | null): Promise<void> {
    if (!connection || connection.config.provider !== 'antigravity') return
    const refreshToken = connection.env[AGY_REFRESH_KEY]
    if (!refreshToken) return
    const home = agyHomeDir(connection.id)
    const onDisk = await readAgyAccount(home)
    if (onDisk?.refreshToken) {
        await lockAgyTokenFile(home)
        return
    }
    await writeTokenFile(home, { refreshToken, email: connection.env[AGY_EMAIL_KEY] ?? '' })
    logger.info({ connection: connection.id }, 'antigravity token file written back from the connection')
}

// Google may hand the CLI a new refresh token: the connection keeps the one the CLI holds now, so a
// restore never writes back one that no longer works.
export async function syncAgyAuth(connection: LoadedConnection | null): Promise<void> {
    if (!connection || connection.config.provider !== 'antigravity') return
    const onDisk = await readAgyAccount(agyHomeDir(connection.id))
    if (!onDisk || onDisk.refreshToken === connection.env[AGY_REFRESH_KEY]) return
    await withConnectionLock(connection.id, async () => {
        const path = connectionEnvPath(connection.id)
        const env = await readEnvFile(path)
        env[AGY_REFRESH_KEY] = onDisk.refreshToken
        connection.env[AGY_REFRESH_KEY] = onDisk.refreshToken
        if (onDisk.email) {
            env[AGY_EMAIL_KEY] = onDisk.email
            connection.env[AGY_EMAIL_KEY] = onDisk.email
        }
        await writeEnvFile(path, env)
    })
    logger.info({ connection: connection.id }, 'antigravity refresh token rotated by the CLI, synced back')
}

const GOOGLE_REVOKE_URL = 'https://oauth2.googleapis.com/revoke'

// A deleted connection must not leave a sign-in alive at Google. Best effort: Google out of reach must
// not hold the delete. The person can always revoke it at myaccount.google.com/permissions.
export async function revokeAgyToken(env: Record<string, string>): Promise<void> {
    const token = env[AGY_REFRESH_KEY]
    if (!token) return
    try {
        const response = await fetch(GOOGLE_REVOKE_URL, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token }), signal: AbortSignal.timeout(10_000) })
        if (!response.ok && response.status !== 400) logger.warn({ status: response.status }, 'antigravity sign-in revocation refused')
    } catch (err) {
        logger.warn({ err }, 'antigravity sign-in revocation failed')
    }
}
