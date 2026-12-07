import { existsSync } from 'node:fs'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { z } from 'zod'
import { logger } from '../../lib/logger.js'
import { listAgentIdsOnDisk, newId, nowIso, readEnvFile, serializeEnv, writeEnvFile } from './files.js'
import type { StepIo } from './io.js'
import { agentDir, agentEnvPath, configPath, connectionConfigPath, connectionDir, connectionEnvPath, connectionsDir } from './layout.js'
import { agentConfigSchema, connectionConfigSchema, type Provider } from './schemas.js'

// Frozen: data-dir step 1, see `steps/io.ts`. Everything that existed before the ladder: the agents
// index of `rerun.db` without the tables that moved to each agent's `system.db`, and the providers'
// keys of every agent folded into the box's connections.

const RERUN_DB_DDL = `
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS agents (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'idle',
    created_at TEXT NOT NULL
);

DROP TABLE IF EXISTS sessions;
DROP TABLE IF EXISTS messages;
DROP TABLE IF EXISTS messages_fts;
DROP TABLE IF EXISTS memories;
DROP TABLE IF EXISTS memories_fts;
DROP TABLE IF EXISTS runs;
`

// The agent config as it was before connections existed: the two OpenRouter overrides moved onto
// the connection.
type LegacyAgentConfig = { name: string; provider: Provider; openrouterBaseUrl?: string; openrouterModels?: string[] }

const FOLD_PROVIDERS = ['rerun', 'anthropic', 'claude', 'codex', 'openai', 'google', 'openrouter'] as const satisfies readonly Provider[]
type FoldProvider = (typeof FOLD_PROVIDERS)[number]
const foldProviderSchema = z.enum(FOLD_PROVIDERS)

const FOLD_TOKEN_KEY: Record<FoldProvider, string> = {
    rerun: '',
    anthropic: 'ANTHROPIC_API_KEY',
    claude: 'CLAUDE_CODE_OAUTH_TOKEN',
    codex: 'CODEX_OAUTH_TOKEN',
    openai: 'OPENAI_API_KEY',
    google: 'GOOGLE_GENERATIVE_AI_API_KEY',
    openrouter: 'OPENROUTER_API_KEY',
}

const FOLD_SATELLITE_KEYS: Record<FoldProvider, string[]> = {
    rerun: [],
    anthropic: [],
    claude: ['CLAUDE_CODE_OAUTH_REFRESH_TOKEN', 'CLAUDE_CODE_OAUTH_EXPIRES_AT'],
    codex: ['CODEX_OAUTH_REFRESH_TOKEN', 'CODEX_OAUTH_ID_TOKEN', 'CODEX_OAUTH_ACCOUNT_ID', 'CODEX_OAUTH_EXPIRES_AT'],
    openai: [],
    google: ['GOOGLE_API_KEY'],
    openrouter: [],
}

const FOLD_ENV_KEYS: string[] = [...Object.values(FOLD_TOKEN_KEY).filter(Boolean), ...Object.values(FOLD_SATELLITE_KEYS).flat()]

type KeyedProvider = Exclude<FoldProvider, 'rerun'>
const KEYED_PROVIDERS = FOLD_PROVIDERS.filter((p): p is KeyedProvider => !!FOLD_TOKEN_KEY[p])

const PROVIDER_LABELS: Record<KeyedProvider, string> = {
    anthropic: 'Anthropic',
    claude: 'Claude',
    codex: 'Codex',
    openai: 'OpenAI',
    google: 'Google',
    openrouter: 'OpenRouter',
}

const DEFAULT_CONNECTION_MODELS: Record<KeyedProvider, string[]> = {
    anthropic: [
        'claude-fable-5-2',
        'claude-fable-5-1',
        'claude-fable-5',
        'claude-opus-5-5',
        'claude-opus-5',
        'claude-opus-4-8',
        'claude-sonnet-5-5',
        'claude-sonnet-5',
        'claude-sonnet-4-6',
        'claude-haiku-5-5',
        'claude-haiku-4-5-20251001',
    ],
    claude: [
        'claude-opus-5-5',
        'claude-fable-5-2',
        'claude-fable-5-1',
        'claude-fable-5',
        'claude-opus-5',
        'claude-opus-4-8[1m]',
        'claude-opus-4-7[1m]',
        'claude-opus-4-6[1m]',
        'claude-sonnet-5-5',
        'claude-sonnet-5[1m]',
        'claude-sonnet-4-6[1m]',
        'claude-sonnet-4-6',
        'claude-haiku-5-5',
        'claude-haiku-4-5',
    ],
    codex: ['gpt-6-sol', 'gpt-6.1-sol', 'gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6-astra', 'gpt-6.1-terra', 'gpt-6-luna', 'gpt-5.6-sol', 'gpt-5.6-terra', 'gpt-5.6-luna'],
    openai: ['gpt-6-astra', 'gpt-6.2-astra', 'gpt-6.2-sol', 'gpt-6.1-sol', 'gpt-6-sol', 'gpt-6.1-terra', 'gpt-6-luna', 'gpt-5.6-sol', 'gpt-5.5', 'gpt-5.4', 'gpt-5.4-mini'],
    google: ['gemini-4-carbon', 'gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite'],
    openrouter: [
        'anthropic/claude-fable-5.2',
        'anthropic/claude-fable-5.1',
        'anthropic/claude-opus-5.5',
        'anthropic/claude-sonnet-5.5',
        'openai/gpt-6.2-astra',
        'openai/gpt-6.2-sol',
        'openai/gpt-6-astra',
        'openai/gpt-6.1-sol',
        'openai/gpt-6-sol',
        'openai/gpt-6-luna',
        'google/gemini-4-argon',
        'google/gemini-3.8-flash',
        'x-ai/grok-4.7',
        'moonshotai/kimi-k3.1-pro',
        'deepseek/deepseek-v4-pro',
        'xiaomi/mimo-v2.6-pro',
        'qwen/qwen3.8-flash',
        'minimax/minimax-m3.1-flash',
    ],
}

function credentialOf(env: Record<string, string>, provider: FoldProvider): string | null {
    const primary = env[FOLD_TOKEN_KEY[provider]]
    if (primary) return primary
    // Google is the one provider the engine reads under two names, so a key stored only under the
    // alias still describes a real connection.
    for (const alias of FOLD_SATELLITE_KEYS[provider]) {
        if (alias.endsWith('_API_KEY') && env[alias]) return env[alias]
    }
    return null
}

function keysFor(env: Record<string, string>, provider: FoldProvider): Record<string, string> {
    const names = [FOLD_TOKEN_KEY[provider], ...FOLD_SATELLITE_KEYS[provider]]
    return Object.fromEntries(names.filter(name => env[name]).map(name => [name, env[name]]))
}

// Two agents holding the same token are two copies of one subscription, not two connections.
const fingerprint = (provider: Provider, credential: string) => `${provider}::${credential}`

type NewConnection = { name: string; provider: KeyedProvider; baseUrl?: string; extraModels: string[]; keys: Record<string, string> }

async function createConnection(io: StepIo, input: NewConnection): Promise<string> {
    const id = newId()
    const config = connectionConfigSchema.parse({
        name: input.name,
        provider: input.provider,
        models: DEFAULT_CONNECTION_MODELS[input.provider],
        baseUrl: input.baseUrl,
        extraModels: input.extraModels,
        createdAt: nowIso(),
    })
    serializeEnv(input.keys)
    await mkdir(connectionDir(io.dataDir, id), { recursive: true, mode: 0o700 })
    const target = connectionConfigPath(io.dataDir, id)
    await writeFile(`${target}.tmp`, `${JSON.stringify(config, null, 4)}\n`, 'utf8')
    await rename(`${target}.tmp`, target)
    await writeEnvFile(connectionEnvPath(io.dataDir, id), input.keys)
    io.assertSecretsOpen()
    return id
}

async function moveCodexHome(io: StepIo, agentId: string, connectionId: string): Promise<void> {
    const from = resolve(agentDir(io.dataDir, agentId), '.codex')
    if (!existsSync(from)) return
    const to = resolve(connectionDir(io.dataDir, connectionId), '.codex')
    if (existsSync(to)) return
    await rename(from, to).catch(err => logger.warn({ agent: agentId, connection: connectionId, err }, 'codex home move failed'))
}

// Gated by its own marker file, so a box that folded before the ladder existed does nothing; an
// engine that restarts mid-way is safe to resume only because each write below is re-runnable.
async function foldAgentKeysIntoConnections(io: StepIo): Promise<void> {
    await mkdir(connectionsDir(io.dataDir), { recursive: true })
    const marker = resolve(connectionsDir(io.dataDir), '.migrated')
    if (existsSync(marker)) return

    const byFingerprint = new Map<string, string>()
    let migratedAgents = 0

    for (const agentId of await listAgentIdsOnDisk(io.dataDir)) {
        const env = await readEnvFile(io, agentEnvPath(io.dataDir, agentId))
        const raw = JSON.parse(await readFile(configPath(io.dataDir, agentId), 'utf8')) as LegacyAgentConfig
        const agentProvider = foldProviderSchema.catch('rerun').parse(raw.provider)

        for (const provider of KEYED_PROVIDERS) {
            const credential = credentialOf(env, provider)
            if (!credential) continue
            const key = fingerprint(provider, credential)
            if (byFingerprint.has(key)) continue

            const connectionId = await createConnection(io, {
                name: `${PROVIDER_LABELS[provider]} (${raw.name})`,
                provider,
                baseUrl: provider === 'openrouter' ? (raw.openrouterBaseUrl ?? '') : undefined,
                extraModels: provider === 'openrouter' ? (raw.openrouterModels ?? []) : [],
                keys: keysFor(env, provider),
            })
            byFingerprint.set(key, connectionId)
            if (provider === 'codex') await moveCodexHome(io, agentId, connectionId)
        }

        const credential = credentialOf(env, agentProvider)
        const own = credential ? byFingerprint.get(fingerprint(agentProvider, credential)) : undefined

        const next = agentConfigSchema.parse({ ...raw, connectionId: own ?? null })
        await writeFile(configPath(io.dataDir, agentId), `${JSON.stringify(next, null, 4)}\n`, { encoding: 'utf8', mode: 0o600 })

        const remaining = Object.fromEntries(Object.entries(env).filter(([name]) => !FOLD_ENV_KEYS.includes(name)))
        if (Object.keys(remaining).length !== Object.keys(env).length) await writeEnvFile(agentEnvPath(io.dataDir, agentId), remaining)
        migratedAgents += 1
    }

    await writeFile(marker, `${nowIso()}\n`, 'utf8')
    logger.info({ agents: migratedAgents, connections: byFingerprint.size }, 'migrated agent provider keys into box connections')
}

export async function baseline(io: StepIo): Promise<void> {
    await io.rerunDb().executeMultiple(RERUN_DB_DDL)
    await foldAgentKeysIntoConnections(io)
}
