import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { CONNECTION_TOKEN_KEY, reportBestEffortFailure } from '@rerun/contracts'
import { connectionEnvPath, kimiHomeDir } from '../config/paths.js'
import { readEnvFile, writeEnvFile } from '../lib/env-file.js'
import { logger } from '../lib/logger.js'
import { withConnectionLock } from './lock.js'
import type { LoadedConnection } from './types.js'

export const KIMI_REFRESH_KEY = CONNECTION_TOKEN_KEY.kimi
export const KIMI_ACCOUNT_KEY = 'KIMI_ACCOUNT_ID'
export const KIMI_REGION_KEY = 'KIMI_REGION'

// Where an account signed in on kimi.ai (the region Rerun signs in on) is served.
const GLOBAL_OAUTH_HOST = 'https://auth.kimi.ai'
const GLOBAL_BASE_URL = 'https://api.kimi.ai/coding/v1'

// The CLI names its token after the endpoints it signed in on (`resolveKimiCodeOAuthKey`, 2.10.1): the
// first 16 hex of a sha256 of them, `kimi-code-env-0e4f99c69cc27850` for kimi.ai.
const OAUTH_NAME = `kimi-code-env-${createHash('sha256').update(JSON.stringify({ oauthHost: GLOBAL_OAUTH_HOST, baseUrl: GLOBAL_BASE_URL })).digest('hex').slice(0, 16)}`

export const kimiCredentialsPath = (home: string) => resolve(home, 'credentials', `${OAUTH_NAME}.json`)
export const kimiConfigPath = (home: string) => resolve(home, 'config.toml')

const isKimiHost = (url: string) => /^https:\/\/(?:[a-z0-9-]+\.)*kimi\.(?:ai|com)(?:\/|$)/i.test(url)

// The address the CLI's managed provider is served at, as its settings say (`base_url` of
// `[providers."managed:kimi-code"]`), kimi.ai's when they say nothing or name a host that is not
// Kimi's: the account's token goes there.
export async function readKimiBaseUrl(home: string): Promise<string> {
    const config = await readFile(kimiConfigPath(home), 'utf8').catch(() => '')
    let inProvider = false
    for (const line of config.split('\n')) {
        const table = /^\s*\[\s*([^\]]+?)\s*\]\s*$/.exec(line)?.[1]
        if (table !== undefined) inProvider = table === 'providers."managed:kimi-code"'
        const baseUrl = inProvider ? /^\s*base_url\s*=\s*"(https:\/\/[^"]+)"/.exec(line)?.[1] : undefined
        if (baseUrl) return isKimiHost(baseUrl) ? baseUrl.replace(/\/+$/, '') : GLOBAL_BASE_URL
    }
    return GLOBAL_BASE_URL
}

// What `kimi login` writes (2.10.1, mode 0600) and the CLI rewrites at each refresh: the access token
// lives 900 s, and the refresh token turns with it and serves once.
type KimiTokenFile = { access_token: string; refresh_token: string; expires_at: number; expires_in: number; scope: string; token_type: string }

// `expiresAt` in milliseconds, null when the file names none.
export type KimiToken = { accessToken: string; refreshToken: string; expiresAt: number | null }

export function parseKimiTokenFile(raw: string): KimiToken | null {
    try {
        const file = JSON.parse(raw) as Partial<KimiTokenFile>
        if (typeof file.refresh_token !== 'string' || !file.refresh_token) return null
        const expiresAt = typeof file.expires_at === 'number' && file.expires_at > 0 ? file.expires_at * 1000 : null
        return { refreshToken: file.refresh_token, accessToken: typeof file.access_token === 'string' ? file.access_token : '', expiresAt }
    } catch {
        return null
    }
}

export async function readKimiToken(home: string): Promise<KimiToken | null> {
    const raw = await readFile(kimiCredentialsPath(home), 'utf8').catch(() => null)
    return raw ? parseKimiTokenFile(raw) : null
}

export async function lockKimiCredentials(home: string): Promise<void> {
    await chmod(kimiCredentialsPath(home), 0o600).catch(error => reportBestEffortFailure(error, 'kimi credentials not locked to the engine user'))
}

// An empty access token is how the CLI marks a sign-in Kimi revoked, and an `expires_at` of 0 one it
// never renews: the token written back carries a placeholder already expired, which the CLI swaps
// for a fresh one from the refresh token before its first call.
function restoredTokenFile(refreshToken: string): KimiTokenFile {
    return { access_token: 'restored-by-rerun', refresh_token: refreshToken, expires_at: 1, expires_in: 900, scope: 'kimi-code', token_type: 'Bearer' }
}

// The models of the plan as `kimi login` provisions them (17/12/2026), the retiring K3 left out. The CLI
// rewrites the list at its next sign-in; until then a restored folder runs on this one.
const RESTORED_MODELS = [
    { id: 'kimi-for-coding', name: 'K2.8 Preview', context: 1048576, dynamicTools: true, efforts: 'max' },
    { id: 'kimi-for-coding-highspeed', name: 'K2.7 Code Highspeed', context: 262144, dynamicTools: false, efforts: null },
    { id: 'k3.1-pro', name: 'K3.1 Pro', context: 1048576, dynamicTools: true, efforts: 'high' },
    { id: 'k3.1-pro-highspeed', name: 'K3.1 Pro Highspeed 2x Usage Cost', context: 1048576, dynamicTools: true, efforts: 'high' },
]

export function restoredKimiConfig(): string {
    const oauth = (table: string) => [`[${table}.oauth]`, 'storage = "file"', `key = "oauth/${OAUTH_NAME}"`, `oauth_host = "${GLOBAL_OAUTH_HOST}"`, '']
    const models = RESTORED_MODELS.flatMap(model => {
        const capabilities = ['thinking', 'always_thinking', 'image_in', 'video_in', 'tool_use', ...(model.dynamicTools ? ['dynamically_loaded_tools'] : [])]
        return [
            `[models."kimi-code/${model.id}"]`,
            'provider = "managed:kimi-code"',
            `model = "${model.id}"`,
            `max_context_size = ${model.context}`,
            `capabilities = [ ${capabilities.map(capability => `"${capability}"`).join(', ')} ]`,
            `display_name = "${model.name}"`,
            ...(model.efforts ? ['support_efforts = [ "low", "high", "max" ]', `default_effort = "${model.efforts}"`] : []),
            '',
        ]
    })
    return [
        'default_model = "kimi-code/kimi-for-coding"',
        '',
        '[providers."managed:kimi-code"]',
        `base_url = "${GLOBAL_BASE_URL}"`,
        'type = "kimi"',
        'api_key = ""',
        '',
        ...oauth('providers."managed:kimi-code"'),
        ...models,
        '[thinking]',
        'enabled = true',
        '',
    ].join('\n')
}

async function writePrivate(target: string, body: string): Promise<void> {
    await mkdir(dirname(target), { recursive: true, mode: 0o700 })
    const tmp = `${target}.tmp`
    await writeFile(tmp, body, { encoding: 'utf8', mode: 0o600 })
    await rename(tmp, target)
}

// The connection's `.env` holds the sign-in; the CLI's folder is a copy of it, gone after a restore
// (or a data dir carried to another box): written back before any process starts.
export async function ensureKimiAuth(connection: LoadedConnection | null): Promise<void> {
    if (!connection || connection.config.provider !== 'kimi') return
    const refreshToken = connection.env[KIMI_REFRESH_KEY]
    if (!refreshToken) return
    const home = kimiHomeDir(connection.id)
    if (!existsSync(kimiConfigPath(home))) await writePrivate(kimiConfigPath(home), restoredKimiConfig())
    if ((await readKimiToken(home))?.refreshToken) {
        await lockKimiCredentials(home)
        return
    }
    await writePrivate(kimiCredentialsPath(home), `${JSON.stringify(restoredTokenFile(refreshToken), null, 2)}\n`)
    logger.info({ connection: connection.id }, 'kimi credentials written back from the connection')
}

// Each refresh hands the CLI a new refresh token and spends the old one: the connection keeps the one
// the CLI holds now, so a restore never writes back one that no longer works.
export async function syncKimiAuth(connection: LoadedConnection | null): Promise<void> {
    if (!connection || connection.config.provider !== 'kimi') return
    const onDisk = await readKimiToken(kimiHomeDir(connection.id))
    if (!onDisk || onDisk.refreshToken === connection.env[KIMI_REFRESH_KEY]) return
    await withConnectionLock(connection.id, async () => {
        const path = connectionEnvPath(connection.id)
        const env = await readEnvFile(path)
        env[KIMI_REFRESH_KEY] = onDisk.refreshToken
        connection.env[KIMI_REFRESH_KEY] = onDisk.refreshToken
        await writeEnvFile(path, env)
    })
    logger.info({ connection: connection.id }, 'kimi refresh token rotated by the CLI, synced back')
}
