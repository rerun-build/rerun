import { serviceRegistryKey } from '@rerun/contracts'
import type { LoadedAgent } from '../agents/types.js'
import type { RegistryEntry, ServiceRegistry } from '../services/registry.js'
import { agentMcpServers, attachedVaultItems, vaultVariablesFor } from './runtime.js'
import { transportOnlyVariables } from './transport-only.js'
import type { LoadedVaultItem } from './types.js'

// A coworker as an archive carries it: what it draws on from the Vault folded into its own config,
// `.env` and connector registry, as if it held all of it itself. The box that reads the archive has
// no Vault of ours to point to, so nothing here names an item; the archive's own redaction then
// empties every value and puts every account back to needs_auth, as it does for the coworker's own.

// The credentials of an API and the password of a login stay out: the copy holds neither the API nor the
// site to use them on, and in its `.env` they would become variables of its shell.
export function withVaultFolded(agent: LoadedAgent): LoadedAgent {
    const mcpServers = agentMcpServers(agent).map(({ vaultItemId: _item, ...server }) => server)
    const leftOut = new Set(attachedVaultItems(agent).flatMap(item => (item.config.api || item.config.login ? [...transportOnlyVariables(item)] : [])))
    const folded = Object.entries(vaultVariablesFor(agent)).filter(([name]) => !leftOut.has(name))
    return { ...agent, env: { ...agent.env, ...Object.fromEntries(folded) }, config: { ...agent.config, mcpServers } }
}

function registryEntryOf(item: LoadedVaultItem): RegistryEntry {
    const { config } = item
    // Never the name a person gave the account: the archive's redaction only knows the labels a
    // sign-in writes, and would let a name like "Acme org" through to the copy.
    return {
        status: config.status,
        ...(config.label ? { label: config.label } : {}),
        ...(config.instanceId ? { instanceId: config.instanceId } : {}),
        mcpServers: config.mcpServers.map(server => server.name),
        envKeys: Object.keys(item.env).sort(),
        skills: config.skills.map(skill => skill.slug),
        ...(config.oauth ? { oauth: config.oauth } : {}),
        ...(config.managed ? { managed: config.managed } : {}),
        ...(config.composio ? { composio: config.composio } : {}),
        ...(config.app ? { app: config.app } : {}),
    }
}

// The coworker's own entry wins on a shared key: it is the copy a migration left behind.
export function registryWithVault(agent: Pick<LoadedAgent, 'id' | 'config'>, registry: ServiceRegistry | null): ServiceRegistry | null {
    const items = attachedVaultItems(agent).filter(item => item.config.kind === 'service' && item.config.slug)
    if (items.length === 0) return registry
    const services: Record<string, RegistryEntry> = { ...(registry?.services ?? {}) }
    for (const item of items) {
        const key = serviceRegistryKey(item.config.slug as string, item.config.instanceId)
        services[key] ??= registryEntryOf(item)
    }
    return { ...(registry ?? {}), services }
}
