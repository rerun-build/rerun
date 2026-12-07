import { existsSync } from 'node:fs'
import { readFile, readdir, rename, writeFile } from 'node:fs/promises'
import { logger } from '../../lib/logger.js'
import { readEnvFile } from './files.js'
import type { StepIo } from './io.js'
import { connectionConfigPath, connectionEnvPath, connectionsDir } from './layout.js'
import { connectionConfigSchema, type ConnectionConfig, type Provider } from './schemas.js'

// Frozen: data-dir step 7, see `steps/io.ts`. GPT-6.2 Astra and Sol (17/11/2026), switched on at the
// end of each list, so the model a connection runs when none is named stays the same.

const ADDED: Partial<Record<Provider, string[]>> = {
    codex: ['gpt-6.2-sol', 'gpt-6.2-astra'],
    openai: ['gpt-6.2-astra', 'gpt-6.2-sol'],
    openrouter: ['openai/gpt-6.2-astra', 'openai/gpt-6.2-sol'],
}

async function listConnectionIds(root: string): Promise<string[]> {
    if (!existsSync(connectionsDir(root))) return []
    const entries = await readdir(connectionsDir(root), { withFileTypes: true })
    return entries.filter(e => e.isDirectory() && existsSync(connectionConfigPath(root, e.name))).map(e => e.name)
}

async function readConnectionConfig(root: string, id: string): Promise<ConnectionConfig> {
    return connectionConfigSchema.parse(JSON.parse(await readFile(connectionConfigPath(root, id), 'utf8')))
}

// Written only once the connection reads whole, its keys included: with them sealed and no key, the
// connection is left as it is.
async function patchModels(io: StepIo, id: string, models: string[]): Promise<void> {
    if (id === 'rerun' && !models.includes('rerun-max')) throw new Error('Rerun Balanced cannot be switched off')
    io.assertSecretsOpen()
    const current = await readConnectionConfig(io.dataDir, id)
    await readEnvFile(io, connectionEnvPath(io.dataDir, id))
    const next = connectionConfigSchema.parse({ ...current, models })
    const target = connectionConfigPath(io.dataDir, id)
    await writeFile(`${target}.tmp`, `${JSON.stringify(next, null, 4)}\n`, 'utf8')
    await rename(`${target}.tmp`, target)
}

// A connection that does not parse is left as it is rather than keeping the engine from booting.
export async function gpt62Models(io: StepIo): Promise<void> {
    for (const id of await listConnectionIds(io.dataDir)) {
        try {
            const config = await readConnectionConfig(io.dataDir, id)
            const missing = (ADDED[config.provider] ?? []).filter(model => !config.models.includes(model) && !config.extraModels.includes(model))
            if (!missing.length) continue
            await patchModels(io, id, [...config.models, ...missing])
            logger.info({ connection: id, models: missing }, 'switched new models on for connection')
        } catch (err) {
            logger.warn({ connection: id, err: (err as Error).message }, 'new models left off on connection')
        }
    }
}
