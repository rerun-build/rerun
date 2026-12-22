import { MCP_PLACEHOLDER, mcpPlaceholderNames, vaultAccountLabel } from '@rerun/contracts'

import type { LoadedAgent, McpServer } from '../agents/types.js'
import type { ConnectorServerState } from '../services/registry.js'
import { logger } from '../lib/logger.js'
import { updateVaultOAuth, vaultItemsForAgent } from './store.js'
import type { LoadedVaultItem } from './types.js'

// A server a run got from the Vault rather than from the coworker's own config. The tag only lives
// in memory, between the list and `prepareMcpServer`, which takes it off before anything dials.
export type AgentMcpServer = McpServer & { vaultItemId?: string }

type VaultHolder = Pick<LoadedAgent, 'id' | 'config'> & { hubAgentId?: string }

// A run draws on its own coworker's Vault, and a delegate on the one of the coworker it works for.
export function attachedVaultItems(agent: VaultHolder): LoadedVaultItem[] {
    return vaultItemsForAgent(agent.hubAgentId ?? agent.id)
}

// The variables of every attached item, for the coworker's shell. They win over the coworker's own
// `.env`: the Vault is where the workspace keeps the value it means today. Two attached items never
// set the same one, the attachment refuses it. A server of the coworker's own never reads them, and
// the secret of an OAuth app a person registered for an item is the hub's alone, never the shell's.
// Neither is the key a custom server sends its host in its address or its headers (RER-1627).
export function vaultEnvFor(agent: VaultHolder): Record<string, string> {
    return Object.assign({}, ...attachedVaultItems(agent).map(shellEnvOf)) as Record<string, string>
}

// Every variable of the attached items but the hub's own, for what the engine reads itself: a coworker
// folded into an archive, whose servers keep naming them (the archive's redaction empties their values),
// and the secret that checks a call to a trigger, which may be the key a custom server sends its host.
export function vaultVariablesFor(agent: VaultHolder): Record<string, string> {
    return Object.assign({}, ...attachedVaultItems(agent).map(itemVariables)) as Record<string, string>
}

function itemVariables(item: LoadedVaultItem): Record<string, string> {
    const secretVar = item.config.oauth?.client?.secretVar
    if (!secretVar) return item.env
    const { [secretVar]: _secret, ...env } = item.env
    return env
}

function shellEnvOf(item: LoadedVaultItem): Record<string, string> {
    const transportOnly = transportOnlyVariables(item)
    const env = itemVariables(item)
    if (transportOnly.size === 0) return env
    return Object.fromEntries(Object.entries(env).filter(([name]) => !transportOnly.has(name)))
}

// A variable name holds only [A-Za-z0-9_]: nothing to escape, and `CMS_TOKEN_ID` does not name `CMS_TOKEN`.
const namedIn = (text: string, name: string): boolean => new RegExp(`(?<![A-Za-z0-9_])${name}(?![A-Za-z0-9_])`).test(text)

// The variables a custom server of the Vault names only in its address or its headers: the engine adds
// them to the request it sends that server's host, and nothing of the coworker ever reads them. One a
// command, a file or a skill of the item also reads stays a variable of the shell. An app of the
// catalog keeps its keys in the shell: its skills may call its API with them.
function transportOnlyVariables(item: LoadedVaultItem): Set<string> {
    if (item.config.kind !== 'mcp') return new Set()
    const sentToHost = new Set<string>()
    const readElsewhere = new Set<string>()
    for (const server of item.config.mcpServers) {
        const transport = server.command ? [] : [server.url ?? '', ...Object.values(server.headers)]
        const elsewhere = server.command ? [server.command, ...server.args, ...Object.values(server.env), server.url ?? '', ...Object.values(server.headers)] : [...server.args, ...Object.values(server.env)]
        for (const value of transport) {
            for (const [, file, name] of value.matchAll(MCP_PLACEHOLDER)) (file ? readElsewhere : sentToHost).add(name)
        }
        for (const value of elsewhere) for (const name of mcpPlaceholderNames(value)) readElsewhere.add(name)
    }
    for (const skill of item.config.skills) for (const name of sentToHost) if (namedIn(skill.body, name)) readElsewhere.add(name)
    return new Set([...sentToHost].filter(name => !readElsewhere.has(name)))
}

// The servers a run dials: those of the attached items, then the coworker's own. One of its own
// under a name an item also carries is the copy a migration left behind, and the item wins.
export function agentMcpServers(agent: VaultHolder): AgentMcpServer[] {
    const fromVault = attachedVaultItems(agent).flatMap(item => item.config.mcpServers.map(server => ({ ...server, vaultItemId: item.id })))
    const taken = new Set(fromVault.map(server => server.name))
    return [...fromVault, ...agent.config.mcpServers.filter(server => !taken.has(server.name))]
}

// A server of the workspace's Vault is signed in from the Vault, once for every coworker using it: a
// device sign-in would land in this coworker's folder, where nothing reads it, and the Connect card
// of the chat only knows the coworker's own servers.
export function vaultServerNote(name: string, agent: VaultHolder): string | null {
    const server = agentMcpServers(agent).find(candidate => candidate.name === name && candidate.vaultItemId)
    return server ? `"${name}" comes from the workspace's Vault and is shared with other coworkers. Ask the user to sign in to it from the Vault (workspace menu, Vault); you cannot sign it in yourself.` : null
}

// A custom server of the Vault waiting on its sign-in, never made or refused since: no catalog app
// stands behind it to suggest, only the Vault signs it in.
export function vaultServerSignedOut(name: string, agent: VaultHolder): boolean {
    return attachedVaultItems(agent).some(item => item.config.kind !== 'service' && item.config.status === 'needs_auth' && item.config.mcpServers.some(server => server.name === name))
}

// A scope as RFC 6749 spells it, and a bound on how many a third-party challenge can make us ask for.
const SCOPE_TOKEN = /^[\x21\x23-\x5B\x5D-\x7E]{1,128}$/
const MAX_EXTRA_SCOPES = 20

// A server of the Vault signed in with fewer scopes than a call needs: the scopes it named are asked
// again at its next sign-in, and the Vault shows them until then. The item stays active, its reads go on.
// False when no OAuth entry of the Vault signs this server in, or the scopes could not be written: the
// coworker is then not sent to the Vault.
export async function recordMissingScopes(vaultOwnerId: string, serverName: string, scopes: string[]): Promise<boolean> {
    const named = scopes.filter(scope => SCOPE_TOKEN.test(scope))
    if (named.length === 0) return false
    try {
        const item = vaultItemsForAgent(vaultOwnerId).find(candidate => candidate.config.oauth?.serverName === serverName)
        if (!item) return false
        let asked = false
        const held = await updateVaultOAuth(item.id, oauth => {
            const extraScopes = [...new Set([...(oauth.extraScopes ?? []), ...named])].slice(0, MAX_EXTRA_SCOPES)
            const missingScopes = [...new Set([...(oauth.missingScopes ?? []), ...named])].filter(scope => extraScopes.includes(scope))
            asked = named.every(scope => extraScopes.includes(scope))
            if (extraScopes.length === oauth.extraScopes?.length && missingScopes.length === oauth.missingScopes?.length) return null
            return { ...oauth, extraScopes, missingScopes }
        })
        return held && asked
    } catch (err) {
        logger.warn({ server: serverName, err }, 'vault item could not record the scopes a call asked for')
        return false
    }
}

// A new sign-in settles the scopes it granted. One that names none is taken to grant them all: a call
// still refused records them again. GitHub separates the scopes it granted with commas.
export async function settleMissingScopes(itemId: string, serverName: string, grantedScope: string | undefined): Promise<void> {
    const granted = grantedScope ? new Set(grantedScope.split(/[\s,]+/)) : null
    await updateVaultOAuth(itemId, oauth => {
        if (!oauth.missingScopes || oauth.serverName !== serverName) return null
        const missingScopes = granted ? oauth.missingScopes.filter(scope => !granted.has(scope)) : []
        if (missingScopes.length === oauth.missingScopes.length) return null
        const { missingScopes: _settled, ...rest } = oauth
        return missingScopes.length > 0 ? { ...rest, missingScopes } : rest
    })
}

// Where the setup of each catalog app of the Vault stands, in the shape a coworker's own connectors
// report it. A custom server is left to its headers, its token or vaultServerSignedOut.
export function vaultServerStates(agent: VaultHolder): Map<string, ConnectorServerState> {
    const states = new Map<string, ConnectorServerState>()
    for (const item of attachedVaultItems(agent)) {
        if (item.config.kind !== 'service') continue
        const label = vaultAccountLabel(item.config)
        const state: ConnectorServerState = {
            key: `vault:${item.id}`,
            slug: item.config.slug ?? item.config.name,
            ...(label ? { label } : {}),
            status: item.config.status,
            isDefault: !item.config.instanceId,
        }
        for (const server of item.config.mcpServers) states.set(server.name, state)
    }
    return states
}
