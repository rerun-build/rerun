import { mkdir, rm, writeFile, rename } from 'node:fs/promises'
import {
    CLAUDE_SIGN_IN_ENDS_KEY,
    CONNECTION_TOKEN_KEY,
    PROVIDER_LABELS,
    RERUN_CONNECTION_ID,
    RERUN_MODEL,
    DEFAULT_CONNECTION_MODELS,
    connectionConfigSchema,
    CUSTOM_HEADER_KEY_PREFIX,
    customHeaderProblem,
    customHeaderValueProblem,
    isCustomHeaderKey,
    type ConnectionConfig,
    type CreateConnectionInput,
    type UpdateConnectionInput,
    type UpdateConnectionKeysInput,
} from '@rerun/contracts'
import { connectionConfigPath, connectionDir, connectionEnvPath, connectionsDir } from '../config/paths.js'
import { readEnvFile, serializeEnv, writeEnvFile } from '../lib/env-file.js'
import { badRequest } from '../lib/errors.js'
import { newId, nowIso } from '../lib/ids.js'
import { forgetCredentialRejected } from './credential-rejections.js'
import { connectionExists, loadConnectionFromDisk } from './loader.js'
import { withConnectionLock } from './lock.js'
import { forgetCliModels } from './cli-models.js'
import { forgetPlanLimits } from './plan-limits.js'
import { forgetPlanLimitAttempts } from './plan-limit-readers.js'
import { forgetCustomCatalog } from './custom-catalog.js'
import { forgetGrokTokenState, revokeGrokTokens } from './grok-token.js'
import { forgetGrokModelsAttempt } from './grok-models.js'
import { forgetAgyAccount } from './agy-account.js'
import { forgetKimiAccount } from './kimi-account.js'
import { runConnectionDeleting } from './connection-hooks.js'
import { getConnection, reloadConnection, unloadConnection } from './registry.js'
import type { LoadedConnection } from './types.js'
import { productText } from '../brand/brand.js'
import { forgetMicrosoftTokenState } from './microsoft-token.js'
import { forgetCopilotThrottle } from '../agents/microsoft/throttle.js'
import { forgetCopilotSessions } from '../agents/microsoft/model.js'

async function writeConfig(id: string, config: ConnectionConfig): Promise<void> {
    const target = connectionConfigPath(id)
    const tmp = `${target}.tmp`
    await writeFile(tmp, `${JSON.stringify(config, null, 4)}\n`, 'utf8')
    await rename(tmp, target)
}

// A custom endpoint has no default address to fall back on: without one it would read as a
// connection that can never be reached.
function assertCustomHasBaseUrl(config: ConnectionConfig): void {
    if (config.provider === 'custom' && !config.baseUrl) throw badRequest('A custom connection needs a base URL')
    if (config.provider === 'azure' && !config.baseUrl) throw badRequest('A Microsoft Azure connection needs the address of its resource')
}

// A header fetch refuses would fail every run of the connection, long after it was saved.
function assertSendableHeaders(keys: Record<string, string>): void {
    for (const [key, value] of Object.entries(keys)) {
        if (!isCustomHeaderKey(key)) continue
        const name = key.slice(CUSTOM_HEADER_KEY_PREFIX.length)
        const problem = customHeaderProblem(name) ?? customHeaderValueProblem(value)
        if (problem) throw badRequest(`The header ${JSON.stringify(name)} cannot be sent (${problem}).`)
    }
}

// New keys can be another Microsoft account: its rate, its conversations and its token state start over.
function forgetMicrosoftConnection(id: string): void {
    forgetMicrosoftTokenState(id)
    forgetCopilotThrottle(id)
    forgetCopilotSessions(id)
}

export async function createConnection(input: CreateConnectionInput, id = newId()): Promise<LoadedConnection> {
    const config = connectionConfigSchema.parse({
        name: input.name,
        provider: input.provider,
        models: input.models,
        baseUrl: input.baseUrl,
        extraModels: input.extraModels,
        contextWindow: input.contextWindow,
        vision: input.vision,
        wire: input.wire,
        azure: input.azure,
        createdAt: nowIso(),
    })
    assertCustomHasBaseUrl(config)
    assertSendableHeaders(input.keys)
    // Refused keys must fail before the folder exists, or the box lists a connection nobody created.
    serializeEnv(input.keys)
    await mkdir(connectionDir(id), { recursive: true, mode: 0o700 })
    await writeConfig(id, config)
    await writeEnvFile(connectionEnvPath(id), input.keys)
    return reloadConnection(id)
}

export async function patchConnection(id: string, patch: UpdateConnectionInput): Promise<LoadedConnection> {
    if (id === RERUN_CONNECTION_ID && patch.name !== undefined) throw badRequest(productText('The Rerun connection cannot be renamed'))
    // Rerun Balanced is the one model a box always has, so switching every model off can never
    // leave it with nothing to run on.
    if (id === RERUN_CONNECTION_ID && patch.models && !patch.models.includes(RERUN_MODEL)) throw badRequest(productText('Rerun Balanced cannot be switched off'))
    return withConnectionLock(id, async () => {
        const current = await getConnection(id)
        const next = connectionConfigSchema.parse({ ...current.config, ...patch })
        assertCustomHasBaseUrl(next)
        await writeConfig(id, next)
        if (next.baseUrl !== current.config.baseUrl) forgetCustomCatalog(id)
        return reloadConnection(id)
    })
}

export async function updateConnectionKeys(id: string, { set, remove }: UpdateConnectionKeysInput): Promise<string[]> {
    if (id === RERUN_CONNECTION_ID) throw badRequest(productText('The Rerun connection is keyless'))
    assertSendableHeaders(set)
    return withConnectionLock(id, async () => {
        const path = connectionEnvPath(id)
        const next = await readEnvFile(path)
        for (const key of remove) delete next[key]
        if (CONNECTION_TOKEN_KEY.claude in set) delete next[CLAUDE_SIGN_IN_ENDS_KEY]
        for (const [key, value] of Object.entries(set)) next[key] = value
        await writeEnvFile(path, next)
        // New keys can be another account altogether, and its plan stands somewhere else.
        forgetPlanLimits(id)
        forgetCliModels(id)
        forgetPlanLimitAttempts(id)
        forgetCustomCatalog(id)
        forgetCredentialRejected(id)
        forgetGrokTokenState(id)
        forgetGrokModelsAttempt(id)
        forgetAgyAccount(id)
        forgetKimiAccount(id)
        forgetMicrosoftConnection(id)
        await reloadConnection(id)
        return Object.keys(next).sort()
    })
}

// Exported because a delete releases everything pointing at the connection before it removes it,
// and detaching a fleet of agents only to refuse the delete afterwards would be worse than either.
export function assertConnectionDeletable(id: string): void {
    if (id === RERUN_CONNECTION_ID) throw badRequest(productText('The Rerun connection cannot be deleted'))
}

// A connection that cannot be read any more has nothing left to hand back.
async function grokSignInOf(id: string): Promise<Record<string, string> | null> {
    const connection = await loadConnectionFromDisk(id).catch(() => null)
    return connection?.config.provider === 'grok' ? connection.env : null
}

// Read under the connection's lock: a refresh in flight writes its new lineage first, and that
// lineage is the one handed back, never one already spent. The revocation itself is not waited for:
// xAI out of reach must not hold the delete, nor the answer to whoever asked for it.
export async function deleteConnection(id: string): Promise<void> {
    assertConnectionDeletable(id)
    await runConnectionDeleting(id)
    const grokSignIn = await withConnectionLock(id, async () => {
        const signIn = await grokSignInOf(id)
        await rm(connectionDir(id), { recursive: true, force: true })
        return signIn
    })
    if (grokSignIn) void revokeGrokTokens(grokSignIn)
    unloadConnection(id)
    forgetPlanLimits(id)
    forgetCliModels(id)
    forgetPlanLimitAttempts(id)
    forgetCustomCatalog(id)
    forgetCredentialRejected(id)
    forgetGrokTokenState(id)
    forgetGrokModelsAttempt(id)
    forgetAgyAccount(id)
    forgetKimiAccount(id)
    forgetMicrosoftConnection(id)
}

// The keyless connection every box carries. Provisioned on boot rather than special-cased at read
// time, so it lists, patches and resolves through exactly the same paths as any other.
export async function ensureRerunConnection(): Promise<void> {
    await mkdir(connectionsDir(), { recursive: true })
    if (connectionExists(RERUN_CONNECTION_ID)) {
        // Boxes provisioned when Rerun had a single model, and those where it was switched off
        // before it became mandatory. Balanced goes first, the tiers that came later go last, so
        // what the connection runs when no model is named does not move.
        const { models } = (await getConnection(RERUN_CONNECTION_ID)).config
        const missing = DEFAULT_CONNECTION_MODELS.rerun.filter(id => !models.includes(id))
        if (missing.length === 0) return
        const head = missing.filter(id => id === RERUN_MODEL)
        const tail = missing.filter(id => id !== RERUN_MODEL)
        await patchConnection(RERUN_CONNECTION_ID, { models: [...head, ...models, ...tail] })
        return
    }
    await createConnection({ name: PROVIDER_LABELS.rerun, provider: 'rerun', models: DEFAULT_CONNECTION_MODELS.rerun, extraModels: [], keys: {} }, RERUN_CONNECTION_ID)
}
