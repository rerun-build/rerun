import { MCP_PLACEHOLDER, mcpPlaceholderNames, vaultApiVariables } from '@rerun/contracts'

import type { LoadedVaultItem } from './types.js'

// A variable name holds only [A-Za-z0-9_]: nothing to escape, and `CMS_TOKEN_ID` does not name `CMS_TOKEN`.
const namedIn = (text: string, name: string): boolean => new RegExp(`(?<![A-Za-z0-9_])${name}(?![A-Za-z0-9_])`).test(text)

// The variables a custom server of the Vault names only in its address or its headers: the engine adds
// them to the request it sends that server's host, and nothing of the coworker ever reads them. One a
// command, a file or a skill of the item also reads stays a variable of the shell. An app of the
// catalog keeps its keys in the shell: its skills may call its API with them. The credentials of an API
// go only to that API, added by `api_request`, and the password of a login only to its site, typed by
// `browser_fill`. In an entry without a command, a variable nothing names any more is the key of a line
// just edited, kept until the new one passed its test: it stays out too.
export function transportOnlyVariables(item: Pick<LoadedVaultItem, 'config' | 'env'>): Set<string> {
    if (item.config.api) return new Set(vaultApiVariables(item.config.api.auth))
    if (item.config.login) return new Set([item.config.login.passwordVar])
    if (item.config.kind !== 'mcp') return new Set()
    const { mcpServers } = item.config
    const remoteOnly = mcpServers.length > 0 && mcpServers.every(server => !server.command)
    const sentToHost = new Set<string>(remoteOnly ? Object.keys(item.env) : [])
    const readElsewhere = new Set<string>()
    for (const server of mcpServers) {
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

// The names of an item's variables by where they go: the coworker's shell, or the host of its custom server alone.
export function vaultVariableNames(item: Pick<LoadedVaultItem, 'config' | 'env'>): { shell: string[]; hostOnly: string[] } {
    const transportOnly = transportOnlyVariables(item)
    const names = Object.keys(item.env)
    return { shell: names.filter(name => !transportOnly.has(name)), hostOnly: names.filter(name => transportOnly.has(name)) }
}
