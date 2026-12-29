import { moveAgentKeysToVaultSchema, type MoveAgentKeysToVaultInput } from '@rerun/contracts'
import { readAgentEnv, writeAgentEnv } from '../agents/env.js'
import { agentExists } from '../agents/loader.js'
import { withAgentLock } from '../agents/lock.js'
import { reloadAgent } from '../agents/registry.js'
import { agentMcpCredentialsDir, isPathSegment } from '../config/paths.js'
import { badRequest, notFound } from '../lib/errors.js'
import { pruneCredentialFiles } from '../tools/mcp-file-secrets.js'
import { createVaultItem } from './store.js'
import type { LoadedVaultItem } from './types.js'

// The secret is created first: a refusal (a conflict, a coworker that does not exist) leaves the
// variables where they were. Only the names of the coworker's variables ever leave in a refusal.
export async function moveAgentKeysToVault(input: MoveAgentKeysToVaultInput): Promise<LoadedVaultItem> {
    const { agentId, keys, ...entry } = moveAgentKeysToVaultSchema.parse(input)
    if (!isPathSegment(agentId) || !agentExists(agentId)) throw notFound(`agent ${agentId}`)
    return withAgentLock(agentId, async () => {
        const env = await readAgentEnv(agentId)
        const missing = keys.filter(key => !Object.hasOwn(env, key))
        if (missing.length > 0) throw badRequest(`Not a variable of this coworker: ${missing.join(', ')}. Its variables: ${Object.keys(env).sort().join(', ') || 'none'}`)
        const item = await createVaultItem({ kind: 'secret', ...entry, env: Object.fromEntries(keys.map(key => [key, env[key]])) })
        const left = Object.fromEntries(Object.entries(env).filter(([key]) => !keys.includes(key)))
        await writeAgentEnv(agentId, left)
        await pruneCredentialFiles(agentMcpCredentialsDir(agentId), left)
        await reloadAgent(agentId)
        return item
    })
}
