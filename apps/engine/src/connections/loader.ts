import { readFile, readdir } from 'node:fs/promises'
import { readAccountTier } from './agy-account.js'
import { readKimiTier } from './kimi-account.js'
import { existsSync } from 'node:fs'
import { CLAUDE_SIGN_IN_ENDS_KEY, CONNECTION_TOKEN_KEY, RERUN_CONNECTION_ID, connectionConfigSchema, customHeaderNames, type ConnectionConfig, type ConnectionSummary } from '@rerun/contracts'
import { connectionConfigPath, connectionEnvPath, connectionsDir } from '../config/paths.js'
import { readEnvFile } from '../lib/env-file.js'
import { isCredentialRejected, isPlanEnded } from './credential-rejections.js'
import { readCliModels } from './cli-models.js'
import { readPlanLimits } from './plan-limits.js'
import { opencodeProviderModels } from './opencode-catalog.js'
import { customDiscoveredModels } from './custom-catalog.js'
import { knownRerunCatalog } from '../agents/rerun-upstream.js'
import { hubLinked } from '../runtime/hub-fetch.js'
import { adoptCopilotModels } from './microsoft-models.js'
import type { LoadedConnection } from './types.js'

export function connectionExists(id: string): boolean {
    return existsSync(connectionConfigPath(id))
}

// What a connection is, without its keys: readable whether or not the keys can be opened.
export async function readConnectionConfig(id: string): Promise<ConnectionConfig> {
    return connectionConfigSchema.parse(JSON.parse(await readFile(connectionConfigPath(id), 'utf8')))
}

export async function loadConnectionFromDisk(id: string): Promise<LoadedConnection> {
    const config = await readConnectionConfig(id)
    const connEnv = await readEnvFile(connectionEnvPath(id))
    const connection = { id, config, env: connEnv }
    adoptCopilotModels(connection)
    return connection
}

export async function listConnectionIds(): Promise<string[]> {
    const root = connectionsDir()
    if (!existsSync(root)) return []
    const entries = await readdir(root, { withFileTypes: true })
    return entries.filter(e => e.isDirectory() && connectionExists(e.name)).map(e => e.name)
}

// The keyless `rerun` connection is served by the hub, which holds the shared key: it counts as
// connected when the box knows where to reach the hub and how to authenticate against it.
export function isConnected(connection: LoadedConnection): boolean {
    if (connection.id === RERUN_CONNECTION_ID) return hubLinked()
    // A custom endpoint is reached by its address; the key is optional, a local server takes none.
    if (connection.config.provider === 'custom') return !!connection.config.baseUrl
    const key = CONNECTION_TOKEN_KEY[connection.config.provider]
    return !!key && !!connection.env[key]
}

function signInEndOf(connection: LoadedConnection): string | undefined {
    const endsAt = Number(connection.env[CLAUDE_SIGN_IN_ENDS_KEY])
    return endsAt > 0 && Number.isFinite(endsAt) ? new Date(endsAt).toISOString() : undefined
}

export function toSummary(connection: LoadedConnection): ConnectionSummary {
    const signInEndsAt = signInEndOf(connection)
    return {
        id: connection.id,
        ...connection.config,
        extraModels: connection.id === RERUN_CONNECTION_ID ? [...new Set([...connection.config.extraModels, ...knownRerunCatalog().map(entry => entry.id)])] : connection.config.extraModels,
        connected: isConnected(connection),
        credentialRejected: isCredentialRejected(connection.id),
        ...(isPlanEnded(connection.id) ? { planEnded: true } : {}),
        ...(signInEndsAt ? { signInEndsAt } : {}),
        planLimits: readPlanLimits(connection.id),
        cliModels: readCliModels(connection.id),
        providerModels: connection.config.provider === 'opencode' ? opencodeProviderModels() : null,
        discoveredModels: connection.config.provider === 'custom' ? customDiscoveredModels(connection.id) : null,
        customHeaders: connection.config.provider === 'custom' ? customHeaderNames(Object.keys(connection.env)) : [],
        ...(connection.config.provider === 'antigravity' ? { accountTier: readAccountTier(connection.id) } : {}),
        ...(connection.config.provider === 'kimi' ? { accountTier: readKimiTier(connection.id) } : {}),
    }
}
