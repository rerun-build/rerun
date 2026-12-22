import { existsSync } from 'node:fs'
import { readFile, readdir, rename, writeFile } from 'node:fs/promises'
import { z } from 'zod'
import { logger } from '../../lib/logger.js'
import { readEnvFile } from './files.js'
import type { StepIo } from './io.js'
import { connectionConfigPath, connectionEnvPath, connectionsDir } from './layout.js'

// Frozen: data-dir step 16, see `steps/io.ts`. Claude Opus 5.6 and Sonnet 5.6 (21/12/2026), switched on
// at the end of each Anthropic, Claude subscription and OpenRouter connection's list, so the model it
// runs when none is named stays the same.

const ADDED: Record<string, string[]> = {
    anthropic: ['claude-sonnet-5-6', 'claude-opus-5-6'],
    claude: ['claude-sonnet-5-6', 'claude-opus-5-6'],
    openrouter: ['anthropic/claude-sonnet-5.6', 'anthropic/claude-opus-5.6'],
}

// Only what the step reads: every other field of a v15 connection (its swept catalog, its headers)
// is written back as it was, which the frozen schema of `schemas.ts`, older than them, would drop.
const connectionModelsSchema = z.looseObject({
    provider: z.string(),
    models: z.array(z.string()).default([]),
    extraModels: z.array(z.string()).default([]),
})

async function listConnectionIds(root: string): Promise<string[]> {
    if (!existsSync(connectionsDir(root))) return []
    const entries = await readdir(connectionsDir(root), { withFileTypes: true })
    return entries.filter(e => e.isDirectory() && existsSync(connectionConfigPath(root, e.name))).map(e => e.name)
}

async function readConnection(root: string, id: string): Promise<{ raw: Record<string, unknown>; config: z.infer<typeof connectionModelsSchema> }> {
    const raw = JSON.parse(await readFile(connectionConfigPath(root, id), 'utf8')) as Record<string, unknown>
    return { raw, config: connectionModelsSchema.parse(raw) }
}

// Written only once the connection reads whole, its keys included: with them sealed and no key, the
// connection is left as it is.
async function patchModels(io: StepIo, id: string, models: string[]): Promise<void> {
    io.assertSecretsOpen()
    const { raw } = await readConnection(io.dataDir, id)
    await readEnvFile(io, connectionEnvPath(io.dataDir, id))
    const target = connectionConfigPath(io.dataDir, id)
    await writeFile(`${target}.tmp`, `${JSON.stringify({ ...raw, models }, null, 4)}\n`, 'utf8')
    await rename(`${target}.tmp`, target)
}

// A connection that does not parse is left as it is rather than keeping the engine from booting.
export async function claude56Models(io: StepIo): Promise<void> {
    for (const id of await listConnectionIds(io.dataDir)) {
        try {
            const { config } = await readConnection(io.dataDir, id)
            const missing = (ADDED[config.provider] ?? []).filter(model => !config.models.includes(model) && !config.extraModels.includes(model))
            if (!missing.length) continue
            await patchModels(io, id, [...config.models, ...missing])
            logger.info({ connection: id, models: missing }, 'switched new models on for connection')
        } catch (err) {
            logger.warn({ connection: id, err: (err as Error).message }, 'new models left off on connection')
        }
    }
}
