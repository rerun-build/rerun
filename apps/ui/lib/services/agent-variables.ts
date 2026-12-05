import { mcpPlaceholderNames, parseServiceRegistryKey } from '@rerun/contracts'

import type { EngineMcpServer } from '@/lib/engine/types'
import { registryFootprint, type ServiceRegistry } from '@/lib/services/registry'

// `usedBy`: the apps and servers whose config reads this key. Empty for a key the coworker asked for
// in the chat and nothing reads yet, the case the list exists for. `app`: the app of the catalog that
// wrote the key, which only its own setup may change, or null for a key the coworker owns.
export type AgentVariableItem = { name: string; usedBy: string[]; app: string | null }

function serverReads(server: EngineMcpServer): Set<string> {
    const values = [server.command ?? '', server.url ?? '', ...server.args, ...Object.values(server.env), ...Object.values(server.headers)]
    return new Set(values.flatMap(mcpPlaceholderNames))
}

// A server an app of the catalog compiled is named after that app, so a key it reads says the app
// rather than the server. A Vault entry puts nothing in the coworker's .env and is skipped.
export function agentVariableUsage(keys: string[], mcpServers: EngineMcpServer[], registry: ServiceRegistry): AgentVariableItem[] {
    const appOfServer = new Map<string, string>()
    const appsOfKey = new Map<string, Set<string>>()
    for (const [registryKey, entry] of Object.entries(registry.services)) {
        if (entry.vaultItemId) continue
        const app = parseServiceRegistryKey(registryKey).slug
        const footprint = registryFootprint(entry)
        for (const server of footprint.mcpServers) appOfServer.set(server, app)
        for (const key of footprint.envKeys) appsOfKey.set(key, (appsOfKey.get(key) ?? new Set()).add(app))
    }

    const readers = new Map<string, Set<string>>()
    for (const server of mcpServers) {
        const reader = appOfServer.get(server.name) ?? server.name
        for (const key of serverReads(server)) readers.set(key, (readers.get(key) ?? new Set()).add(reader))
    }

    return [...keys].sort().map(name => {
        const owners = [...(appsOfKey.get(name) ?? [])].sort()
        return {
            name,
            usedBy: [...new Set([...owners, ...(readers.get(name) ?? [])])].sort(),
            app: owners[0] ?? null,
        }
    })
}
